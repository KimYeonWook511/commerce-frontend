import { act, screen } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fillMockCart, resetMockCarts } from '../../mocks/cart'
import { resetMockProducts } from '../../mocks/products'
import { useAuthStore } from '../../store/authStore'
import { advance, button, openApp, press, screenOf } from '../../test/app'
import { NO_ANSWER, answerWith, handleWith, sentRequests, type Answer } from '../../test/authServer'
import { answerAsMember, loginAnswer, memberIdOf, signIn, signOut } from '../../test/member'
import { answerOrderHistory, historyEntryOf } from '../../test/orders'
import { answerMockProducts, answerProductList } from '../../test/products'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

/** jsdom에는 없다. `AuthRoot`를 불러올 때 읽으므로 그 전에 넣는다. */
const requestLock = vi.hoisted(() => {
  const request = vi.fn((_name: string, _options: LockOptions, task: () => unknown): unknown => task())
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } })
  return request
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER = 'other@example.com'
const REISSUE = '/auth/reissue'
const CHECK_FAILED = '로그인을 확인하지 못했습니다. 잠시 뒤 다시 해 주세요.'
/** 재발급을 다시 보내다 그만둘 때까지 */
const UNTIL_GIVEN_UP = 60_000

const fail = (status: number, code: string): Answer => ({ status, body: { code, message: '요청 실패', data: null } })
const UNAVAILABLE = fail(503, 'LOGIN_UNAVAILABLE')

const reissues = () => sentRequests().filter(({ url }) => url.endsWith(REISSUE))
const user = () => useAuthStore.getState().user

