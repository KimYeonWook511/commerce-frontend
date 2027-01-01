import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager, type QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminRefund } from '../../api/admin/refunds'
import { useAuthStore } from '../../store/authStore'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { loginAnswer, signIn, signOut } from '../../test/member'
import { renderHookWithProviders } from '../../test/render'
import { useAdminRefunds, useRetryAdminRefund, type AdminRefundRetryOutcome } from './useAdminRefunds'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN = 'admin@example.com'
const OTHER_ADMIN = 'other@example.com'
const REISSUE = '/auth/reissue'
const LIST = { method: 'GET', path: '/admin/refunds' }
const RETRY = { method: 'POST', path: /^\/admin\/refunds\/\d+\/retry$/ }
const REFUND_ID = 7
const OTHER_REFUND_ID = 9

const STATUS_OF_CODE: Record<string, number> = {
  INVALID_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  REFUND_NOT_FOUND: 404,
  INTERNAL_ERROR: 500,
}
const success = (data: unknown): Answer => ({ status: 200, body: { code: 'SUCCESS', message: '성공', data } })
const failure = (code: string, data: unknown = null): Answer => ({
  status: STATUS_OF_CODE[code] ?? 409,
  body: { code, message: '요청 실패', data },
})
const SERVER_ERROR = failure('INTERNAL_ERROR')
const UNAUTHORIZED = failure('UNAUTHORIZED')
const NEW_CODE = failure('SOMETHING_NEW', { memo: '받은 값' })

const refundOf = (refundId: number): AdminRefund => ({
  refundId,
  orderId: 100 + refundId,
  paymentNumber: `pay-${refundId}`,
  refundedAmount: 12_000,
  openedAt: '2027-01-01T09:30:00+09:00',
  reviewReason: 'NOT_COMPLETED',
  rejectReason: null,
})
const pageOf = (...refundIds: number[]) => ({
  totalCount: refundIds.length,
  totalPages: 1,
  refunds: refundIds.map(refundOf),
})
const completedAnswer = (refundId: number) =>
  success({ refundId, refundStatus: 'SUCCEEDED', reviewReason: null, rejectReason: null })
const pendingAnswer = (refundId: number) =>
  success({ refundId, refundStatus: 'PENDING', reviewReason: 'PG_REJECTED', rejectReason: '취소 기한이 지났습니다.' })

/** 가짜 서버에 남은 운영자 환불 대상 */
let serverRefundIds: number[] = []

const completeInServer: Handler = async ({ url }) => {
  const refundId = Number(/\/refunds\/(\d+)\//.exec(url)?.[1])
  serverRefundIds = serverRefundIds.filter((id) => id !== refundId)
  return completedAnswer(refundId)
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => (resolve = settle))
  return { promise, resolve }
}

const expireToken = () => act(() => useAuthStore.setState({ accessTokenExpiresAt: Date.now() }))

/** 재발급의 답을 돌려준 함수를 부를 때까지 붙잡는다. */
const holdReissue = () => {
  const answer = deferred<Answer>()
  handleWith(REISSUE, () => answer.promise)
  return async () => {
    answer.resolve(loginAnswer(ADMIN, 'ROLE_ADMIN'))
    await advance(0)
  }
}

/** 다음 운영자 환불의 답을 돌려준 함수를 부를 때까지 붙잡는다. */
const holdRetry = () => {
  const answer = deferred<Answer>()
  answerWith(RETRY, () => answer.promise)
  return async (value: Answer) => {
    answer.resolve(value)
    await advance(0)
  }
}

const requestsOf = (method: string, path: RegExp) =>
  sentRequests().filter((request) => request.method === method && path.test(request.url))
const listRequests = () => requestsOf('GET', /\/admin\/refunds(\?|$)/)
const retryRequests = () => requestsOf('POST', /\/retry$/)

