import { act, fireEvent, screen } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CartError, type Cart } from '../../api/cart'
import { useRemoveCartItems } from '../../hooks/useCart'
import { fillMockCart, getMockCart, resetMockCarts } from '../../mocks/cart'
import { resetMockProducts } from '../../mocks/products'
import { useAuthStore } from '../../store/authStore'
import { renderWithProviders } from '../../test/render'
import Header from './Header'

vi.mock('../../mocks/cart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/cart')>()
  return { ...actual, getMockCart: vi.fn(actual.getMockCart) }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getCart = vi.mocked(getMockCart)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const LOST = () => new Error('응답을 받지 못했습니다')

const signIn = (email: string | null) =>
  useAuthStore.setState({ user: email === null ? null : { email, role: 'USER' } })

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
  getCart.mockReset()
  resetMockProducts()
  resetMockCarts()
  fillMockCart(BUYER, [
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
    resetMockCarts()
    await renderHeader()

    expect(cartLabel()).toBe('장바구니, 상품 0개')
    expect(cartLink().textContent).toBe('0')
  })

  it('로그인하지 않았으면 조회하지 않고, 누르면 돌아올 곳을 싣고 로그인 화면으로 간다', async () => {
    signIn(null)
    const { router } = await renderHeader()
    expect(cartLabel()).toBe('장바구니')
    expect(cartLink().textContent).toBe('')
    expect(getCart).not.toHaveBeenCalled()

    await click(cartLink())
    expect(router.state.location.pathname).toBe('/login')
    expect(router.state.location.state).toEqual({ from: '/cart' })
  })

  it('보고 있는 동안 로그인하면 수가 보이고, 로그아웃하거나 회원이 바뀌면 앞 회원의 수가 보이지 않는다', async () => {
    signIn(null)
    await renderHeader()

    act(() => signIn(BUYER))
    await advance(0)
    expect(cartLabel()).toBe('장바구니, 상품 3개')

    act(() => signIn(OTHER_BUYER))
    expect(cartLabel()).toBe('장바구니')
    await advance(0)
    expect(cartLabel()).toBe('장바구니, 상품 0개')

    act(() => signIn(null))
    expect(cartLabel()).toBe('장바구니')
  })

  it.each([
    ['응답 없음', () => Promise.reject(LOST())],
    ['로그인 필요 응답', () => Promise.reject(new CartError('UNAUTHORIZED'))],
    ['계약에 없는 code', () => Promise.reject(new CartError('CART_FULL'))],
    [
      '모르는 살 수 있는지 값',
      () => Promise.resolve({ items: [{ productId: 1, availability: 'RESERVED' }], itemCount: 1 } as unknown as Cart),
    ],
  ])('조회가 %s이면 받은 수가 없을 때는 아이콘만, 있을 때는 앞서 받은 수를 보이고 화면은 그대로다', async (_, respond) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getCart.mockImplementation(respond)
    const first = await renderHeader()
    await advance(9_000)
    expect(cartLabel()).toBe('장바구니')
    expect(screen.getByRole('button', { name: '첫 상품 지우기' })).toBeTruthy()
    first.unmount()

    getCart.mockReset()
    await renderHeader()
    expect(cartLabel()).toBe('장바구니, 상품 3개')
    getCart.mockImplementation(respond)
    await click(screen.getByRole('link', { name: '다른 화면으로' }))
    await advance(9_000)
    expect(cartLabel()).toBe('장바구니, 상품 3개')
    expect(screen.getByText('다른 화면')).toBeTruthy()
  })

  it('장바구니를 바꾼 응답 뒤 실패한 조회를 다시 부르는 동안 다른 화면으로 옮겨도 응답의 수가 남는다', async () => {
    await renderHeader()
    getCart.mockRejectedValue(LOST())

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
