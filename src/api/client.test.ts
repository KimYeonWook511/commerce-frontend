import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerWith, handleWith, sentRequests, type Answer } from '../test/authServer'
import { openTab, type Tab } from '../test/tab'
import type { Login, Member } from './auth'
import type { RequestAsMemberOptions } from './client'

const CART = '/cart'
const REISSUE = '/auth/reissue'
const BUYER: Member = { memberId: 1, email: 'buyer@example.com', role: 'ROLE_USER' }
const OTHER: Member = { memberId: 2, email: 'other@example.com', role: 'ROLE_USER' }

const loginOf = (member: Member, accessToken: string): Login => ({ accessToken, expiresIn: 1800, member })
const succeed = (data: unknown): Answer => ({ status: 200, body: { code: 'SUCCESS', message: '성공', data } })
const fail = (status: number, code: string): Answer => ({ status, body: { code, message: '실패', data: null } })
const REISSUED = succeed(loginOf(BUYER, 'reissued'))
const CART_ANSWER = succeed({ items: [] })
const UNAUTHORIZED = fail(401, 'UNAUTHORIZED')
const REJECTED = fail(401, 'REFRESH_TOKEN_REJECTED')
const UNAVAILABLE = fail(503, 'LOGIN_UNAVAILABLE')

const openSignedInTab = async () => {
  const tab = await openTab()
  tab.store().startLogin(loginOf(BUYER, 'first'))
  return tab
}
const getCart = (tab: Tab, options?: RequestAsMemberOptions) =>
  tab.requestAsMember(BUYER.memberId, { url: CART }, options)

const passTokenLifetime = () => vi.setSystemTime(Date.now() + 1_800_000)

const sentPaths = () => sentRequests().map(({ url }) => url.replace(import.meta.env.VITE_API_BASE_URL ?? '', ''))
const cartTokens = () =>
  sentRequests()
    .filter(({ url }) => url.endsWith(CART))
    .map(({ headers }) => headers.authorization)

/** 끝까지 기다려 실패를 돌려준다. */
const failureOf = async (request: Promise<unknown>): Promise<unknown> => {
  const failure = request.then(
    () => {
      throw new Error('성공했습니다')
    },
    (error: unknown) => error,
  )
  await vi.advanceTimersByTimeAsync(120_000)
  return failure
}
const loginError = (reason: string) => expect.objectContaining({ name: 'LoginError', reason }) as unknown
const unauthorizedError = expect.objectContaining({
  response: expect.objectContaining({ status: 401 }) as unknown,
}) as unknown

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('보내기', () => {
  it('유효한 access token을 Bearer로 싣고 재발급 없이 보낸다', async () => {
    const tab = await openSignedInTab()
    answerWith(CART, CART_ANSWER)
    const response = await tab.requestAsMember(BUYER.memberId, {
      method: 'post',
      url: CART,
      data: { productId: 3 },
      headers: { 'Idempotency-Key': 'key-1' },
    })

    expect(response.data).toMatchObject({ data: { items: [] } })
    expect(sentRequests()).toHaveLength(1)
    expect(sentRequests()[0]).toMatchObject({
      method: 'POST',
      url: `${import.meta.env.VITE_API_BASE_URL ?? ''}${CART}`,
      body: { productId: 3 },
      headers: { authorization: 'Bearer first', 'idempotency-key': 'key-1' },
      withCredentials: false,
    })
  })

  it('유효 시간이 지났으면 재발급을 먼저 받고 새 토큰으로 한 번 보낸다', async () => {
    const tab = await openSignedInTab()
    passTokenLifetime()
    answerWith(REISSUE, REISSUED)
    answerWith(CART, CART_ANSWER)
    await getCart(tab)

    expect(sentPaths()).toEqual([REISSUE, CART])
    expect(cartTokens()).toEqual(['Bearer reissued'])
  })

  it('새로고침해 access token이 없어도 재발급을 먼저 받고 보낸다', async () => {
    await openSignedInTab()
    const reloaded = await openTab()
    answerWith(REISSUE, REISSUED)
    answerWith(CART, CART_ANSWER)
    await getCart(reloaded)

    expect(sentPaths()).toEqual([REISSUE, CART])
    expect(cartTokens()).toEqual(['Bearer reissued'])
  })

  it('여러 요청이 함께 기다려도 재발급은 하나만 나간다', async () => {
    const tab = await openSignedInTab()
    passTokenLifetime()
    answerWith(REISSUE, REISSUED)
    answerWith(CART, CART_ANSWER, CART_ANSWER, CART_ANSWER)
    await Promise.all([getCart(tab), getCart(tab), getCart(tab)])

    expect(sentPaths()).toEqual([REISSUE, CART, CART, CART])
    expect(cartTokens()).toEqual(Array(3).fill('Bearer reissued'))
  })

  it('재발급이 끝내 로그인 일시 불가면 보내지 않고 로그인은 남는다', async () => {
    const tab = await openSignedInTab()
    passTokenLifetime()
    answerWith(REISSUE, UNAVAILABLE, UNAVAILABLE, UNAVAILABLE, UNAVAILABLE)

    expect(await failureOf(getCart(tab))).toEqual(loginError('unavailable'))
    expect(cartTokens()).toEqual([])
    expect(tab.store().user).toEqual(BUYER)
  })

  it('재발급이 모두 거부되면 보내지 않고 로그인이 끝난다', async () => {
    const tab = await openSignedInTab()
    passTokenLifetime()
    answerWith(REISSUE, REJECTED, REJECTED, REJECTED)

    expect(await failureOf(getCart(tab))).toEqual(loginError('ended'))
    expect(cartTokens()).toEqual([])
    expect(tab.store().user).toBeNull()
  })
})

