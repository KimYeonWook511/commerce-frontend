import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager, type QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminStockChange, AdminStockHistory } from '../../api/admin/stocks'
import { useAuthStore } from '../../store/authStore'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { loginAnswer, signIn, signOut } from '../../test/member'
import { renderHookWithProviders } from '../../test/render'
import {
  useAdminStock,
  useAdminStockHistories,
  useChangeAdminStock,
  useRefreshAdminStock,
  type AdminStockChangeOutcome,
} from './useAdminStock'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN = 'admin@example.com'
const OTHER_ADMIN = 'other@example.com'
const REISSUE = '/auth/reissue'
const PRODUCT_ID = 3
const STOCK_PATH = `/admin/products/${PRODUCT_ID}/stock`
const HISTORIES_PATH = `${STOCK_PATH}/histories`
const CHANGE_PATH = /\/stock\/(increase|decrease)$/

const STATUS_OF_CODE: Record<string, number> = {
  INVALID_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  PRODUCT_NOT_FOUND: 404,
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

const stockOf = (stockQuantity: number) => ({ productId: PRODUCT_ID, stockQuantity, soldOut: stockQuantity === 0 })
const lineOf = (stockQuantity: number): AdminStockHistory => ({
  changedAt: '2026-11-18T10:05:00+09:00',
  changeQuantity: 1,
  stockQuantity,
  reason: 'INBOUND',
  memo: null,
  operator: { memberId: 12, username: '김운영' },
  orderId: null,
})
const historyOf = (stockQuantity: number) => ({ totalCount: 21, totalPages: 2, histories: [lineOf(stockQuantity)] })

/** 가짜 서버의 지금 재고 수량. 이력에는 마지막 줄의 바뀐 뒤 수량으로 나온다 */
let serverQuantity = 0

const changeInServer: Handler = async ({ url, body }) => {
  const { quantity } = body as { quantity: number }
  serverQuantity += url.endsWith('increase') ? quantity : -quantity
  return success({ stockQuantity: serverQuantity })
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

const pathOf = (url: string) => new URL(url, 'http://localhost').pathname
const requestsTo = (path: string) => sentRequests().filter(({ url }) => pathOf(url) === path)
const changeRequests = () => sentRequests().filter(({ url }) => CHANGE_PATH.test(pathOf(url)))
const sentKeys = () => changeRequests().map(({ headers }) => headers['idempotency-key'])

const muteConsole = () => vi.spyOn(console, 'error').mockImplementation(() => {})

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  signIn(ADMIN, 'ROLE_ADMIN')
  serverQuantity = 50
  handleWith(STOCK_PATH, async () => success(stockOf(serverQuantity)))
  handleWith(HISTORIES_PATH, async () => success(historyOf(serverQuantity)))
  handleWith(CHANGE_PATH, changeInServer)
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const QUERIES = {
  재고: {
    path: STOCK_PATH,
    data: stockOf(50),
    malformed: success({ ...stockOf(50), soldOut: '받은 값' }),
    useQueryHook: (productId: number) => useAdminStock(productId),
  },
  이력: {
    path: HISTORIES_PATH,
    data: historyOf(50),
    malformed: success({ ...historyOf(50), histories: [{ ...lineOf(50), reason: '받은 값' }] }),
    useQueryHook: (productId: number) => useAdminStockHistories(productId, 1),
  },
} as const
const QUERY_NAMES = Object.keys(QUERIES) as (keyof typeof QUERIES)[]

describe.each(QUERY_NAMES)('%s 조회', (name) => {
  const { path, data, malformed, useQueryHook } = QUERIES[name]
  const render = (productId = PRODUCT_ID) =>
    renderHookWithProviders((): ReturnType<typeof useAdminStock> | ReturnType<typeof useAdminStockHistories> =>
      useQueryHook(productId),
    )
  const requests = () => requestsTo(path)

  it('받은 값을 건넨다', async () => {
    const { result } = render()
    await advance(0)

    expect(result.current.data).toEqual(data)
    expect(result.current.failure).toBeNull()
    expect(requests()).toHaveLength(1)
  })

  it.each([true, false])('실패하면 3초 간격으로 3번 다시 부른 뒤 실패를 건넨다 (온라인: %s)', async (isOnline) => {
    onlineManager.setOnline(isOnline)
    handleWith(path, async () => SERVER_ERROR)
    const { result } = render()
    await advance(2_999)
    expect(requests()).toHaveLength(1)
    await advance(1)
    expect(requests()).toHaveLength(2)
    await advance(5_999)
    expect(requests()).toHaveLength(3)
    expect(result.current.failure).toBeNull()

    await advance(1)
    expect(requests()).toHaveLength(4)
    expect(result.current.failure).toEqual({ kind: 'failed' })
    await advance(60_000)
    expect(requests()).toHaveLength(4)
  })

  it('10초 동안 답이 없어도 3초 뒤 다시 부른다', async () => {
    answerWith(path, NO_ANSWER)
    const { result } = render()
    await advance(12_999)
    expect(requests()).toHaveLength(1)

    await advance(1)
    expect(result.current.data).toEqual(data)
  })

  it('로그인을 이어 가지 못하면 다시 부르지 않고 실패를 건넨다', async () => {
    handleWith(REISSUE, disconnect)
    expireToken()
    const { result } = render()
    await advance(60_000)

    const sent = sentRequests().length
    expect(requests()).toHaveLength(0)
    expect(result.current.failure).toEqual({ kind: 'failed' })
    await advance(60_000)
    expect(sentRequests()).toHaveLength(sent)
  })

  it.each([
    ['FORBIDDEN', 'forbidden'],
    ['PRODUCT_NOT_FOUND', 'notFound'],
  ])('%s를 받으면 다시 부르지 않는다', async (code, kind) => {
    handleWith(path, async () => failure(code))
    const { result } = render()
    await advance(60_000)

    expect(requests()).toHaveLength(1)
    expect(result.current.failure).toEqual({ kind })
  })

  it.each([
    ['모양이 어긋난 응답', malformed],
    ['계약에 없는 code', NEW_CODE],
  ])('%s는 다시 부르지 않고, 토큰과 받은 값 없이 console에 남긴다', async (_, answer) => {
    const logged = muteConsole()
    handleWith(path, async () => answer)
    const { result } = render()
    await advance(60_000)

    expect(requests()).toHaveLength(1)
    expect(result.current.failure).toEqual({ kind: 'other' })
    expect(result.current.data).toBeUndefined()
    expect(logged).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/test-access-token|받은 값|SOMETHING_NEW/)
  })

  it('reload는 받은 값을 둔 채 다시 조회한다', async () => {
    const { result } = render()
    await advance(0)
    const late = deferred<Answer>()
    answerWith(path, () => late.promise)

    act(() => result.current.reload())
    await advance(0)

    expect(requests()).toHaveLength(2)
    expect(result.current.isFetching).toBe(true)
    expect(result.current.data).toEqual(data)
  })

  it('받은 뒤의 조회가 실패하면 실패를 건네고, reload로 다시 받으면 실패가 사라진다', async () => {
    const { result } = render()
    await advance(0)
    answerWith(path, failure('FORBIDDEN'))
    act(() => result.current.reload())
    await advance(0)
    expect(result.current.failure).toEqual({ kind: 'forbidden' })

    act(() => result.current.reload())
    await advance(0)
    expect(result.current.failure).toBeNull()
    expect(result.current.data).toEqual(data)
  })

  it('탭으로 돌아오거나 인터넷이 이어지면 다시 조회한다', async () => {
    render()
    await advance(0)

    act(() => focusManager.setFocused(false))
    act(() => focusManager.setFocused(true))
    await advance(0)
    expect(requests()).toHaveLength(2)

    act(() => onlineManager.setOnline(false))
    act(() => onlineManager.setOnline(true))
    await advance(0)
    expect(requests()).toHaveLength(3)
  })

  it('다른 회원으로 바뀌면 앞 회원이 받은 값을 보이지 않고 새로 조회한다', async () => {
    const { result } = render()
    await advance(0)
    const late = deferred<Answer>()
    answerWith(path, () => late.promise)

    act(() => signIn(OTHER_ADMIN, 'ROLE_ADMIN'))
    await advance(0)

    expect(requests()).toHaveLength(2)
    expect(result.current.data).toBeUndefined()
  })

  it.each([
    ['로그인하지 않았으면', () => signOut(), PRODUCT_ID],
    ['상품 번호가 NaN이면', () => {}, NaN],
  ])('%s 조회하지 않는다', async (_, arrange, productId) => {
    arrange()
    const { result } = render(productId)
    await advance(0)
    act(() => result.current.reload())
    await advance(0)

    expect(sentRequests()).toHaveLength(0)
  })
})

describe('이력의 페이지', () => {
  it('페이지를 넘기는 동안 앞 페이지를 두고, 받으면 그 페이지를 건넨다', async () => {
    let page = 1
    const { result, rerender } = renderHookWithProviders(() => useAdminStockHistories(PRODUCT_ID, page))
    await advance(0)
    const late = deferred<Answer>()
    answerWith(HISTORIES_PATH, () => late.promise)

    page = 2
    rerender(undefined)
    await advance(0)
    expect(requestsTo(HISTORIES_PATH).map(({ url }) => new URL(url, 'http://localhost').search)).toEqual(['?page=1', '?page=2'])
    expect(result.current.data).toEqual(historyOf(50))
    expect(result.current.isPlaceholderData).toBe(true)

    late.resolve(success(historyOf(1)))
    await advance(0)
    expect(result.current.data).toEqual(historyOf(1))
    expect(result.current.isPlaceholderData).toBe(false)
  })

  it('넘긴 페이지의 조회가 실패하면 앞 페이지를 건네지 않는다', async () => {
    let page = 1
    const { result, rerender } = renderHookWithProviders(() => useAdminStockHistories(PRODUCT_ID, page))
    await advance(0)
    handleWith(HISTORIES_PATH, async () => SERVER_ERROR)

    page = 2
    rerender(undefined)
    await advance(9_000)

    expect(result.current.failure).toEqual({ kind: 'failed' })
    expect(result.current.data).toBeUndefined()
  })
})

const INBOUND: AdminStockChange = { direction: 'increase', reason: 'INBOUND', quantity: 10, memo: '첫 입고' }
const DISPOSAL: AdminStockChange = { direction: 'decrease', reason: 'DISPOSAL', quantity: 4 }

const ON_SCREEN = { bySignedInMember: true, isOnScreen: true }
const FIRST = { ...ON_SCREEN, isEarlierUnknown: false }
const AGAIN = { ...ON_SCREEN, isEarlierUnknown: true }
const SUCCEEDED = { kind: 'succeeded' }
const UNKNOWN = { kind: 'unknown', outsideContract: false }

const renderChange = (queryClient?: QueryClient) =>
  renderHookWithProviders(() => useChangeAdminStock(PRODUCT_ID), { queryClient })

type ChangeHook = { current: ReturnType<typeof useChangeAdminStock> }

/** 확인 창에서 확인하고 결과를 돌려준다. */
const confirm = ({ current }: ChangeHook, change: AdminStockChange) => {
  let outcome!: Promise<AdminStockChangeOutcome>
  act(() => {
    outcome = current.change(change)
  })
  return outcome
}

/** `answer`를 받는 변경을 보내고 결과까지 기다린다. `answer`가 없으면 서버가 반영한다. */
const confirmAndWait = async (hook: ChangeHook, change: AdminStockChange, answer?: Answer | Handler) => {
  if (answer) answerWith(CHANGE_PATH, answer)
  const outcome = confirm(hook, change)
  await advance(0)
  return outcome
}

describe('재고 변경', () => {
  it.each([
    [INBOUND, `${STOCK_PATH}/increase`, { reason: 'INBOUND', quantity: 10, memo: '첫 입고' }],
    [DISPOSAL, `${STOCK_PATH}/decrease`, { reason: 'DISPOSAL', quantity: 4 }],
  ])('확인한 내용을 한 번 보내고 결과를 건넨다 ($direction)', async (change, path, body) => {
    const { result } = renderChange()
    const outcome = await confirmAndWait(result, change)

    expect(outcome).toEqual({ ...SUCCEEDED, ...FIRST })
    expect(changeRequests().map(({ url }) => pathOf(url))).toEqual([path])
    expect(changeRequests()[0].body).toEqual(body)
    expect(sentKeys()[0]).toMatch(/^[0-9a-f-]{36}$/)
  })

  it.each([
    ['  박스 파손 ', { memo: '박스 파손' }],
    ['\t탭\u3000', { memo: '\t탭\u3000' }],
    ['   ', {}],
  ])('메모는 앞뒤의 U+0020만 떼어 보내고, 비면 싣지 않는다 (%j)', async (memo, sent) => {
    const { result } = renderChange()
    await confirmAndWait(result, { ...INBOUND, memo })

    expect(changeRequests()[0].body).toEqual({ reason: 'INBOUND', quantity: 10, ...sent })
  })

  it.each<[string, Answer, AdminStockChange, object]>([
    ['INVALID_REQUEST', failure('INVALID_REQUEST', { quantity: '너무 큼' }), INBOUND, { kind: 'rejected', reasons: { quantity: '너무 큼' } }],
    ['STOCK_NOT_ENOUGH', failure('STOCK_NOT_ENOUGH'), DISPOSAL, { kind: 'notEnough' }],
    ['STOCK_LIMIT_EXCEEDED', failure('STOCK_LIMIT_EXCEEDED'), INBOUND, { kind: 'limitExceeded' }],
  ])('%s를 받으면 이유를 건넨다', async (_, answer, change, expected) => {
    const { result } = renderChange()

    await expect(confirmAndWait(result, change, answer)).resolves.toEqual({ ...expected, ...FIRST })
  })

  it.each<[string, Answer | Handler]>([
    ['서버 오류를 받으면', SERVER_ERROR],
    ['연결이 끊기면', disconnect],
    ['10초 동안 답이 없으면', NO_ANSWER],
  ])('%s 저절로 다시 보내지 않고 결과를 모른다고 건넨다', async (_, answer) => {
    answerWith(CHANGE_PATH, answer)
    const { result } = renderChange()
    const outcome = confirm(result, INBOUND)
    await advance(120_000)

    expect(changeRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual({ ...UNKNOWN, ...FIRST })
  })

  it.each([
    ['모양이 어긋난 응답', success({ stockQuantity: '받은 값' })],
    ['계약에 없는 code', NEW_CODE],
  ])('%s를 받으면 토큰과 받은 값 없이 console에 남기고 결과를 모른다고 건넨다', async (_, answer) => {
    const logged = muteConsole()
    const { result } = renderChange()
    const outcome = await confirmAndWait(result, INBOUND, answer)

    expect(outcome).toEqual({ kind: 'unknown', outsideContract: true, ...FIRST })
    expect(logged).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/test-access-token|받은 값|SOMETHING_NEW/)
  })

  it('오프라인이어도 미루지 않고 바로 보낸다', async () => {
    onlineManager.setOnline(false)
    const { result } = renderChange()
    await confirmAndWait(result, INBOUND)

    expect(changeRequests()).toHaveLength(1)
  })

  it('로그인 필요 응답을 받으면 로그인을 이어 간 뒤 같은 키로 한 번만 다시 보낸다', async () => {
    handleWith(REISSUE, async () => loginAnswer(ADMIN, 'ROLE_ADMIN'))
    handleWith(CHANGE_PATH, async () => UNAUTHORIZED)
    const { result } = renderChange()
    const outcome = confirm(result, INBOUND)
    await advance(60_000)

    expect(sentKeys()).toHaveLength(2)
    expect(new Set(sentKeys()).size).toBe(1)
    await expect(outcome).resolves.toEqual({ ...UNKNOWN, ...FIRST })
  })

  it('로그인이 끝났으면 다시 보내지 않고 로그인이 끝났다고 건넨다', async () => {
    const answer = deferred<Answer>()
    answerWith(CHANGE_PATH, () => answer.promise)
    const { result } = renderChange()
    const outcome = confirm(result, INBOUND)
    await advance(0)

    act(() => signOut())
    answer.resolve(UNAUTHORIZED)
    await advance(60_000)

    expect(changeRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual({ kind: 'loginEnded', ...FIRST, bySignedInMember: false })
  })

  it.each([
    ['로그아웃하면', () => signOut()],
    ['다른 회원으로 바뀌면', () => signIn(OTHER_ADMIN, 'ROLE_ADMIN')],
  ])('답을 기다리는 동안 %s 보낸 회원이 로그인해 있지 않다고 건넨다', async (_, changeMember) => {
    const answer = deferred<Answer>()
    answerWith(CHANGE_PATH, () => answer.promise)
    const { result } = renderChange()
    const outcome = confirm(result, INBOUND)
    await advance(0)

    act(changeMember)
    answer.resolve(success({ stockQuantity: 60 }))
    await advance(0)

    await expect(outcome).resolves.toEqual({ ...SUCCEEDED, ...FIRST, bySignedInMember: false })
  })

  it('화면을 떠나도 보내기를 그만두지 않고, 떠 있지 않다고 건넨다', async () => {
    const release = holdReissue()
    expireToken()
    const { result, unmount } = renderChange()
    const outcome = confirm(result, INBOUND)
    await advance(0)

    unmount()
    await release()

    expect(changeRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual({ ...SUCCEEDED, ...FIRST, isOnScreen: false })
  })
})

describe('답을 기다리는 동안', () => {
  it('같은 내용은 보내지 않고, 답을 받으면 다시 보낼 수 있다', async () => {
    const answer = deferred<Answer>()
    answerWith(CHANGE_PATH, () => answer.promise)
    const { result } = renderChange()
    const first = confirm(result, INBOUND)
    await expect(confirm(result, INBOUND)).resolves.toEqual({ kind: 'notSent' })
    await advance(0)
    await expect(confirm(result, { ...INBOUND, memo: ' 첫 입고 ' })).resolves.toEqual({ kind: 'notSent' })
    expect(changeRequests()).toHaveLength(1)

    answer.resolve(success({ stockQuantity: 60 }))
    await advance(0)
    await expect(first).resolves.toEqual({ ...SUCCEEDED, ...FIRST })

    await confirmAndWait(result, INBOUND)
    expect(changeRequests()).toHaveLength(2)
  })

  it('내용이 다르면 앞의 답을 기다리지 않고 다른 키로 보내며, 내용마다 기다리는지를 알린다', async () => {
    const answer = deferred<Answer>()
    const otherAnswer = deferred<Answer>()
    answerWith(CHANGE_PATH, () => answer.promise, () => otherAnswer.promise)
    const other = { ...INBOUND, quantity: 20 }
    const { result } = renderChange()
    expect(result.current.isSending(INBOUND)).toBe(false)

    const first = confirm(result, INBOUND)
    await advance(0)
    expect(result.current.isSending(INBOUND)).toBe(true)
    expect(result.current.isSending({ ...INBOUND, memo: '첫 입고  ' })).toBe(true)
    expect(result.current.isSending(other)).toBe(false)

    const second = confirm(result, other)
    await advance(0)
    expect(new Set(sentKeys()).size).toBe(2)
    expect(result.current.isSending(other)).toBe(true)

    otherAnswer.resolve(success({ stockQuantity: 70 }))
    await advance(0)
    await expect(second).resolves.toEqual({ ...SUCCEEDED, ...FIRST })
    expect(result.current.isSending(other)).toBe(false)
    expect(result.current.isSending(INBOUND)).toBe(true)

    answer.resolve(failure('STOCK_LIMIT_EXCEEDED'))
    await advance(0)
    await expect(first).resolves.toEqual({ kind: 'limitExceeded', ...FIRST })
    expect(result.current.isSending(INBOUND)).toBe(false)
  })
})

describe('재고 멱등 키', () => {
  const ADJUSTMENT: AdminStockChange = { direction: 'increase', reason: 'ADJUSTMENT', quantity: 10, memo: '첫 입고' }

  it.each<[string, AdminStockChange, AdminStockChange]>([
    ['늘리기인지 줄이기인지가', ADJUSTMENT, { ...ADJUSTMENT, direction: 'decrease' } as AdminStockChange],
    ['사유가', INBOUND, ADJUSTMENT],
    ['수량이', INBOUND, { ...INBOUND, quantity: 11 }],
    ['메모가', INBOUND, { ...INBOUND, memo: '둘째 입고' }],
    ['메모의 앞뒤 탭이', INBOUND, { ...INBOUND, memo: '첫 입고\t' }],
  ])('결과를 모르고 끝난 것과 %s 다르면 다른 키를 쓴다', async (_, first, second) => {
    const { result } = renderChange()
    await confirmAndWait(result, first, SERVER_ERROR)
    const outcome = await confirmAndWait(result, second)

    expect(new Set(sentKeys()).size).toBe(2)
    expect(outcome).toEqual({ ...SUCCEEDED, ...FIRST })
  })

  it.each<[string, string | undefined, string | undefined]>([
    ['메모의 앞뒤 공백만 다르면', '첫 입고', '  첫 입고 '],
    ['메모가 없는 것과 공백뿐인 것은', undefined, '  '],
  ])('결과를 모르고 끝난 것과 %s 같은 키와 같은 본문을 보낸다', async (_, memo, again) => {
    const { result } = renderChange()
    await confirmAndWait(result, { ...INBOUND, memo }, SERVER_ERROR)
    await confirmAndWait(result, { ...INBOUND, memo: again })

    expect(new Set(sentKeys()).size).toBe(1)
    expect(changeRequests()[1].body).toEqual(changeRequests()[0].body)
  })

  const REJECTIONS = [
    ['입력이 거부되면', failure('INVALID_REQUEST', {})],
    ['재고 상한을 넘으면', failure('STOCK_LIMIT_EXCEEDED')],
    ['키가 다른 변경에 쓰였으면', failure('STOCK_IDEMPOTENCY_KEY_CONFLICT')],
    ['상품이 없으면', failure('PRODUCT_NOT_FOUND')],
    ['권한이 없으면', failure('FORBIDDEN')],
  ] as const

  describe('결과를 모르고 끝난 적이 없는 내용', () => {
    it('성공하면 다음에는 새 키를 쓴다', async () => {
      const { result } = renderChange()
      await confirmAndWait(result, INBOUND)
      const outcome = await confirmAndWait(result, INBOUND)

      expect(new Set(sentKeys()).size).toBe(2)
      expect(outcome).toEqual({ ...SUCCEEDED, ...FIRST })
    })

    it('결과를 모르면 다른 변경이 성공한 뒤에도 같은 키를 쓴다', async () => {
      const { result } = renderChange()
      await confirmAndWait(result, INBOUND, SERVER_ERROR)
      await confirmAndWait(result, DISPOSAL)
      const outcome = await confirmAndWait(result, INBOUND)

      const [first, other, again] = sentKeys()
      expect(again).toBe(first)
      expect(other).not.toBe(first)
      expect(outcome).toEqual({ ...SUCCEEDED, ...AGAIN })
    })

    it.each(REJECTIONS)('%s 다음에는 새 키를 쓴다', async (_, rejection) => {
      const { result } = renderChange()
      await confirmAndWait(result, INBOUND, rejection)
      const outcome = await confirmAndWait(result, INBOUND)

      expect(new Set(sentKeys()).size).toBe(2)
      expect(outcome).toEqual({ ...SUCCEEDED, ...FIRST })
    })
  })

  describe('결과를 모르고 끝난 적이 있는 내용', () => {
    it('성공하면 다음에는 새 키를 쓴다', async () => {
      const { result } = renderChange()
      await confirmAndWait(result, INBOUND, SERVER_ERROR)
      await confirmAndWait(result, INBOUND)
      const outcome = await confirmAndWait(result, INBOUND)

      const [first, again, next] = sentKeys()
      expect(again).toBe(first)
      expect(next).not.toBe(first)
      expect(outcome).toEqual({ ...SUCCEEDED, ...FIRST })
    })

    it('또 결과를 몰라도 같은 키를 쓴다', async () => {
      const { result } = renderChange()
      await confirmAndWait(result, INBOUND, SERVER_ERROR)
      await expect(confirmAndWait(result, INBOUND, disconnect)).resolves.toEqual({ ...UNKNOWN, ...AGAIN })
      await confirmAndWait(result, INBOUND)

      expect(sentKeys()).toHaveLength(3)
      expect(new Set(sentKeys()).size).toBe(1)
    })

    it.each(REJECTIONS)('%s 앞서 결과를 몰랐다고 건네고 다음에도 같은 키를 쓴다', async (_, rejection) => {
      const { result } = renderChange()
      await confirmAndWait(result, INBOUND, SERVER_ERROR)
      await expect(confirmAndWait(result, INBOUND, rejection)).resolves.toMatchObject(AGAIN)
      await expect(confirmAndWait(result, INBOUND)).resolves.toEqual({ ...SUCCEEDED, ...AGAIN })

      expect(sentKeys()).toHaveLength(3)
      expect(new Set(sentKeys()).size).toBe(1)
    })
  })

  it('화면을 다시 열면 결과를 모르고 끝난 내용도 새 키로 보낸다', async () => {
    const { result, unmount, queryClient } = renderChange()
    await confirmAndWait(result, INBOUND, SERVER_ERROR)
    unmount()
    const { result: reopened } = renderChange(queryClient)
    const outcome = await confirmAndWait(reopened, INBOUND)

    expect(new Set(sentKeys()).size).toBe(2)
    expect(outcome).toEqual({ ...SUCCEEDED, ...FIRST })
  })
})

describe('확인한 지 1분', () => {
  it.each([
    ['처음 보내는 것', () => expireToken(), 0],
    ['로그인 필요 응답 뒤의 한 번', () => answerWith(CHANGE_PATH, UNAUTHORIZED), 1],
  ])('로그인을 이어 가는 동안 1분이 지나면 %s도 보내지 않고 결과를 모른다고 건네며, 다시 보내면 같은 키다', async (_, arrange, sentCount) => {
    const release = holdReissue()
    arrange()
    const { result } = renderChange()
    const outcome = confirm(result, INBOUND)
    await advance(60_000)

    await release()
    await advance(60_000)
    expect(changeRequests()).toHaveLength(sentCount)
    await expect(outcome).resolves.toEqual({ ...UNKNOWN, ...FIRST })

    await expect(confirmAndWait(result, INBOUND)).resolves.toEqual({ ...SUCCEEDED, ...AGAIN })
    expect(changeRequests()).toHaveLength(sentCount + 1)
    expect(new Set(sentKeys()).size).toBe(1)
  })

  it('로그인을 1분 안에 이어 가면 보낸다', async () => {
    const release = holdReissue()
    expireToken()
    const { result } = renderChange()
    const outcome = confirm(result, INBOUND)
    await advance(59_999)

    await release()

    expect(changeRequests()).toHaveLength(1)
    await expect(outcome).resolves.toEqual({ ...SUCCEEDED, ...FIRST })
  })
})

const renderQueries = () =>
  renderHookWithProviders(() => ({
    stock: useAdminStock(PRODUCT_ID),
    histories: useAdminStockHistories(PRODUCT_ID, 1),
    refresh: useRefreshAdminStock(PRODUCT_ID),
  }))

/** 재고와 이력의 다음 조회를 붙잡았다가, 돌려준 함수를 부르면 옛 수량으로 답한다. */
const holdQueries = (oldQuantity: number) => {
  const stock = deferred<Answer>()
  const histories = deferred<Answer>()
  answerWith(STOCK_PATH, () => stock.promise)
  answerWith(HISTORIES_PATH, () => histories.promise)
  return async () => {
    stock.resolve(success(stockOf(oldQuantity)))
    histories.resolve(success(historyOf(oldQuantity)))
    await advance(0)
  }
}

describe('변경이 끝난 뒤의 조회', () => {
  it.each<[string, Answer | undefined, number]>([
    ['성공하면', undefined, 60],
    ['거부되면', failure('STOCK_LIMIT_EXCEEDED'), 50],
    ['결과를 모르면', SERVER_ERROR, 50],
  ])('%s 재고와 이력을 새로 조회한다', async (_, answer, quantity) => {
    const { result: queries, queryClient } = renderQueries()
    const { result } = renderChange(queryClient)
    await advance(0)

    await confirmAndWait(result, INBOUND, answer)

    expect(requestsTo(STOCK_PATH)).toHaveLength(2)
    expect(requestsTo(HISTORIES_PATH)).toHaveLength(2)
    expect(queries.current.stock.data).toEqual(stockOf(quantity))
    expect(queries.current.histories.data).toEqual(historyOf(quantity))
  })

  it('응답에 실린 수량이 아니라 새로 조회한 수량을 건넨다', async () => {
    const { result: queries, queryClient } = renderQueries()
    const { result } = renderChange(queryClient)
    await advance(0)

    await confirmAndWait(result, INBOUND, success({ stockQuantity: 999 }))

    expect(queries.current.stock.data).toEqual(stockOf(50))
  })

  it('먼저 나간 첫 조회가 나중에 옛 값으로 답해도 새로 조회한 값을 건넨다', async () => {
    const answerOld = holdQueries(50)
    const { result: queries, queryClient } = renderQueries()
    const { result } = renderChange(queryClient)
    await advance(0)

    await confirmAndWait(result, INBOUND)
    await answerOld()

    expect(requestsTo(STOCK_PATH)).toHaveLength(2)
    expect(requestsTo(HISTORIES_PATH)).toHaveLength(2)
    expect(queries.current.stock.data).toEqual(stockOf(60))
    expect(queries.current.histories.data).toEqual(historyOf(60))
  })

  it('새 조회를 시작한 뒤에, 그 답을 기다리지 않고 결과를 건넨다', async () => {
    const { queryClient } = renderQueries()
    const { result } = renderChange(queryClient)
    await advance(0)
    holdQueries(50)
    let sentAtOutcome = 0
    void confirm(result, INBOUND).then(() => {
      sentAtOutcome = requestsTo(STOCK_PATH).length
    })
    await advance(0)

    expect(sentAtOutcome).toBe(2)
  })

  it('화면을 떠난 뒤 끝나도 같은 상품을 보고 있는 화면의 재고와 이력을 새로 조회한다', async () => {
    const release = holdReissue()
    const { result: queries, queryClient } = renderQueries()
    const { result, unmount } = renderChange(queryClient)
    await advance(0)
    answerWith(CHANGE_PATH, UNAUTHORIZED)
    void confirm(result, INBOUND)
    await advance(0)

    unmount()
    await release()

    expect(queries.current.stock.data).toEqual(stockOf(60))
    expect(queries.current.histories.data).toEqual(historyOf(60))
  })
})

describe('useRefreshAdminStock', () => {
  it('받은 값을 둔 채 먼저 나간 조회를 버리고 재고와 이력을 새로 조회한다', async () => {
    const { result } = renderQueries()
    await advance(0)
    const answerOld = holdQueries(1)
    act(() => {
      result.current.stock.reload()
      result.current.histories.reload()
    })
    await advance(0)
    serverQuantity = 70

    act(() => void result.current.refresh())
    expect(result.current.stock.data).toEqual(stockOf(50))
    await advance(0)
    await answerOld()

    expect(requestsTo(STOCK_PATH)).toHaveLength(3)
    expect(result.current.stock.data).toEqual(stockOf(70))
    expect(result.current.histories.data).toEqual(historyOf(70))
  })
})
