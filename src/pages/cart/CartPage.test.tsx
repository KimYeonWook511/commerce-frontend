import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager } from '@tanstack/react-query'
import { useLocation, type RouteObject } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CartError, type Cart, type CartItemChange, type CartItemCount } from '../../api/cart'
import Header from '../../components/layout/Header'
import {
  changeMockCartItemQuantity,
  fillMockCart,
  getMockCart,
  removeMockCartItems,
  resetMockCarts,
  type MockCartLine,
} from '../../mocks/cart'
import { addMockProduct, changeMockProduct, findMockProduct, resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { useAuthStore } from '../../store/authStore'
import { renderWithProviders } from '../../test/render'
import ErrorPage from '../ErrorPage'
import CartPage from './CartPage'

const actualMocks = vi.hoisted(() => ({
  getCart: null as null | typeof import('../../mocks/cart')['getMockCart'],
}))

vi.mock('../../mocks/cart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/cart')>()
  actualMocks.getCart = actual.getMockCart
  return {
    ...actual,
    getMockCart: vi.fn(actual.getMockCart),
    changeMockCartItemQuantity: vi.fn(actual.changeMockCartItemQuantity),
    removeMockCartItems: vi.fn(actual.removeMockCartItems),
  }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getCart = vi.mocked(getMockCart)
const changeQuantity = vi.mocked(changeMockCartItemQuantity)
const removeItems = vi.mocked(removeMockCartItems)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const LOST = () => new Error('응답을 받지 못했습니다')

const SHIRT = '오버핏 코튼 티셔츠'
const KNIT = '울 블렌드 크루넥 니트'
const DENIM = '와이드 데님 팬츠'
const LINEN = '린넨 와이드 팬츠'

const FAILED = '장바구니를 불러오지 못했습니다.'
const EMPTY = '장바구니가 비어 있습니다'
const CHANGE_UNKNOWN = '바뀌었는지 확인하지 못했습니다. 지금 장바구니를 확인해 주세요.'
const REMOVE_UNKNOWN = '지워졌는지 확인하지 못했습니다. 지금 장바구니를 확인해 주세요.'

const signIn = (email: string) => useAuthStore.setState({ user: { email, role: 'USER' } })

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

/** 테스트가 답할 때를 정하는 응답이다. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** 다음 조회의 답을 붙잡는다. 놓으면 그때의 장바구니로 답한다. */
const holdNextCart = () => {
  const held = deferred<void>()
  getCart.mockImplementationOnce(async (email) => {
    await held.promise
    return actualMocks.getCart!(email)
  })
  return held
}

/** 주문서가 받은 방문 기록의 state를 그대로 보인다. */
function OrderSheet() {
  return <output>{JSON.stringify(useLocation().state)}</output>
}

const ROUTES: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      { element: <PrivateRoute />, children: [{ path: '/cart', element: <CartPage /> }] },
      { path: '/order-sheet', element: <OrderSheet /> },
      { path: '/', element: <Header /> },
      { path: '/products/:productId', element: <p>상품 상세 화면</p> },
      { path: '/login', element: <p>로그인 화면</p> },
    ],
  },
]

async function renderCart(route = '/cart') {
  const rendered = renderWithProviders(<p>쓰지 않는 화면</p>, { route, path: '/unused', routes: ROUTES })
  await advance(0)
  return rendered
}

type Rendered = Awaited<ReturnType<typeof renderCart>>

const goTo = async ({ router }: Rendered, path: string) => {
  await act(async () => {
    await router.navigate(path)
  })
  await advance(0)
}

const returnToTab = async () => {
  act(() => {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
  })
  await advance(0)
}

const click = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element)
    await vi.advanceTimersByTimeAsync(0)
  })

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const checkbox = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name })
const selectOf = (product: string) => checkbox(`${product} 선택`)
const selectAll = () => checkbox('전체 선택')
const rowOf = (product: string) => screen.getByText(product).closest('li') as HTMLElement
const increase = (product: string) => button(`${product} 수량 늘리기`)
const decrease = (product: string) => button(`${product} 수량 줄이기`)
const remove = (product: string) => button(`${product} 삭제`)
const quantityOf = (product: string) => increase(product).previousElementSibling?.textContent
const total = () => screen.getByText('합계').nextElementSibling?.textContent
const selectedCount = () => screen.getByText('고른 상품').nextElementSibling?.textContent
const headerLabel = () => screen.getByRole('link', { name: /^장바구니/ }).getAttribute('aria-label')
const confirmation = () => screen.queryByRole('group', { name: '삭제 확인' })
const isLoading = () => screen.queryByRole('status', { name: '불러오는 중' }) !== null
const alertText = () => screen.queryByRole('alert')?.textContent ?? null