describe('UNAUTHORIZED를 받음', () => {
  it.each([undefined, { resend: false }])('다시 보내기로 고르지 않았으면 로그인만 잇고 받은 오류를 던진다', async (options) => {
    const tab = await openSignedInTab()
    answerWith(CART, UNAUTHORIZED)
    answerWith(REISSUE, REISSUED)

    expect(await failureOf(getCart(tab, options))).toEqual(unauthorizedError)
    expect(sentPaths()).toEqual([CART, REISSUE])
    expect(tab.store()).toMatchObject({ user: BUYER, accessToken: 'reissued' })
  })

  it('다시 보내기로 골랐으면 새 토큰으로 한 번 다시 보낸다', async () => {
    const tab = await openSignedInTab()
    answerWith(CART, UNAUTHORIZED, CART_ANSWER)
    answerWith(REISSUE, REISSUED)

    expect((await getCart(tab, { resend: true })).status).toBe(200)
    expect(sentPaths()).toEqual([CART, REISSUE, CART])
    expect(cartTokens()).toEqual(['Bearer first', 'Bearer reissued'])
    expect(tab.store().user).toEqual(BUYER)
  })

  it('다시 보낸 것도 UNAUTHORIZED면 더 보내지 않고 로그인은 남는다', async () => {
    const tab = await openSignedInTab()
    answerWith(CART, UNAUTHORIZED, UNAUTHORIZED)
    answerWith(REISSUE, REISSUED)

    expect(await failureOf(getCart(tab, { resend: true }))).toEqual(unauthorizedError)
    expect(sentPaths()).toEqual([CART, REISSUE, CART])
    expect(tab.store().user).toEqual(BUYER)
  })

  it.each([
    ['모두 거부되면 로그인이 끝나고', [REJECTED, REJECTED, REJECTED], 'ended', null],
    ['끝내 답을 받지 못하면 로그인은 남고', Array<Answer>(4).fill(UNAVAILABLE), 'unavailable', BUYER],
  ])('재발급이 %s 다시 보내지 않는다', async (_, answers, reason, user) => {
    const tab = await openSignedInTab()
    answerWith(CART, UNAUTHORIZED)
    answerWith(REISSUE, ...answers)

    expect(await failureOf(getCart(tab, { resend: true }))).toEqual(loginError(reason))
    expect(cartTokens()).toHaveLength(1)
    expect(tab.store().user).toEqual(user)
  })

  it('그사이 다른 요청이 새 토큰을 받아 두었으면 재발급하지 않고 그 토큰으로 다시 보낸다', async () => {
    const tab = await openSignedInTab()
    answerWith(REISSUE, REISSUED)
    handleWith(CART, async () => {
      if (cartTokens().length > 1) return CART_ANSWER
      await tab.reissue()
      return UNAUTHORIZED
    })
    await getCart(tab, { resend: true })

    expect(sentPaths()).toEqual([CART, REISSUE, CART])
    expect(cartTokens()).toEqual(['Bearer first', 'Bearer reissued'])
  })

  it.each([
    ['권한 없음', 403, 'FORBIDDEN'],
    ['code가 다른 401', 401, 'SOMETHING_NEW'],
    ['서버 오류', 500, 'INTERNAL_ERROR'],
  ])('%s의 응답이면 재발급하거나 다시 보내지 않고 그대로 던진다', async (_, status, code) => {
    const tab = await openSignedInTab()
    answerWith(CART, fail(status, code))

    expect(await failureOf(getCart(tab, { resend: true }))).toMatchObject({ response: { status } })
    expect(sentPaths()).toEqual([CART])
  })
})