const muteConsole = () => vi.spyOn(console, 'error').mockImplementation(() => {})

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  signIn(ADMIN, 'ROLE_ADMIN')
  serverRefundIds = [REFUND_ID, OTHER_REFUND_ID]
  handleWith(LIST, async () => success(pageOf(...serverRefundIds)))
  handleWith(RETRY, completeInServer)
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const renderList = (page?: string) => renderHookWithProviders(() => useAdminRefunds(page))

describe('목록 조회', () => {
  it('주소의 페이지를 조회해 받은 목록을 건넨다', async () => {
    const { result } = renderList('2')
    await advance(0)

    expect(result.current.data).toEqual(pageOf(REFUND_ID, OTHER_REFUND_ID))
    expect(result.current.failure).toBeNull()
    expect(listRequests().map(({ url }) => new URL(url, 'http://localhost').search)).toEqual(['?page=2'])
  })

  it('페이지가 바뀌면 앞 페이지를 보이지 않고 새로 조회한다', async () => {
    let page = '1'
    const { result, rerender } = renderHookWithProviders(() => useAdminRefunds(page))
    await advance(0)
    const late = deferred<Answer>()
    answerWith(LIST, () => late.promise)

    page = '2'
    rerender(undefined)
    await advance(0)

    expect(listRequests()).toHaveLength(2)
    expect(result.current.data).toBeUndefined()
  })

  it.each([
    ['서버 오류를 받으면', true, async () => SERVER_ERROR],
    ['인터넷이 끊긴 채 조회하면 기다리지 않고', false, disconnect],
  ] satisfies [string, boolean, Handler][])('%s 3초 간격으로 3번 다시 부른 뒤 실패를 건넨다', async (_, isOnline, handler) => {
    onlineManager.setOnline(isOnline)
    handleWith(LIST, handler)
    const { result } = renderList()
    await advance(2_999)
    expect(listRequests()).toHaveLength(1)
    await advance(1)
    expect(listRequests()).toHaveLength(2)
    await advance(5_999)
    expect(listRequests()).toHaveLength(3)
    expect(result.current.failure).toBeNull()

    await advance(1)
    expect(listRequests()).toHaveLength(4)
    expect(result.current.failure).toEqual({ kind: 'failed' })
    await advance(60_000)
    expect(listRequests()).toHaveLength(4)
  })

  it('10초 동안 답이 없어도 3초 뒤 다시 부른다', async () => {
    answerWith(LIST, NO_ANSWER)
    const { result } = renderList()
    await advance(12_999)
    expect(listRequests()).toHaveLength(1)

    await advance(1)
    expect(result.current.data).toEqual(pageOf(REFUND_ID, OTHER_REFUND_ID))
  })

  it('로그인을 이어 가는 요청의 답을 받지 못하면 다시 부르지 않고 실패를 건넨다', async () => {
    handleWith(REISSUE, disconnect)
    expireToken()
    const { result } = renderList()
    // 재발급은 3초 간격으로 3번 다시 보낸다.
    await advance(9_000)
    expect(requestsOf('POST', /\/auth\/reissue$/)).toHaveLength(4)
    expect(result.current.failure).toEqual({ kind: 'failed' })

    await advance(60_000)
    expect(sentRequests()).toHaveLength(4)
  })

  it.each([
    ['INVALID_REQUEST', 'invalid'],
    ['FORBIDDEN', 'forbidden'],
  ])('%s를 받으면 다시 부르지도 console에 남기지도 않는다', async (code, kind) => {
    const logged = muteConsole()
    handleWith(LIST, async () => failure(code))
    const { result } = renderList('0')
    await advance(60_000)

    expect(listRequests()).toHaveLength(1)
    expect(result.current.failure).toEqual({ kind })
    expect(logged).not.toHaveBeenCalled()
  })

  it.each([
    ['모양이 어긋난 응답', success({ ...pageOf(REFUND_ID), totalCount: '받은 값' })],
    ['계약에 없는 code', NEW_CODE],
  ])('%s는 다시 부르지 않고, 토큰과 받은 값 없이 console에 남긴다', async (_, answer) => {
    const logged = muteConsole()
    handleWith(LIST, async () => answer)
    const { result } = renderList()
    await advance(60_000)

    expect(listRequests()).toHaveLength(1)
    expect(result.current.failure).toEqual({ kind: 'other' })
    expect(result.current.data).toBeUndefined()
    expect(logged).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/test-access-token|받은 값|SOMETHING_NEW/)
  })

  it('탭으로 돌아오거나 인터넷이 다시 이어지면 새로 조회한다', async () => {
    const { result } = renderList()
    await advance(0)

    act(() => focusManager.setFocused(false))
    act(() => focusManager.setFocused(true))
    await advance(0)
    expect(listRequests()).toHaveLength(2)

    serverRefundIds = [OTHER_REFUND_ID]
    act(() => onlineManager.setOnline(false))
    act(() => onlineManager.setOnline(true))
    await advance(0)
    expect(listRequests()).toHaveLength(3)
    expect(result.current.data).toEqual(pageOf(OTHER_REFUND_ID))
  })

  it('받은 뒤의 조회가 실패하면 실패를 건네고, reload는 받은 값을 비우고 다시 조회한다', async () => {
    const { result, queryClient } = renderList()
    await advance(0)
    answerWith(LIST, failure('FORBIDDEN'))
    act(() => void queryClient.invalidateQueries())
    await advance(0)
    expect(result.current.failure).toEqual({ kind: 'forbidden' })

    const late = deferred<Answer>()
    answerWith(LIST, () => late.promise)
    act(() => result.current.reload())
    await advance(0)
    expect(result.current.failure).toBeNull()
    expect(result.current.data).toBeUndefined()

    late.resolve(success(pageOf(REFUND_ID)))
    await advance(0)
    expect(result.current.data).toEqual(pageOf(REFUND_ID))
  })

  it('다른 회원으로 바뀌면 앞 회원이 받은 목록을 보이지 않고 새로 조회한다', async () => {
    const { result } = renderList()
    await advance(0)
    const late = deferred<Answer>()
    answerWith(LIST, () => late.promise)

    act(() => signIn(OTHER_ADMIN, 'ROLE_ADMIN'))
    await advance(0)

    expect(listRequests()).toHaveLength(2)
    expect(result.current.data).toBeUndefined()
  })

  it('로그인하지 않았으면 조회하지 않는다', async () => {
    signOut()
    renderList()
    await advance(0)

    expect(sentRequests()).toHaveLength(0)
  })
})