const controls = () => [
  ...screen.getAllByRole<HTMLInputElement>('checkbox'),
  ...within(screen.getByRole('main')).getAllByRole<HTMLButtonElement>('button'),
]

const expectBlocked = () => expect(controls().filter(({ disabled }) => !disabled)).toEqual([])
const expectOpen = () => {
  expect(button('주문하기').disabled).toBe(false)
  expect(increase(SHIRT).disabled).toBe(false)
  expect(remove(SHIRT).disabled).toBe(false)
  expect(selectOf(SHIRT).disabled).toBe(false)
}

const sheetState = () => JSON.parse(screen.getByRole('status').textContent ?? 'null')

const fill = (...lines: MockCartLine[]) => fillMockCart(BUYER, lines)

beforeEach(() => {
  vi.useFakeTimers()
  getCart.mockReset()
  changeQuantity.mockReset()
  removeItems.mockReset()
  resetMockProducts()
  resetMockCarts()
  signIn(BUYER)
  fill({ productId: 1, quantity: 2 }, { productId: 2, quantity: 1 })
})

afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('상품 보이기', () => {
  it('상품마다 이름, 지금 가격, 수량, 줄 금액을 받은 순서로 보이고 이름은 상품 상세로 간다', async () => {
    await renderCart()

    expect(screen.getAllByRole('listitem').map((row) => within(row).getByRole('link').textContent)).toEqual([KNIT, SHIRT])
    const row = within(rowOf(SHIRT))
    expect(row.getByText('29,000원')).toBeTruthy()
    expect(row.getByText('58,000원')).toBeTruthy()
    expect(quantityOf(SHIRT)).toBe('2')
    expect(row.getByRole('link', { name: SHIRT }).getAttribute('href')).toBe('/products/1')
    expect(rowOf(SHIRT).querySelector('img')?.getAttribute('src')).toBe(findMockProduct(1)?.imageUrl)
  })

  it('살 수 없는 상품은 이유가 보이고 고를 수 없으며, 판매 종료면 가격·사진·줄 금액과 링크가 없다', async () => {
    fill(
      { productId: 1, quantity: 5 },
      { productId: 2, quantity: 1 },
      { productId: 3, quantity: 1 },
      { productId: 4, quantity: 1 },
    )
    changeMockProduct(1, { stockQuantity: 3 })
    changeMockProduct(2, { status: 'SOLD_OUT' })
    changeMockProduct(3, { status: 'STOPPED' })
    await renderCart()

    expect(within(rowOf(SHIRT)).getByText('재고 부족 · 남은 수량 3개')).toBeTruthy()
    expect(within(rowOf(KNIT)).getByText('품절')).toBeTruthy()
    const discontinued = within(rowOf(DENIM))
    expect(discontinued.getByText('판매 종료')).toBeTruthy()
    expect(discontinued.queryByText(/원$/)).toBeNull()
    expect(discontinued.queryByRole('link')).toBeNull()
    expect(rowOf(DENIM).querySelector('img')).toBeNull()

    for (const product of [SHIRT, KNIT, DENIM]) {
      expect(selectOf(product).disabled).toBe(true)
      expect(selectOf(product).checked).toBe(false)
      expect(increase(product).disabled).toBe(false)
      expect(remove(product).disabled).toBe(false)
    }
    expect(selectOf(LINEN).checked).toBe(true)
    expect(selectedCount()).toBe('1개')
    expect(total()).toBe('69,000원')
  })

  it('사진 주소가 없으면 사진 없이 보인다', async () => {
    addMockProduct({ ...findMockProduct(1)!, productId: 90, name: '사진 없는 상품' })
    fill({ productId: 90, quantity: 1 })
    const cart = await actualMocks.getCart!(BUYER)
    getCart.mockResolvedValue({ ...cart, items: cart.items.map((item) => ({ ...item, imageUrl: null })) } as Cart)
    await renderCart()

    expect(rowOf('사진 없는 상품').querySelector('img')).toBeNull()
    expect(selectOf('사진 없는 상품').checked).toBe(true)
  })

  it('수량이 1이면 줄이기가, 99면 늘리기가 눌리지 않는다', async () => {
    changeMockProduct(1, { stockQuantity: 200 })
    fill({ productId: 1, quantity: 99 }, { productId: 2, quantity: 1 })
    await renderCart()

    expect(increase(SHIRT).disabled).toBe(true)
    expect(decrease(SHIRT).disabled).toBe(false)
    expect(decrease(KNIT).disabled).toBe(true)
    expect(increase(KNIT).disabled).toBe(false)
  })

  it('비었으면 비었다는 안내와 상품 목록 링크를 보인다', async () => {
    resetMockCarts()
    await renderCart()

    expect(screen.getByText(EMPTY)).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()
  })
})