describe('요청을 시작한 회원과 지금 회원이 다름', () => {
  const signInAsOther = (tab: Tab) => tab.store().startLogin(loginOf(OTHER, 'other-token'))

  it.each([
    ['이 탭에서 바뀌었고 토큰이 유효하면', false, false],
    ['이 탭에서 바뀌었고 유효 시간이 지났으면', false, true],
    ['다른 탭에서 바뀌었고 토큰이 유효하면', true, false],
    ['다른 탭에서 바뀌었고 유효 시간이 지났으면', true, true],
  ])('%s 아무것도 보내지 않는다', async (_, isOtherTab, isExpired) => {
    const tab = await openSignedInTab()
    signInAsOther(isOtherTab ? await openTab() : tab)
    if (isExpired) passTokenLifetime()

    expect(await failureOf(getCart(tab))).toEqual(loginError('changed'))
    expect(sentRequests()).toHaveLength(0)
  })

  it('다른 탭에서 로그아웃했으면 보내지 않고 로그인하지 않은 상태가 된다', async () => {
    const tab = await openSignedInTab()
    const otherTab = await openTab()
    otherTab.store().endLogin()

    expect(await failureOf(getCart(tab))).toEqual(loginError('ended'))
    expect(sentRequests()).toHaveLength(0)
    expect(tab.store().user).toBeNull()
  })

  it('재발급이 다른 회원의 것이면 보내지 않는다', async () => {
    const tab = await openSignedInTab()
    passTokenLifetime()
    answerWith(REISSUE, succeed(loginOf(OTHER, 'other-token')))

    expect(await failureOf(getCart(tab))).toEqual(loginError('changed'))
    expect(cartTokens()).toEqual([])
  })

  it('UNAUTHORIZED 뒤의 재발급이 다른 회원의 것이면 다시 보내지 않는다', async () => {
    const tab = await openSignedInTab()
    answerWith(CART, UNAUTHORIZED)
    answerWith(REISSUE, succeed(loginOf(OTHER, 'other-token')))

    expect(await failureOf(getCart(tab, { resend: true }))).toEqual(loginError('changed'))
    expect(cartTokens()).toEqual(['Bearer first'])
  })

  it.each([true, false])('응답을 기다리는 동안 다른 회원으로 로그인해 새 토큰이 있으면 다시 보내기가 %s여도 보내지 않고 바뀐 것을 알린다', async (resend) => {
    const tab = await openSignedInTab()
    handleWith(CART, async () => {
      signInAsOther(tab)
      return UNAUTHORIZED
    })

    expect(await failureOf(getCart(tab, { resend }))).toEqual(loginError('changed'))
    expect(sentPaths()).toEqual([CART])
    expect(tab.store()).toMatchObject({ user: OTHER, accessToken: 'other-token' })
  })

  it('앞 회원의 재발급이 도는 중이면 바뀐 회원의 요청은 새 재발급을 받는다', async () => {
    const tab = await openSignedInTab()
    passTokenLifetime()
    let answerFormer!: (answer: Answer) => void
    handleWith(REISSUE, () => new Promise((resolve) => (answerFormer = resolve)))
    const former = failureOf(getCart(tab))
    await vi.advanceTimersByTimeAsync(0)

    signInAsOther(await openTab())
    answerWith(REISSUE, succeed(loginOf(OTHER, 'other-reissued')))
    answerWith(CART, CART_ANSWER)
    await tab.requestAsMember(OTHER.memberId, { url: CART })
    answerFormer(REISSUED)

    expect(await former).toEqual(loginError('changed'))
    expect(sentPaths()).toEqual([REISSUE, REISSUE, CART])
    expect(cartTokens()).toEqual(['Bearer other-reissued'])
  })

  it('재발급 직후 다른 탭에서 같은 회원이 다시 로그인해 토큰이 버려졌으면 보내지 않는다', async () => {
    const tab = await openSignedInTab()
    const otherTab = await openTab()
    passTokenLifetime()
    answerWith(REISSUE, REISSUED)
    tab.setReissueLock(async (_, task) => {
      const result = await task()
      otherTab.store().startLogin(loginOf(BUYER, 'relogged-in'))
      return result
    })

    expect(await failureOf(getCart(tab))).toEqual(loginError('changed'))
    expect(cartTokens()).toEqual([])
  })
})