const ON_SCREEN = { bySignedInMember: true, isOnScreen: true }
const COMPLETED = { kind: 'completed', ...ON_SCREEN }
const UNKNOWN = { kind: 'unknown', outsideContract: false, ...ON_SCREEN }

const renderRetry = (queryClient?: QueryClient) => renderHookWithProviders(() => useRetryAdminRefund(), { queryClient })

type RetryHook = { current: ReturnType<typeof useRetryAdminRefund> }

/** 확인 창에서 확인하고 결과를 돌려준다. */
const confirm = ({ current }: RetryHook, refundId = REFUND_ID) => {
  let outcome!: Promise<AdminRefundRetryOutcome>
  act(() => {
    outcome = current.retry(refundId)
  })
  return outcome
}

const confirmAndWait = async (hook: RetryHook, refundId = REFUND_ID) => {
  const outcome = confirm(hook, refundId)
  await advance(0)
  return outcome
}

describe('운영자 환불', () => {
  it.each<[string, Answer, object]>([
    ['완료', completedAnswer(REFUND_ID), { kind: 'completed' }],
    [
      '진행 중',
      pendingAnswer(REFUND_ID),
      { kind: 'pending', reviewReason: 'PG_REJECTED', rejectReason: '취소 기한이 지났습니다.' },
    ],
    ['REFUND_NOT_FOUND', failure('REFUND_NOT_FOUND'), { kind: 'notRetryable' }],
    ['REFUND_NOT_RETRYABLE', failure('REFUND_NOT_RETRYABLE'), { kind: 'notRetryable' }],
    ['FORBIDDEN', failure('FORBIDDEN'), { kind: 'forbidden' }],
  ])('한 번 보내고 %s의 결과를 console에 남기지 않고 건넨다', async (_, answer, expected) => {
    const logged = muteConsole()
    answerWith(RETRY, answer)
    const { result } = renderRetry()

    await expect(confirmAndWait(result)).resolves.toEqual({ ...expected, ...ON_SCREEN })
    expect(retryRequests().map(({ url }) => new URL(url, 'http://localhost').pathname)).toEqual([
      `/admin/refunds/${REFUND_ID}/retry`,
    ])
    expect(logged).not.toHaveBeenCalled()
  })

  it.each<[string, Answer | Handler]>([
    ['서버 오류를 받으면', SERVER_ERROR],
    ['연결이 끊기면', disconnect],
    ['30초 동안 답이 없으면', NO_ANSWER],
  ])('%s 1분이 지나도 저절로 다시 보내지 않고 결과를 모른다고 건넨다', async (_, answer) => {
    answerWith(RETRY, answer)
    const { result } = renderRetry()
    const outcome = confirm(result)
    await advance(120_000)

    expect(retryRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it('인터넷이 끊긴 채 보내면 기다리지 않고 바로 결과를 모른다고 건네며, 인터넷이 이어져도 다시 보내지 않는다', async () => {
    onlineManager.setOnline(false)
    handleWith(RETRY, disconnect)
    const { result } = renderRetry()

    await expect(confirmAndWait(result)).resolves.toEqual(UNKNOWN)
    act(() => onlineManager.setOnline(true))
    await advance(60_000)
    expect(retryRequests()).toHaveLength(1)
  })

  it.each([
    ['다른 환불의 응답', completedAnswer(OTHER_REFUND_ID)],
    ['모양이 어긋난 응답', success({ refundId: REFUND_ID, refundStatus: '받은 값' })],
    ['계약에 없는 code', NEW_CODE],
  ])('%s를 받으면 토큰과 받은 값 없이 console에 남기고, 다시 보내지 않고 결과를 모른다고 건넨다', async (_, answer) => {
    const logged = muteConsole()
    answerWith(RETRY, answer)
    const { result } = renderRetry()
    const outcome = confirm(result)
    await advance(60_000)

    await expect(outcome).resolves.toEqual({ ...UNKNOWN, outsideContract: true })
    expect(retryRequests()).toHaveLength(1)
    expect(logged).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/test-access-token|받은 값|SOMETHING_NEW/)
  })

  it('로그인 필요 응답을 받으면 로그인을 이어 간 뒤 한 번만 다시 보낸다', async () => {
    handleWith(REISSUE, async () => loginAnswer(ADMIN, 'ROLE_ADMIN'))
    handleWith(RETRY, async () => UNAUTHORIZED)
    const { result } = renderRetry()
    const outcome = confirm(result)
    await advance(60_000)

    expect(retryRequests()).toHaveLength(2)
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it('로그인이 끝났으면 다시 보내지 않고 로그인이 끝났다고 건넨다', async () => {
    const answerRetry = holdRetry()
    const { result } = renderRetry()
    const outcome = confirm(result)
    await advance(0)

    act(() => signOut())
    await answerRetry(UNAUTHORIZED)

    expect(retryRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual({ kind: 'loginEnded', ...ON_SCREEN, bySignedInMember: false })
  })

  it.each([
    ['로그아웃하면', () => signOut()],
    ['다른 회원으로 바뀌면', () => signIn(OTHER_ADMIN, 'ROLE_ADMIN')],
  ])('답을 기다리는 동안 %s 보낸 회원이 로그인해 있지 않다고 건넨다', async (_, changeMember) => {
    const answerRetry = holdRetry()
    const { result } = renderRetry()
    const outcome = confirm(result)
    await advance(0)

    act(changeMember)
    await answerRetry(completedAnswer(REFUND_ID))

    await expect(outcome).resolves.toEqual({ ...COMPLETED, bySignedInMember: false })
  })

  it('화면을 떠나도 보내기를 그만두지 않고, 떠 있지 않다고 건넨다', async () => {
    const release = holdReissue()
    expireToken()
    const { result, unmount } = renderRetry()
    const outcome = confirm(result)
    await advance(0)

    unmount()
    await release()

    expect(retryRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual({ ...COMPLETED, isOnScreen: false })
  })
})

describe('답을 기다리는 동안', () => {
  it('같은 환불은 보내지 않고, 결과를 모르고 끝나면 다시 보낼 수 있다', async () => {
    const answerRetry = holdRetry()
    const { result } = renderRetry()
    const first = confirm(result)
    await expect(confirm(result)).resolves.toEqual({ kind: 'notSent' })
    await advance(0)
    await expect(confirm(result)).resolves.toEqual({ kind: 'notSent' })
    expect(retryRequests()).toHaveLength(1)

    await answerRetry(SERVER_ERROR)
    await expect(first).resolves.toEqual(UNKNOWN)

    await expect(confirmAndWait(result)).resolves.toEqual(COMPLETED)
    expect(retryRequests()).toHaveLength(2)
  })

  it('다른 환불은 앞의 답을 기다리지 않고 보내며, 환불마다 기다리는지를 알린다', async () => {
    const answerFirst = holdRetry()
    const answerSecond = holdRetry()
    const { result } = renderRetry()
    const isSending = () => [REFUND_ID, OTHER_REFUND_ID].map((refundId) => result.current.isSending(refundId))
    expect(isSending()).toEqual([false, false])

    const first = confirm(result)
    await advance(0)
    expect(isSending()).toEqual([true, false])

    const second = confirm(result, OTHER_REFUND_ID)
    await advance(0)
    expect(retryRequests()).toHaveLength(2)
    expect(isSending()).toEqual([true, true])

    await answerSecond(pendingAnswer(OTHER_REFUND_ID))
    await expect(second).resolves.toMatchObject({ kind: 'pending' })
    expect(isSending()).toEqual([true, false])

    await answerFirst(completedAnswer(REFUND_ID))
    await expect(first).resolves.toEqual(COMPLETED)
    expect(isSending()).toEqual([false, false])
  })

  it('화면을 떠났다 돌아와도 기다리는 환불을 알리고 다시 보내지 않으며, 끝나면 풀린다', async () => {
    const answerRetry = holdRetry()
    const { result, unmount, queryClient } = renderRetry()
    void confirm(result)
    await advance(0)
    unmount()

    const { result: reopened } = renderRetry(queryClient)
    expect(reopened.current.isSending(REFUND_ID)).toBe(true)
    await expect(confirm(reopened)).resolves.toEqual({ kind: 'notSent' })
    expect(retryRequests()).toHaveLength(1)

    await answerRetry(completedAnswer(REFUND_ID))
    expect(reopened.current.isSending(REFUND_ID)).toBe(false)
  })

  it('다른 회원으로 바뀌면 앞 회원이 보낸 같은 환불을 기다리지 않는다', async () => {
    holdRetry()
    const { result } = renderRetry()
    void confirm(result)
    await advance(0)

    act(() => signIn(OTHER_ADMIN, 'ROLE_ADMIN'))
    expect(result.current.isSending(REFUND_ID)).toBe(false)

    await expect(confirmAndWait(result)).resolves.toEqual(COMPLETED)
    expect(retryRequests()).toHaveLength(2)
  })
})

describe('확인한 지 1분', () => {
  it.each([
    ['처음 보내는 것', () => expireToken(), 0],
    ['로그인 필요 응답 뒤의 한 번', () => answerWith(RETRY, UNAUTHORIZED), 1],
  ])('로그인을 이어 가는 동안 1분이 지나면 %s도 보내지 않고 결과를 모른다고 건넨다', async (_, arrange, sentCount) => {
    const release = holdReissue()
    arrange()
    const { result } = renderRetry()
    const outcome = confirm(result)
    await advance(60_000)

    await release()
    await advance(60_000)
    expect(retryRequests()).toHaveLength(sentCount)
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it('로그인을 1분 안에 이어 가면 보낸다', async () => {
    const release = holdReissue()
    expireToken()
    const { result } = renderRetry()
    const outcome = confirm(result)
    await advance(59_999)

    await release()

    expect(retryRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual(COMPLETED)
  })
})

/** 목록과 운영자 환불을 한 화면처럼 같은 캐시로 그린다. */
const renderScreen = async () => {
  const { result: list, queryClient } = renderList()
  const { result, unmount } = renderRetry(queryClient)
  await advance(0)
  return { list, result, leave: unmount, queryClient }
}

describe('운영자 환불이 끝난 뒤의 조회', () => {
  it.each<[string, Answer | undefined, number[]]>([
    ['완료되면', undefined, [OTHER_REFUND_ID]],
    ['진행 중이면', pendingAnswer(REFUND_ID), [REFUND_ID, OTHER_REFUND_ID]],
    ['거부되면', failure('REFUND_NOT_RETRYABLE'), [REFUND_ID, OTHER_REFUND_ID]],
    ['결과를 모르면', SERVER_ERROR, [REFUND_ID, OTHER_REFUND_ID]],
  ])('%s 목록을 새로 조회한다', async (_, answer, refundIds) => {
    const { list, result } = await renderScreen()
    if (answer) answerWith(RETRY, answer)

    await confirmAndWait(result)

    expect(listRequests()).toHaveLength(2)
    expect(list.current.data).toEqual(pageOf(...refundIds))
  })

  it('먼저 나간 목록 조회가 나중에 옛 값으로 답해도 새로 조회한 목록을 건넨다', async () => {
    const old = deferred<Answer>()
    answerWith(LIST, () => old.promise)
    const { list, result } = await renderScreen()

    await confirmAndWait(result)
    expect(list.current.data).toEqual(pageOf(OTHER_REFUND_ID))
    old.resolve(success(pageOf(REFUND_ID, OTHER_REFUND_ID)))
    await advance(0)

    expect(listRequests()).toHaveLength(2)
    expect(list.current.data).toEqual(pageOf(OTHER_REFUND_ID))
  })

  it('새 조회를 시작할 때까지 답을 기다리는 것으로 보고, 그 조회가 끝나기를 기다리지 않고 결과를 건넨다', async () => {
    const { list, result, queryClient } = await renderScreen()
    answerWith(LIST, NO_ANSWER)
    const fetchingWhenReleased: number[] = []
    queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'success') fetchingWhenReleased.push(queryClient.isFetching())
    })
    let isSettled = false
    void confirm(result).then(() => (isSettled = true))
    await advance(0)

    expect(isSettled).toBe(true)
    expect(fetchingWhenReleased).toEqual([1])
    expect(listRequests()).toHaveLength(2)
    expect(list.current.isFetching).toBe(true)
    expect(result.current.isSending(REFUND_ID)).toBe(false)
  })

  it('화면을 떠난 뒤 끝나도 보고 있는 목록을 새로 조회한다', async () => {
    const release = holdReissue()
    const { list, result, leave } = await renderScreen()
    answerWith(RETRY, UNAUTHORIZED)
    void confirm(result)
    await advance(0)

    leave()
    await release()

    expect(list.current.data).toEqual(pageOf(OTHER_REFUND_ID))
  })

  it('답을 기다리는 동안 다른 회원으로 바뀌면 그 회원의 목록은 새로 조회하지 않는다', async () => {
    const answerRetry = holdRetry()
    const { result } = await renderScreen()
    void confirm(result)
    await advance(0)
    act(() => signIn(OTHER_ADMIN, 'ROLE_ADMIN'))
    await advance(0)
    const sent = listRequests().length

    await answerRetry(completedAnswer(REFUND_ID))

    expect(listRequests()).toHaveLength(sent)
  })
})