describe('고르기', () => {
  it('처음에는 살 수 있는 상품이 모두 골라져 있고, 풀면 합계에서 빠지며, 모두 풀면 주문하기와 고른 상품 삭제가 눌리지 않는다', async () => {
    await renderCart()
    expect(selectAll().checked).toBe(true)
    expect(total()).toBe('147,000원')

    await click(selectOf(KNIT))
    expect(selectOf(KNIT).checked).toBe(false)
    expect(selectAll().checked).toBe(false)
    expect(total()).toBe('58,000원')

    await click(selectOf(SHIRT))
    expect(total()).toBe('0원')
    expect(button('주문하기').disabled).toBe(true)
    expect(button('고른 상품 삭제').disabled).toBe(true)
    expect(button('비우기').disabled).toBe(false)
  })

  it('전체 선택은 살 수 있는 상품만 고르고, 켜져 있을 때 누르면 모두 푼다', async () => {
    fill({ productId: 1, quantity: 2 }, { productId: 2, quantity: 1 }, { productId: 3, quantity: 1 })
    changeMockProduct(3, { status: 'SOLD_OUT' })
    await renderCart()
    expect(selectAll().checked).toBe(true)

    await click(selectAll())
    expect(selectedCount()).toBe('0개')

    await click(selectOf(SHIRT))
    await click(selectAll())
    expect(selectAll().checked).toBe(true)
    expect(selectedCount()).toBe('2개')
    expect(selectOf(DENIM).checked).toBe(false)
  })

  it('살 수 있는 상품이 없으면 전체 선택이 꺼진 채 눌리지 않는다', async () => {
    changeMockProduct(1, { status: 'SOLD_OUT' })
    changeMockProduct(2, { status: 'SOLD_OUT' })
    await renderCart()

    expect(selectAll().checked).toBe(false)
    expect(selectAll().disabled).toBe(true)
    expect(button('주문하기').disabled).toBe(true)
  })

  it('다시 조회해 살 수 없게 된 상품은 빠지고, 다시 살 수 있게 되면 푼 상품만 빼고 골라진다', async () => {
    await renderCart()
    await click(selectOf(KNIT))

    changeMockProduct(1, { stockQuantity: 1 })
    changeMockProduct(2, { stockQuantity: 0 })
    await returnToTab()
    expect(selectOf(SHIRT).checked).toBe(false)
    expect(total()).toBe('0원')
    expect(button('주문하기').disabled).toBe(true)

    changeMockProduct(1, { stockQuantity: 50 })
    changeMockProduct(2, { stockQuantity: 30 })
    await returnToTab()
    expect(selectOf(SHIRT).checked).toBe(true)
    expect(selectOf(KNIT).checked).toBe(false)
    expect(total()).toBe('58,000원')
  })

  it('화면을 다시 열면 푼 상품도 골라져 있다', async () => {
    const rendered = await renderCart()
    await click(selectOf(KNIT))

    await goTo(rendered, '/')
    await goTo(rendered, '/cart')

    expect(selectOf(KNIT).checked).toBe(true)
  })

  it('주문하기는 고른 상품과 수량, 장바구니라는 주문 경로만 주문서에 싣는다', async () => {
    await renderCart()
    await click(selectOf(KNIT))
    await click(button('주문하기'))

    expect(sheetState()).toEqual({ items: [{ productId: 1, quantity: 2 }], orderSource: 'CART' })
  })
})