const expectOrders = () => {
  expect(screen.getByRole('heading', { name: '주문 내역' })).toBeTruthy()
  expect(screen.getAllByRole('button', { name: '주문 취소' }).length).toBeGreaterThan(0)
  expect(document.querySelector('.animate-spin')).toBeNull()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(toast.error).mockClear()
  requestLock.mockClear()
  resetMockProducts()
  resetMockCarts()
  localStorage.clear()
  signIn(BUYER)
  answerAsMember()
  answerProductList()
  answerMockProducts(1)
  answerOrderHistory(historyEntryOf(1))
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('앱을 열 때의 로그인 확인', () => {
  it('저장된 회원이 있으면 탭 사이의 잠금을 얻은 뒤에 재발급을 한 번 보내고, 화면을 옮겨도 더 보내지 않는다', async () => {
    let grant!: () => void
    requestLock.mockImplementationOnce((_name, _options, task) => new Promise((resolve) => (grant = () => resolve(task()))))
    const app = await openApp('/orders')
    expect(requestLock).toHaveBeenCalledTimes(1)
    expect(reissues()).toHaveLength(0)

    grant()
    await advance(0)
    expect(reissues()).toHaveLength(1)

    await press(screen.getByRole('link', { name: 'NOEY' }))
    expect(screenOf(app).pathname).toBe('/')
    expect(reissues()).toHaveLength(1)
    expect(user()?.email).toBe(BUYER)
  })

  it('저장된 회원이 없으면 보내지 않는다', async () => {
    signOut()
    await openApp('/')
    await advance(UNTIL_GIVEN_UP)

    expect(reissues()).toHaveLength(0)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('답이 오기 전에도 로그인이 필요한 화면이 열려 있다', async () => {
    handleWith(REISSUE, async () => NO_ANSWER)
    const app = await openApp('/orders')

    expect(reissues()).toHaveLength(1)
    expect(screenOf(app).pathname).toBe('/orders')
    expectOrders()
    expect(button('로그아웃')).toBeTruthy()
  })

  it.each<[string, Answer]>([
    ['응답 없음', NO_ANSWER],
    ['로그인 일시 불가', UNAVAILABLE],
    ['서버 오류', fail(500, 'INTERNAL_ERROR')],
    ['거부가 아닌 4xx', fail(400, 'INVALID_REQUEST')],
    ['모르는 code', fail(401, 'SOMETHING_NEW')],
    ['모양이 어긋난 성공 응답', { status: 200, body: { code: 'SUCCESS', message: '성공', data: {} } }],
  ])('%s만 받으면 3번 다시 보낸 뒤 로그인된 화면 그대로 확인하지 못했다고 한 번 알린다', async (_, answer) => {
    handleWith(REISSUE, async () => answer)
    const app = await openApp('/orders')
    await advance(8_999)
    expect(toast.error).not.toHaveBeenCalled()

    await advance(UNTIL_GIVEN_UP)
    expect(reissues()).toHaveLength(4)
    expect(vi.mocked(toast.error).mock.calls).toEqual([[CHECK_FAILED]])
    expect(screenOf(app).pathname).toBe('/orders')
    expectOrders()
    expect(user()?.email).toBe(BUYER)
  })

  it('실패하다 서버가 다시 처리하면 알리지 않고 로그인된 채로 이어진다', async () => {
    answerWith(REISSUE, UNAVAILABLE, UNAVAILABLE, loginAnswer(BUYER))
    const app = await openApp('/orders')
    await advance(UNTIL_GIVEN_UP)

    expect(reissues()).toHaveLength(3)
    expect(toast.error).not.toHaveBeenCalled()
    expect(screenOf(app).pathname).toBe('/orders')
    expectOrders()
  })

  it.each([
    ['/orders', '/login'],
    ['/products/1', '/products/1'],
  ])('재발급이 모두 거부되면 %s에서 로그인이 끝나 %s가 보인다', async (opened, shown) => {
    handleWith(REISSUE, async () => fail(401, 'REFRESH_TOKEN_REJECTED'))
    const app = await openApp(opened)
    await advance(2_000)

    expect(reissues()).toHaveLength(3)
    expect(screenOf(app).pathname).toBe(shown)
    expect(screen.queryByRole('button', { name: '로그아웃' })).toBeNull()
    expect(toast.error).not.toHaveBeenCalled()
  })
})

describe('다른 탭이 바꾼 로그인', () => {
  const recordOtherTabLogin = (email: string) =>
    localStorage.setItem(
      'login',
      JSON.stringify({ user: { memberId: memberIdOf(email), email, role: 'ROLE_USER' }, loginId: 'other-tab-login' }),
    )

  /** 뒤의 둘은 `storage` 이벤트를 받지 못한 화면이다. */
  const NOTICED: [string, () => void][] = [
    ['다른 탭의 변경을 알리는 이벤트를 받으면', () => window.dispatchEvent(new StorageEvent('storage', { key: 'login' }))],
    ['뒤로 와 화면이 되살아나면', () => window.dispatchEvent(new Event('pageshow'))],
    ['숨었던 화면이 다시 보이면', () => document.dispatchEvent(new Event('visibilitychange'))],
  ]

  const notice = async (dispatch: () => void) => {
    act(dispatch)
    await advance(0)
  }

  beforeEach(() => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    fillMockCart(BUYER, [{ productId: 1, quantity: 2 }])
  })

  it.each(NOTICED)('%s 로그아웃을 따라 로그인이 필요한 화면의 내용이 사라진다', async (_, dispatch) => {
    const app = await openApp('/cart')
    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()

    localStorage.removeItem('login')
    await notice(dispatch)

    expect(screenOf(app).pathname).toBe('/login')
    expect(screen.queryByText('오버핏 코튼 티셔츠')).toBeNull()
    expect(screen.queryByRole('button', { name: '로그아웃' })).toBeNull()
  })

  it.each(NOTICED)('%s 바뀐 회원의 화면이 보이고 앞 회원의 것은 사라진다', async (_, dispatch) => {
    const app = await openApp('/cart')
    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()

    recordOtherTabLogin(OTHER)
    await notice(dispatch)

    expect(screenOf(app).pathname).toBe('/cart')
    expect(screen.getByText('장바구니가 비어 있습니다')).toBeTruthy()
    expect(screen.queryByText('오버핏 코튼 티셔츠')).toBeNull()
    expect(user()?.email).toBe(OTHER)
  })
})
