import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRemoveCartItems } from '../../hooks/useCart'
import { useAuthStore } from '../../store/authStore'
import { adminProductOf, runAdminProductServer } from '../../test/adminProducts'
import { adminRefundOf, runAdminRefundServer } from '../../test/adminRefunds'
import { button, fill, openApp, screenOf, waitForAdminPages } from '../../test/app'
import {
  NO_ANSWER,
  answerWith,
  disconnect,
  handleWith,
  sentRequests,
  type Answer,
  type Handler,
} from '../../test/authServer'
import {
  GET_CART,
  cartAnswer,
  cartErrorAnswer,
  cartInServer,
  cartRequests,
  fillCart,
  runCartServer,
} from '../../test/cart'
import { LOGOUT_ANSWER, answerAsMember, loginAnswer, memberIdOf, signIn, signOut } from '../../test/member'
import { answerProductList, answerProducts, resetProducts } from '../../test/products'
import { renderWithProviders } from '../../test/render'
import Header from './Header'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

function FirstScreen() {
  const remove = useRemoveCartItems()
  return (
    <>
      <Header />
      <button onClick={() => void remove([1])}>첫 상품 지우기</button>
      <Link to="/second">다른 화면으로</Link>
    </>
  )
}

function SecondScreen() {
  return (
    <>
      <Header />
      <p>다른 화면</p>
    </>
  )
}

async function renderHeader() {
  const rendered = renderWithProviders(<FirstScreen />, {
    path: '/',
    routes: [
      { path: '/second', element: <SecondScreen /> },
      { path: '/login', element: <p>로그인 화면</p> },
    ],
  })
  await advance(0)
  return rendered
}

const click = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element)
    await vi.advanceTimersByTimeAsync(0)
  })

const cartLink = () => screen.getByRole('link', { name: /^장바구니/ })
const cartLabel = () => cartLink().getAttribute('aria-label')