describe('조회', () => {
  it('화면을 연 뒤의 조회가 끝나기 전에는 앞 화면이 받은 장바구니를 보이지 않는다', async () => {
    const rendered = await renderCart('/')
    expect(headerLabel()).toBe('장바구니, 상품 2개')
    const held = holdNextCart()

    await goTo(rendered, '/cart')
    expect(isLoading()).toBe(true)
    expect(screen.queryByText(SHIRT)).toBeNull()

    held.resolve()
    await advance(0)
    expect(isLoading()).toBe(false)
    expect(screen.getByText(SHIRT)).toBeTruthy()
  })

  it('열린 동안 밖에서 바뀐 장바구니가 탭으로 돌아오면 보인다', async () => {
    await renderCart()
    fill({ productId: 1, quantity: 4 })

    await returnToTab()

    expect(quantityOf(SHIRT)).toBe('4')
    expect(screen.queryByText(KNIT)).toBeNull()
    expect(headerLabel()).toBe('장바구니, 상품 1개')
  })

  it('실패하면 3초 간격으로 3번 다시 부른 뒤 다시 불러오기와 상품 목록 링크를 보이고, 다시 불러오면 장바구니가 보인다', async () => {
    getCart.mockRejectedValue(LOST())
    await renderCart()
    await advance(8_999)
    expect(isLoading()).toBe(true)

    await advance(1)
    expect(getCart).toHaveBeenCalledTimes(4)
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()

    getCart.mockReset()
    const held = holdNextCart()
    await click(button('다시 불러오기'))
    expect(isLoading()).toBe(true)
    held.resolve()
    await advance(0)
    expect(screen.getByText(SHIRT)).toBeTruthy()
  })

  it('보이던 장바구니의 다시 조회가 실패하면 앞서 받은 장바구니를 치우고, 다시 불러오면 푼 상품이 풀린 채다', async () => {
    await renderCart()
    await click(selectOf(KNIT))
    getCart.mockRejectedValue(LOST())

    await returnToTab()
    await advance(9_000)
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(screen.queryByText(SHIRT)).toBeNull()
    expect(headerLabel()).toBe('장바구니, 상품 2개')

    getCart.mockReset()
    await click(button('다시 불러오기'))
    expect(selectOf(SHIRT).checked).toBe(true)
    expect(selectOf(KNIT).checked).toBe(false)
  })

  it.each([
    ['계약에 없는 code', () => Promise.reject(new CartError('CART_FULL'))],
    ['로그인 필요 응답', () => Promise.reject(new CartError('UNAUTHORIZED'))],
    ['모양이 어긋난 응답', () => Promise.resolve({ items: [] } as unknown as Cart)],
    [
      '모르는 살 수 있는지 값',
      async () => {
        const cart = await actualMocks.getCart!(BUYER)
        return { ...cart, items: cart.items.map((item) => ({ ...item, availability: 'RESERVED' })) } as unknown as Cart
      },
    ],
  ])('조회가 %s이면 오류 화면과 홈 링크를 보이고 console에 남긴다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getCart.mockImplementation(respond)
    await renderCart()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(getCart).toHaveBeenCalledTimes(1)
    expect(consoleError).toHaveBeenCalled()
  })

  it('앞 화면에서 계약에 없는 값을 받았어도 화면을 연 뒤의 조회가 정상이면 장바구니를 보인다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const rendered = await renderCart('/')
    getCart.mockRejectedValueOnce(new CartError('CART_FULL'))
    await returnToTab()
    expect(headerLabel()).toBe('장바구니, 상품 2개')

    await goTo(rendered, '/cart')

    expect(screen.getByText(SHIRT)).toBeTruthy()
  })
})