describe('보내기 직전의 확인', () => {
  const abandonedError = expect.objectContaining({ name: 'RequestAbandonedError' }) as unknown

  /** 재발급의 답이 오는 동안 요청이 필요 없어진다. */
  const loseInterestDuringReissue = () => {
    let isWanted = true
    handleWith(REISSUE, async () => {
      isWanted = false
      return REISSUED
    })
    return () => isWanted
  }

  it('처음부터 필요 없는 요청이면 보내지 않는다', async () => {
    const tab = await openSignedInTab()

    expect(await failureOf(getCart(tab, { isWanted: () => false }))).toEqual(abandonedError)
    expect(sentRequests()).toHaveLength(0)
  })

  it('첫 전송 전의 재발급을 기다리는 동안 필요 없어지면 보내지 않고 로그인은 이어진다', async () => {
    const tab = await openSignedInTab()
    passTokenLifetime()
    const isWanted = loseInterestDuringReissue()

    expect(await failureOf(getCart(tab, { isWanted }))).toEqual(abandonedError)
    expect(sentPaths()).toEqual([REISSUE])
    expect(tab.store()).toMatchObject({ user: BUYER, accessToken: 'reissued' })
  })

  it('UNAUTHORIZED 뒤의 재발급을 기다리는 동안 필요 없어지면 다시 보내지 않는다', async () => {
    const tab = await openSignedInTab()
    answerWith(CART, UNAUTHORIZED)
    const isWanted = loseInterestDuringReissue()

    expect(await failureOf(getCart(tab, { resend: true, isWanted }))).toEqual(abandonedError)
    expect(sentPaths()).toEqual([CART, REISSUE])
  })

  it('계속 필요하면 첫 전송과 다시 보내기 직전마다 확인하고 보낸다', async () => {
    const tab = await openSignedInTab()
    answerWith(CART, UNAUTHORIZED, CART_ANSWER)
    answerWith(REISSUE, REISSUED)
    const isWanted = vi.fn(() => true)

    expect((await getCart(tab, { resend: true, isWanted })).status).toBe(200)
    expect(sentPaths()).toEqual([CART, REISSUE, CART])
    expect(isWanted).toHaveBeenCalledTimes(2)
  })
})