beforeEach(() => {
  vi.useFakeTimers()
  resetProducts()
  runCartServer()
  fillCart(BUYER, [
    { productId: 1, quantity: 2 },
    { productId: 2, quantity: 1 },
    { productId: 3, quantity: 1 },
  ])
  signIn(BUYER)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('헤더의 장바구니', () => {
  it('로그인한 동안 받은 장바구니 상품 수를 보이고 장바구니 화면으로 간다', async () => {
    await renderHeader()

    expect(cartLabel()).toBe('장바구니, 상품 3개')
    expect(cartLink().textContent).toBe('3')
    expect(cartLink().getAttribute('href')).toBe('/cart')
  })

  it('장바구니가 비었으면 0을 보인다', async () => {
    fillCart(BUYER, [])
    await renderHeader()

    expect(cartLabel()).toBe('장바구니, 상품 0개')
    expect(cartLink().textContent).toBe('0')
  })

  it('로그인하지 않았으면 조회하지 않고, 누르면 돌아올 곳을 싣고 로그인 화면으로 간다', async () => {
    signOut()
    const { router } = await renderHeader()
    expect(cartLabel()).toBe('장바구니')
    expect(cartLink().textContent).toBe('')
    expect(cartRequests()).toHaveLength(0)

    await click(cartLink())
    expect(router.state.location.pathname).toBe('/login')
    expect(router.state.location.state).toEqual({
      returnTo: { pathname: '/cart', search: '', hash: '', state: null },
    })
  })

  it('보고 있는 동안 로그인하면 수가 보이고, 로그아웃하거나 회원이 바뀌면 앞 회원의 수가 보이지 않는다', async () => {
    signOut()
    await renderHeader()

    act(() => signIn(BUYER))
    await advance(0)
    expect(cartLabel()).toBe('장바구니, 상품 3개')

    act(() => signIn(OTHER_BUYER))
    expect(cartLabel()).toBe('장바구니')
    await advance(0)
    expect(cartLabel()).toBe('장바구니, 상품 0개')

    act(() => signOut())
    expect(cartLabel()).toBe('장바구니')
  })

  it.each<[string, Answer | Handler]>([
    ['응답 없음', disconnect],
    ['INTERNAL_ERROR', cartErrorAnswer('INTERNAL_ERROR')],
    ['다시 보내도 로그인 필요 응답', cartErrorAnswer('UNAUTHORIZED')],
    ['계약에 없는 code', cartErrorAnswer('CART_FULL')],
    ['모르는 살 수 있는지 값', cartAnswer({ items: [{ productId: 1, availability: 'RESERVED' }], itemCount: 1 })],
  ])('조회가 %s이면 받은 수가 없을 때는 아이콘만, 있을 때는 앞서 받은 수를 보이고 화면은 그대로다', async (_, answer) => {
    const failCart = () => handleWith(GET_CART, typeof answer === 'function' ? answer : async () => answer)
    answerAsMember()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    failCart()
    const first = await renderHeader()
    await advance(9_000)
    expect(cartLabel()).toBe('장바구니')
    expect(screen.getByRole('button', { name: '첫 상품 지우기' })).toBeTruthy()
    first.unmount()

    handleWith(GET_CART, cartInServer)
    await renderHeader()
    expect(cartLabel()).toBe('장바구니, 상품 3개')
    failCart()
    await click(screen.getByRole('link', { name: '다른 화면으로' }))
    await advance(9_000)
    expect(cartLabel()).toBe('장바구니, 상품 3개')
    expect(screen.getByText('다른 화면')).toBeTruthy()
  })

  it('장바구니를 바꾼 응답 뒤 실패한 조회를 다시 부르는 동안 다른 화면으로 옮겨도 응답의 수가 남는다', async () => {
    await renderHeader()
    handleWith(GET_CART, disconnect)

    await click(screen.getByRole('button', { name: '첫 상품 지우기' }))
    expect(cartLabel()).toBe('장바구니, 상품 2개')

    await advance(4_000)
    await click(screen.getByRole('link', { name: '다른 화면으로' }))
    expect(screen.getByText('다른 화면')).toBeTruthy()
    expect(cartLabel()).toBe('장바구니, 상품 2개')

    await advance(60_000)
    expect(cartLabel()).toBe('장바구니, 상품 2개')
  })
})

describe('헤더의 관리자 메뉴', () => {
  const ADMIN_MENU = [
    ['상품 관리', '/admin/products'],
    ['환불 관리', '/admin/refunds'],
  ]
  const adminLinks = () => screen.queryAllByRole('link', { name: /^(상품|환불) 관리$/ })
  const accountMenu = () => within(button('계정').parentElement!)
  const linkNames = (elements: HTMLElement[]) => elements.map(({ textContent }) => textContent)

  beforeEach(() => {
    answerAsMember()
    answerProductList()
    runAdminProductServer(adminProductOf(1))
    runAdminRefundServer(adminRefundOf(1))
  })

  it.each(ADMIN_MENU)('운영자에게는 상품 관리, 환불 관리, 주문내역 순서로 보이고, %s를 누르면 그 목록이 열린다', async (name, pathname) => {
    signIn(BUYER, 'ROLE_ADMIN')
    const app = await openApp('/')
    const adminLink = screen.getByRole('link', { name })
    expect(linkNames(within(adminLink.parentElement!).getAllByRole('link'))).toEqual(['상품 관리', '환불 관리', '주문내역'])

    await click(adminLink)
    await waitForAdminPages()
    expect(screenOf(app)).toMatchObject({ pathname, search: '' })
    expect(screen.getByRole('heading', { name })).toBeTruthy()
  })

  it.each(ADMIN_MENU)('운영자의 모바일 메뉴도 같은 순서이고, %s를 누르면 메뉴가 닫히며 그 목록이 열린다', async (name, pathname) => {
    signIn(BUYER, 'ROLE_ADMIN')
    const app = await openApp('/')
    await click(button('계정'))
    expect(linkNames(accountMenu().getAllByRole('link'))).toEqual(['상품 관리', '환불 관리', '주문내역'])

    await click(accountMenu().getByRole('link', { name }))
    await waitForAdminPages()
    expect(screenOf(app).pathname).toBe(pathname)
    expect(screen.getByRole('heading', { name })).toBeTruthy()
    expect(accountMenu().queryAllByRole('link')).toHaveLength(0)
  })

  it('운영자가 아닌 회원과 로그인하지 않은 사람에게는 없다', async () => {
    await openApp('/')
    await click(button('계정'))
    expect(accountMenu().getByRole('link', { name: '주문내역' })).toBeTruthy()
    expect(adminLinks()).toHaveLength(0)

    act(() => signOut())
    expect(screen.getByRole('link', { name: '로그인' })).toBeTruthy()
    expect(adminLinks()).toHaveLength(0)
  })
})

describe('헤더의 로그아웃', () => {
  const LOGOUT = '/auth/logout'
  const LOGOUT_FAILED = '로그아웃하지 못했습니다. 잠시 뒤 다시 해 주세요.'
  const fail = (status: number, code: string): Answer => ({ status, body: { code, message: '요청 실패', data: null } })
  const UNAVAILABLE = fail(503, 'LOGIN_UNAVAILABLE')

  const logouts = () => sentRequests().filter(({ url }) => url.endsWith(LOGOUT))
  const user = () => useAuthStore.getState().user
  const isBlocked = () => button('로그아웃').disabled

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(toast.error).mockClear()
    localStorage.clear()
    signIn(BUYER)
    answerAsMember()
    answerProductList()
  })

  it('로그인이 필요한 화면에서 로그아웃하면 저장한 기록이 없어지고 로그인 화면으로 가며, 다시 로그인할 수 있다', async () => {
    const app = await openApp('/cart')
    await click(button('로그아웃'))

    expect(screenOf(app).pathname).toBe('/login')
    expect(localStorage).toHaveLength(0)
    expect(useAuthStore.getState()).toMatchObject({ user: null, loginId: null, accessToken: null })
    expect(toast.error).not.toHaveBeenCalled()

    answerWith('/auth/login', loginAnswer(BUYER))
    fill({ 이메일: BUYER, 비밀번호: 'password' })
    await click(button('로그인'))
    expect(screenOf(app).pathname).toBe('/cart')
    expect(isBlocked()).toBe(false)
  })

  it('상품 화면에서 로그아웃하면 그 화면에 그대로 있다', async () => {
    answerProducts(1)
    const app = await openApp('/products/1')
    await click(button('로그아웃'))

    expect(screenOf(app).pathname).toBe('/products/1')
    expect(button('주문하기')).toBeTruthy()
    expect(screen.getByRole('link', { name: '로그인' })).toBeTruthy()
  })

  it.each<[string, Answer]>([
    ['응답 없음', NO_ANSWER],
    ['로그인 일시 불가', UNAVAILABLE],
    ['서버 오류', fail(500, 'INTERNAL_ERROR')],
    ['모양이 어긋난 성공 응답', { status: 200, body: {} }],
  ])('%s만 받으면 로그인된 채 버튼을 막고 3번 다시 보낸 뒤, 로그아웃하지 못했다고 알리고 버튼을 연다', async (_, answer) => {
    handleWith(LOGOUT, async () => answer)
    const app = await openApp('/cart')
    await click(button('로그아웃'))
    await advance(8_999)
    expect(screenOf(app).pathname).toBe('/cart')
    expect(isBlocked()).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()

    await advance(60_000)
    expect(logouts()).toHaveLength(4)
    expect(vi.mocked(toast.error).mock.calls).toEqual([[LOGOUT_FAILED]])
    expect(screenOf(app).pathname).toBe('/cart')
    expect(isBlocked()).toBe(false)
    expect(user()?.email).toBe(BUYER)
  })

  it('실패한 뒤 3초가 지나 다시 보낸 것이 성공하면 그때 로그아웃된다', async () => {
    answerWith(LOGOUT, UNAVAILABLE, LOGOUT_ANSWER)
    const app = await openApp('/cart')
    await click(button('로그아웃'))
    await advance(2_999)
    expect(logouts()).toHaveLength(1)
    expect(screenOf(app).pathname).toBe('/cart')

    await advance(1)
    expect(logouts()).toHaveLength(2)
    expect(screenOf(app).pathname).toBe('/login')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('탭이 가려져 있어도 다시 보내기가 끝까지 간다', async () => {
    handleWith(LOGOUT, async () => UNAVAILABLE)
    await openApp('/')
    focusManager.setFocused(false)
    try {
      await click(button('로그아웃'))
      await advance(9_000)
      expect(logouts()).toHaveLength(4)
      expect(toast.error).toHaveBeenCalledTimes(1)
      expect(isBlocked()).toBe(false)
    } finally {
      focusManager.setFocused(undefined)
    }
  })

  /** 다른 탭이 기록만 바꾸고 `storage` 이벤트는 아직 오지 않은 때다. */
  const OTHER_TAB_CHANGES: [string, string | null][] = [
    ['로그아웃했으면', null],
    ['다른 회원으로 로그인했으면', OTHER_BUYER],
    ['같은 회원이 다시 로그인했으면', BUYER],
  ]

  const changeRecord = (email: string | null) => {
    if (email === null) {
      localStorage.removeItem('login')
      return
    }
    const member = { memberId: memberIdOf(email), email, role: 'ROLE_USER' }
    localStorage.setItem('login', JSON.stringify({ user: member, loginId: 'other-tab-login' }))
  }

  const expectStopped = (email: string | null) => {
    expect(toast.error).not.toHaveBeenCalled()
    expect(user()?.email).toBe(email ?? undefined)
    expect(useAuthStore.getState().loginId).toBe(email && 'other-tab-login')
    expect(localStorage.getItem('login') === null).toBe(email === null)
  }

  it.each(OTHER_TAB_CHANGES)('다시 보내기 전에 다른 탭에서 %s 더 보내지도 알리지도 않고 바뀐 로그인을 따른다', async (_, email) => {
    handleWith(LOGOUT, async () => UNAVAILABLE)
    await openApp('/')
    await click(button('로그아웃'))
    changeRecord(email)
    await advance(60_000)

    expect(logouts()).toHaveLength(1)
    expectStopped(email)
  })

  it.each(OTHER_TAB_CHANGES)('마지막으로 보낸 것이 실패하기 전에 다른 탭에서 %s 알리지 않고 바뀐 로그인을 따른다', async (_, email) => {
    handleWith(LOGOUT, async () => {
      if (logouts().length === 4) changeRecord(email)
      return UNAVAILABLE
    })
    await openApp('/')
    await click(button('로그아웃'))
    await advance(60_000)

    expect(logouts()).toHaveLength(4)
    expectStopped(email)
  })

  it('버튼이 막히기 전에 연달아 눌러도 요청은 하나이고, 다른 화면으로 옮겨도 막혀 있으며 실패는 한 번 알린다', async () => {
    handleWith(LOGOUT, async () => UNAVAILABLE)
    const app = await openApp('/')
    const logout = button('로그아웃')
    await act(async () => {
      logout.click()
      logout.click()
    })
    await advance(0)
    expect(logouts()).toHaveLength(1)

    await click(screen.getByRole('link', { name: '주문내역' }))
    expect(screenOf(app).pathname).toBe('/orders')
    expect(isBlocked()).toBe(true)
    await click(button('로그아웃'))

    await advance(9_000)
    expect(logouts()).toHaveLength(4)
    expect(vi.mocked(toast.error).mock.calls).toEqual([[LOGOUT_FAILED]])
    expect(isBlocked()).toBe(false)
  })

  it('모바일 메뉴는 처리하는 동안 버튼이 막힌 채 열려 있고, 로그아웃되면 닫힌다', async () => {
    answerWith(LOGOUT, UNAVAILABLE, LOGOUT_ANSWER)
    await openApp('/')
    const account = button('계정')
    const menuLogout = () => within(account.parentElement!).queryByRole<HTMLButtonElement>('button', { name: '로그아웃' })
    await click(account)
    await click(menuLogout()!)
    expect(menuLogout()?.disabled).toBe(true)

    await advance(3_000)
    expect(user()).toBeNull()
    expect(menuLogout()).toBeNull()

    act(() => signIn(BUYER))
    await advance(0)
    expect(menuLogout()).toBeNull()
  })
})