describe('수량 변경', () => {
  it('바꾸면 그 상품의 수량과 줄 금액, 합계가 바뀐다', async () => {
    await renderCart()

    await click(increase(SHIRT))
    expect(changeQuantity).toHaveBeenLastCalledWith(BUYER, 1, { quantity: 3 })
    expect(quantityOf(SHIRT)).toBe('3')
    expect(within(rowOf(SHIRT)).getByText('87,000원')).toBeTruthy()
    expect(total()).toBe('176,000원')

    await click(decrease(SHIRT))
    expect(changeQuantity).toHaveBeenLastCalledWith(BUYER, 1, { quantity: 2 })
    expect(quantityOf(SHIRT)).toBe('2')
    expect(alertText()).toBeNull()
  })

  it('응답과 이어서 하는 조회가 끝날 때까지 막히고, 그동안 다른 화면에 갔다 돌아와도 막혀 있으며, 끝나면 바뀐 수량으로 주문한다', async () => {
    const rendered = await renderCart()
    const response = deferred<void>()
    const actualChange = changeQuantity.getMockImplementation()!
    changeQuantity.mockImplementationOnce(async (...args) => {
      await response.promise
      return actualChange(...args)
    })

    await click(increase(SHIRT))
    expectBlocked()
    await goTo(rendered, '/')
    await goTo(rendered, '/cart')
    expect(quantityOf(SHIRT)).toBe('2')
    expectBlocked()

    getCart.mockRejectedValueOnce(LOST())
    response.resolve()
    await advance(0)
    expect(quantityOf(SHIRT)).toBe('2')
    expectBlocked()

    getCart.mockRejectedValueOnce(LOST())
    await advance(3_000)
    await goTo(rendered, '/')
    await goTo(rendered, '/cart')
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()

    await advance(3_000)
    expect(quantityOf(SHIRT)).toBe('3')
    expectOpen()
    await click(button('주문하기'))
    expect(sheetState().items).toEqual([
      { productId: 2, quantity: 1 },
      { productId: 1, quantity: 3 },
    ])
    expect(changeQuantity).toHaveBeenCalledTimes(1)
  })

  it('이어서 하는 조회가 끝나기 전에 헤더의 수는 응답의 수이고, 막힌 채 앞서 받은 목록이 보인다', async () => {
    await renderCart()
    const held = holdNextCart()

    await click(remove(KNIT))
    expect(headerLabel()).toBe('장바구니, 상품 1개')
    expect(screen.getByText(KNIT)).toBeTruthy()
    expectBlocked()

    held.resolve()
    await advance(0)
    expect(screen.queryByText(KNIT)).toBeNull()
    expectOpen()
  })

  it('연달아 눌러도 한 번만 나간다', async () => {
    await renderCart()

    await act(async () => {
      const target = increase(SHIRT)
      fireEvent.click(target)
      fireEvent.click(target)
      fireEvent.click(remove(SHIRT))
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(changeQuantity).toHaveBeenCalledTimes(1)
    expect(removeItems).not.toHaveBeenCalled()
    expect(quantityOf(SHIRT)).toBe('3')
  })

  it.each([
    ['INVALID_REQUEST', '요청이 잘못됐습니다.'],
    ['CART_QUANTITY_OUT_OF_RANGE', '한 상품은 1개에서 99개까지 담을 수 있습니다.'],
  ])('%s를 받으면 이유와 다시 조회한 장바구니를 보이고, 다음에 누르면 안내를 지운다', async (code, message) => {
    await renderCart()
    changeQuantity.mockRejectedValueOnce(new CartError(code))

    await click(increase(SHIRT))
    expect(alertText()).toBe(message)
    expect(quantityOf(SHIRT)).toBe('2')
    expect(getCart).toHaveBeenCalledTimes(2)

    await click(increase(SHIRT))
    expect(alertText()).toBeNull()
    expect(quantityOf(SHIRT)).toBe('3')
  })

  it('밖에서 지워진 상품이면 장바구니에 없는 상품이라는 안내와 그 상품이 없는 장바구니를 보인다', async () => {
    await renderCart()
    fill({ productId: 2, quantity: 1 })

    await click(increase(SHIRT))

    expect(alertText()).toBe('장바구니에 없는 상품입니다.')
    expect(screen.queryByText(SHIRT)).toBeNull()
    expect(screen.getByText(KNIT)).toBeTruthy()
  })

  it('안내가 있을 때 장바구니가 비었으면 비었다는 안내와 함께 보인다', async () => {
    await renderCart()
    resetMockCarts()

    await click(increase(SHIRT))

    expect(alertText()).toBe('장바구니에 없는 상품입니다.')
    expect(screen.getByText(EMPTY)).toBeTruthy()
  })
})

describe('삭제', () => {
  it('상품 하나는 묻지 않고 지운다', async () => {
    await renderCart()

    await click(remove(SHIRT))

    expect(removeItems).toHaveBeenCalledExactlyOnceWith(BUYER, [1])
    expect(screen.queryByText(SHIRT)).toBeNull()
    expect(headerLabel()).toBe('장바구니, 상품 1개')
  })

  it('고른 상품 삭제는 묻고, 돌아가기를 누르면 보내지 않으며, 지우기를 누르면 고른 상품만 한 번에 지운다', async () => {
    fill({ productId: 1, quantity: 2 }, { productId: 2, quantity: 1 }, { productId: 3, quantity: 1 })
    await renderCart()
    await click(selectOf(KNIT))

    await click(button('고른 상품 삭제'))
    expect(within(confirmation()!).getByText('상품 2개를 장바구니에서 지울까요?')).toBeTruthy()
    await click(button('돌아가기'))
    expect(confirmation()).toBeNull()
    expect(removeItems).not.toHaveBeenCalled()

    await click(button('고른 상품 삭제'))
    await click(button('지우기'))
    expect(removeItems).toHaveBeenCalledExactlyOnceWith(BUYER, [3, 1])
    expect(confirmation()).toBeNull()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText(KNIT)).toBeTruthy()
  })

  it('비우기는 물은 뒤 살 수 없는 상품까지 모두 지운다', async () => {
    changeMockProduct(1, { status: 'STOPPED' })
    await renderCart()

    await click(button('비우기'))
    expect(screen.getByText('상품 2개를 장바구니에서 지울까요?')).toBeTruthy()
    await click(button('지우기'))

    expect(removeItems).toHaveBeenCalledExactlyOnceWith(BUYER, [2, 1])
    expect(screen.getByText(EMPTY)).toBeTruthy()
  })

  it('묻는 동안 장바구니가 바뀌어도 물을 때 보인 상품만 지운다', async () => {
    await renderCart()
    await click(button('비우기'))
    fill({ productId: 1, quantity: 2 }, { productId: 2, quantity: 1 }, { productId: 3, quantity: 1 })
    await returnToTab()
    expect(screen.getByText(DENIM)).toBeTruthy()
    expect(screen.getByText('상품 2개를 장바구니에서 지울까요?')).toBeTruthy()

    await click(button('지우기'))

    expect(removeItems).toHaveBeenCalledExactlyOnceWith(BUYER, [2, 1])
    expect(screen.getByText(DENIM)).toBeTruthy()
    expect(screen.queryByText(SHIRT)).toBeNull()
  })

  it.each([
    ['고르기', () => selectOf(SHIRT)],
    ['전체 선택', () => selectAll()],
    ['수량 변경', () => increase(SHIRT)],
    ['상품 하나의 삭제', () => remove(SHIRT)],
  ])('묻는 동안 %s를 누르면 확인 문구가 닫힌다', async (_, target) => {
    await renderCart()
    await click(button('비우기'))
    expect(confirmation()).toBeTruthy()

    await click(target())

    expect(confirmation()).toBeNull()
    expect(removeItems.mock.calls.some(([, productIds]) => productIds.length > 1)).toBe(false)
  })

  it('지우기와 상품 하나의 삭제는 연달아 눌러도 한 번만 나간다', async () => {
    await renderCart()
    const pressTwice = (target: HTMLElement) =>
      act(async () => {
        fireEvent.click(target)
        fireEvent.click(target)
        await vi.advanceTimersByTimeAsync(0)
      })

    await pressTwice(remove(SHIRT))
    expect(removeItems).toHaveBeenCalledTimes(1)

    await click(button('비우기'))
    await pressTwice(button('지우기'))
    expect(removeItems).toHaveBeenCalledTimes(2)
  })

  describe('더블클릭의 두 번째 클릭', () => {
    const secondClick = (target: HTMLElement) =>
      act(async () => {
        fireEvent.click(target, { detail: 2 })
        await vi.advanceTimersByTimeAsync(0)
      })

    it.each(['비우기', '고른 상품 삭제'])('%s 자리에 놓인 지우기에 들어가도 지우지 않는다', async (name) => {
      await renderCart()
      await click(button(name))

      await secondClick(button('지우기'))

      expect(removeItems).not.toHaveBeenCalled()
      expect(confirmation()).toBeTruthy()
    })

    it('지운 상품 자리로 올라온 다음 상품의 삭제에 들어가도 지우지 않는다', async () => {
      await renderCart()
      await click(remove(KNIT))

      await secondClick(remove(SHIRT))

      expect(removeItems).toHaveBeenCalledExactlyOnceWith(BUYER, [2])
      expect(screen.getByText(SHIRT)).toBeTruthy()
    })
  })

  it('INVALID_REQUEST를 받으면 요청이 잘못됐다고 보이고 장바구니는 그대로다', async () => {
    await renderCart()
    removeItems.mockRejectedValueOnce(new CartError('INVALID_REQUEST'))

    await click(remove(SHIRT))

    expect(alertText()).toBe('요청이 잘못됐습니다.')
    expect(screen.getByText(SHIRT)).toBeTruthy()
  })
})

describe('수량 변경·삭제의 결과를 모름', () => {
  const CASES = [
    { name: '수량 변경', mock: changeQuantity, target: () => increase(SHIRT), message: CHANGE_UNKNOWN },
    { name: '삭제', mock: removeItems, target: () => remove(SHIRT), message: REMOVE_UNKNOWN },
  ]

  it.each(CASES)('$name의 응답이 끊기면 다시 보내지 않고 다시 조회한 장바구니와 안내를 보이며 다시 누를 수 있다', async ({ mock, target, message }) => {
    await renderCart()
    // 서버는 처리했지만 응답이 끊겼다.
    mock.mockImplementationOnce(async () => {
      fill({ productId: 1, quantity: 7 })
      throw LOST()
    })

    await click(target())
    expect(alertText()).toBe(message)
    expect(quantityOf(SHIRT)).toBe('7')
    expectOpen()

    await advance(60_000)
    expect(mock).toHaveBeenCalledTimes(1)
    await click(target())
    expect(mock).toHaveBeenCalledTimes(2)
    expect(alertText()).toBeNull()
  })

  it.each(CASES)('$name의 응답이 끊기고 다시 조회도 실패하면 불러오지 못했다는 안내를 보인다', async ({ mock, target }) => {
    await renderCart()
    mock.mockRejectedValueOnce(LOST())
    getCart.mockRejectedValue(LOST())

    await click(target())
    await advance(9_000)

    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(button('다시 불러오기').disabled).toBe(false)
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it.each(
    CASES.flatMap((testCase) => [
      { ...testCase, response: '계약에 없는 code', respond: () => Promise.reject(new CartError('CART_FULL')) },
      {
        ...testCase,
        response: '모양이 어긋난 응답',
        respond: () => Promise.resolve({ itemCount: '2' } as unknown as CartItemChange & CartItemCount),
      },
    ]),
  )('$name이 $response를 받으면 결과를 모를 때와 같고 console에 남긴다', async ({ mock, target, message, respond }) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderCart()
    mock.mockImplementationOnce(respond)

    await click(target())

    expect(alertText()).toBe(message)
    expect(quantityOf(SHIRT)).toBe('2')
    expectOpen()
    expect(mock).toHaveBeenCalledTimes(1)
    expect(getCart).toHaveBeenCalledTimes(2)
    expect(consoleError).toHaveBeenCalledTimes(1)
  })

  it.each(CASES)('$name이 로그인 필요 응답을 받으면 오류 화면을 보인다', async ({ mock, target }) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderCart()
    mock.mockRejectedValueOnce(new CartError('UNAUTHORIZED'))

    await click(target())

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(mock).toHaveBeenCalledTimes(1)
  })
})

describe('회원이 바뀜', () => {
  it('앞 회원의 장바구니, 고른 상태, 안내를 보이지 않는다', async () => {
    fillMockCart(OTHER_BUYER, [
      { productId: 2, quantity: 1 },
      { productId: 3, quantity: 1 },
    ])
    await renderCart()
    await click(selectOf(KNIT))
    changeQuantity.mockRejectedValueOnce(LOST())
    await click(increase(SHIRT))
    expect(alertText()).toBe(CHANGE_UNKNOWN)

    act(() => signIn(OTHER_BUYER))
    expect(screen.queryByText(SHIRT)).toBeNull()
    await advance(0)

    expect(alertText()).toBeNull()
    expect(screen.queryByText(SHIRT)).toBeNull()
    expect(selectOf(KNIT).checked).toBe(true)
    expect(selectOf(DENIM).checked).toBe(true)
  })
})
