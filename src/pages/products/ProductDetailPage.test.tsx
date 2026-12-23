import { act, fireEvent, screen } from '@testing-library/react'
import { focusManager, notifyManager } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders } from 'axios'
import { type RouteObject } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CartError, type CartItemChange } from '../../api/cart'
import Header from '../../components/layout/Header'
import {
  addMockCartItem,
  changeMockCartItemQuantity,
  fillMockCart,
  getMockCart,
  resetMockCarts,
} from '../../mocks/cart'
import { createMockOrder } from '../../mocks/orders'
import { addMockProduct, changeMockProduct, findMockProduct, getMockProduct, getMockProducts, resetMockProducts } from '../../mocks/products'
import { createQueryClient } from '../../queryClient'
import { memberIdOf, signIn, signOut } from '../../test/member'
import { renderWithProviders } from '../../test/render'
import CartPage from '../cart/CartPage'
import ErrorPage from '../ErrorPage'
import ProductDetailPage from './ProductDetailPage'

vi.mock('../../mocks/products', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/products')>()
  return { ...actual, getMockProduct: vi.fn(actual.getMockProduct) }
})

vi.mock('../../mocks/orders', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/orders')>()
  return { ...actual, createMockOrder: vi.fn(actual.createMockOrder) }
})

vi.mock('../../mocks/cart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/cart')>()
  return {
    ...actual,
    getMockCart: vi.fn(actual.getMockCart),
    addMockCartItem: vi.fn(actual.addMockCartItem),
    changeMockCartItemQuantity: vi.fn(actual.changeMockCartItemQuantity),
  }
})

vi.mock('sonner', () => ({ toast: { warning: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getProduct = vi.mocked(getMockProduct)

const config = { headers: new AxiosHeaders() }
const serverError = () =>
  new AxiosError('Request failed with status code 500', AxiosError.ERR_BAD_RESPONSE, config, undefined, {
    status: 500,
    statusText: 'Internal Server Error',
    data: { code: 'INTERNAL_ERROR', message: '', data: null },
    headers: {},
    config,
  })
const noResponse = () => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
const notFound = () =>
  new AxiosError('Request failed with status code 404', AxiosError.ERR_BAD_REQUEST, config, undefined, {
    status: 404,
    statusText: 'Not Found',
    data: { code: 'PRODUCT_NOT_FOUND', message: '', data: null },
    headers: {},
    config,
  })

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const renderPage = (productId: string) =>
  renderWithProviders(<ProductDetailPage />, {
    route: `/products/${productId}`,
    path: '/products/:productId',
    routes: [
      { path: '/order-sheet', element: <p>주문서 화면</p> },
      { path: '/login', element: <p>로그인 화면</p> },
    ],
  })

const click = (name: string, times = 1) =>
  act(() => {
    for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole('button', { name }))
  })

const quantity = () => screen.getByRole('button', { name: '수량 늘리기' }).previousElementSibling?.textContent

beforeEach(() => {
  vi.useFakeTimers()
  getProduct.mockReset()
  vi.mocked(createMockOrder).mockReset()
  vi.mocked(getMockCart).mockReset()
  vi.mocked(addMockCartItem).mockReset()
  vi.mocked(changeMockCartItemQuantity).mockReset()
  vi.mocked(toast.warning).mockReset()
  resetMockProducts()
  resetMockCarts()
  signIn('buyer@example.com')
})

afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ProductDetailPage', () => {
  it.each(['999', 'abc'])('없는 상품(%s)이면 다시 부르지 않고 찾을 수 없다는 안내와 목록 링크를 보인다', async (productId) => {
    renderPage(productId)

    await advance(10_000)

    expect(getProduct).toHaveBeenCalledTimes(1)
    expect(screen.getByText('상품을 찾을 수 없습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '← 목록으로' }).getAttribute('href')).toBe('/')
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()
  })

  it.each([
    ['응답을 받지 못했', noResponse],
    ['5xx를 받았', serverError],
  ])('조회가 %s으면 3초 간격으로 3번 다시 부르고 그래도 실패하면 불러오지 못했다고 보인다', async (_, fail) => {
    getProduct.mockRejectedValue(fail())
    renderPage('1')

    await advance(0)
    expect(getProduct).toHaveBeenCalledTimes(1)
    await advance(2_999)
    expect(getProduct).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(getProduct).toHaveBeenCalledTimes(2)
    await advance(3_000)
    expect(screen.queryByText('상품을 불러오지 못했습니다.')).toBeNull()

    await advance(3_000)
    expect(getProduct).toHaveBeenCalledTimes(4)
    expect(screen.getByText('상품을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '← 목록으로' }).getAttribute('href')).toBe('/')
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()

    await advance(60_000)
    expect(getProduct).toHaveBeenCalledTimes(4)
  })

  it.each([401, 403, 429])('%i 응답은 다시 부르지 않고 불러오지 못했다고 보인다', async (status) => {
    getProduct.mockRejectedValue(
      new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, undefined, {
        status,
        statusText: '',
        data: null,
        headers: {},
        config,
      }),
    )
    renderPage('1')

    await advance(10_000)

    expect(getProduct).toHaveBeenCalledTimes(1)
    expect(screen.getByText('상품을 불러오지 못했습니다.')).toBeTruthy()
  })

  it.each([
    ['404를 받으면 찾을 수 없다고', notFound, '상품을 찾을 수 없습니다.'],
    ['응답을 받지 못하면 불러오지 못했다고', noResponse, '상품을 불러오지 못했습니다.'],
  ])('앞서 받은 상품이 있어도 다시 조회가 %s 보인다', async (_, fail, message) => {
    getProduct.mockRejectedValue(fail())
    const queryClient = createQueryClient()
    queryClient.setQueryData(['product', 1], getMockProducts()[0], { updatedAt: 0 })
    renderWithProviders(<ProductDetailPage />, { route: '/products/1', path: '/products/:productId', queryClient })
    expect(screen.getByRole('button', { name: '주문하기' })).toBeTruthy()

    await advance(10_000)

    expect(screen.getByText(message)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()
  })

  it('다시 부른 조회가 답을 받으면 상품을 보인다', async () => {
    getProduct.mockRejectedValueOnce(noResponse())
    renderPage('1')

    await advance(60_000)

    expect(getProduct).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: '주문하기' })).toBeTruthy()
  })

  it('주문하기는 주문을 만들지 않고 고른 상품·수량과 주문 경로 DIRECT, 회원 번호를 state에 담아 주문서를 연다', async () => {
    const { router } = renderPage('1')
    await advance(0)
    await click('수량 늘리기', 2)

    await click('주문하기')

    expect(router.state.location.pathname).toBe('/order-sheet')
    expect(router.state.location.state).toEqual({
      items: [{ productId: 1, quantity: 3 }],
      orderSource: 'DIRECT',
      memberId: memberIdOf('buyer@example.com'),
    })
    expect(screen.getByText('주문서 화면')).toBeTruthy()
    expect(createMockOrder).not.toHaveBeenCalled()
  })

  it('로그인하지 않았으면 주문하기가 로그인 화면으로 간다', async () => {
    signOut()
    const { router } = renderPage('1')
    await advance(0)

    await click('주문하기')

    expect(router.state.location.pathname).toBe('/login')
    expect(router.state.location.state).toEqual({
      returnTo: { pathname: '/products/1', search: '', hash: '', state: null },
    })
    expect(createMockOrder).not.toHaveBeenCalled()
  })

  it.each([
    ['재고가 99보다 적으면 재고', 50, 50],
    ['재고가 99보다 많으면 99', 150, 99],
    ['재고 정보가 없으면 99', undefined, 99],
  ])('수량은 1에서 %s까지 고른다', async (_, stockQuantity, max) => {
    changeMockProduct(1, { stockQuantity })
    renderPage('1')
    await advance(0)

    await click('수량 줄이기')
    expect(quantity()).toBe('1')

    await click('수량 늘리기', 200)
    expect(quantity()).toBe(String(max))
  })
})

describe('고른 수량과 다시 조회한 재고', () => {
  const returnToTab = async () => {
    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await advance(0)
  }

  it('재고가 고른 수량보다 적어지면 그 수량으로 줄고, 줄인 수량에서 이어 고르며, 재고가 다시 늘어도 돌아가지 않는다', async () => {
    const { router } = renderPage('1')
    await advance(0)
    await click('수량 늘리기', 4)
    expect(quantity()).toBe('5')

    changeMockProduct(1, { stockQuantity: 3 })
    await returnToTab()
    expect(quantity()).toBe('3')
    await click('수량 줄이기')
    expect(quantity()).toBe('2')

    changeMockProduct(1, { stockQuantity: 50 })
    await returnToTab()
    expect(quantity()).toBe('2')

    await click('장바구니 담기')
    await advance(0)
    expect(addMockCartItem).toHaveBeenCalledExactlyOnceWith('buyer@example.com', { productId: 1, quantity: 2 })
    await click('주문하기')
    expect(router.state.location.state.items).toEqual([{ productId: 1, quantity: 2 }])
  })

  it('재고가 0이 되면 1로 줄고 담기가 품절로 바뀐다', async () => {
    renderPage('1')
    await advance(0)
    await click('수량 늘리기', 4)

    changeMockProduct(1, { stockQuantity: 0 })
    await returnToTab()

    expect(quantity()).toBe('1')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '품절' }).disabled).toBe(true)
  })
})

describe('장바구니 담기', () => {
  const BUYER = 'buyer@example.com'
  const SHIRT = '오버핏 코튼 티셔츠'
  const ADDED = '장바구니에 담았습니다.'
  const RANGE = '한 상품은 1개에서 99개까지 담을 수 있습니다.'
  const LOST = () => new Error('응답을 받지 못했습니다')

  const getCart = vi.mocked(getMockCart)
  const addItem = vi.mocked(addMockCartItem)

  const ROUTES: RouteObject[] = [
    {
      errorElement: <ErrorPage />,
      children: [
        { path: '/products/:productId', element: <ProductDetailPage /> },
        { path: '/cart', element: <CartPage /> },
        { path: '/', element: <Header /> },
        { path: '/login', element: <p>로그인 화면</p> },
      ],
    },
  ]

  async function renderRoutes(route = '/products/1') {
    const rendered = renderWithProviders(<p>쓰지 않는 화면</p>, { route, path: '/unused', routes: ROUTES })
    await advance(0)
    return rendered
  }

  type Rendered = Awaited<ReturnType<typeof renderRoutes>>

  const goTo = async ({ router }: Rendered, path: string) => {
    await act(async () => {
      await router.navigate(path)
    })
    await advance(0)
  }

  const pathOf = ({ router }: Rendered) => router.state.location.pathname

  /** 다음 부름의 답을 붙잡는다. 놓으면 그때 mock이 처리한 답이 온다. */
  function holdNext<Args extends unknown[], Result>(mock: {
    getMockImplementation: () => ((...args: Args) => Promise<Result>) | undefined
    mockImplementationOnce: (implementation: (...args: Args) => Promise<Result>) => unknown
  }) {
    const actual = mock.getMockImplementation()!
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    mock.mockImplementationOnce(async (...args) => {
      await held
      return actual(...args)
    })
    return async () => {
      release()
      await advance(0)
    }
  }

  const addButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /장바구니 담기$|^품절$/ })
  const isSpinning = () => addButton().querySelector('.animate-spin') !== null
  const press = async () => {
    await act(async () => {
      fireEvent.click(addButton())
      await vi.advanceTimersByTimeAsync(0)
    })
  }
  const alertText = () => screen.queryByRole('alert')?.textContent ?? null
  const headerLabel = () => screen.getByRole('link', { name: /^장바구니(,|$)/ }).getAttribute('aria-label')
  const cartLink = () => screen.queryByRole('link', { name: '장바구니 보기' })

  it('담으면 상품 상세에 그대로 있고 담았다는 안내, 장바구니 링크, 바뀐 헤더의 수가 보인다', async () => {
    const rendered = await renderRoutes()
    expect(headerLabel()).toBe('장바구니, 상품 0개')
    await click('수량 늘리기')

    await press()

    expect(addItem).toHaveBeenCalledExactlyOnceWith(BUYER, { productId: 1, quantity: 2 })
    expect(pathOf(rendered)).toBe('/products/1')
    expect(alertText()).toContain(ADDED)
    expect(cartLink()?.getAttribute('href')).toBe('/cart')
    expect(headerLabel()).toBe('장바구니, 상품 1개')
    expect(addButton().disabled).toBe(false)
  })

  it('답을 기다리는 동안 진행 표시가 보이고, 담았다는 안내가 보인 뒤에도 다시 조회가 끝나기 전에는 막혀 있다', async () => {
    await renderRoutes()
    const releaseAdd = holdNext(addItem)

    await press()
    expect(isSpinning()).toBe(true)
    expect(addButton().disabled).toBe(true)
    expect(alertText()).toBeNull()

    const releaseCart = holdNext(getCart)
    await releaseAdd()
    expect(alertText()).toContain(ADDED)
    expect(headerLabel()).toBe('장바구니, 상품 1개')
    expect(isSpinning()).toBe(false)
    expect(addButton().disabled).toBe(true)

    await releaseCart()
    expect(addButton().disabled).toBe(false)
    expect(alertText()).toContain(ADDED)
  })

  it('연달아 눌러도 한 번만 나가고 그 결과가 보인다', async () => {
    await renderRoutes()

    await act(async () => {
      const target = addButton()
      fireEvent.click(target)
      fireEvent.click(target)
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(addItem).toHaveBeenCalledTimes(1)
    expect(alertText()).toContain(ADDED)
    expect((await getCart(BUYER)).items[0].quantity).toBe(1)
  })

  it('다시 누르면 앞 결과를 지운다', async () => {
    await renderRoutes()
    await press()
    expect(alertText()).toContain(ADDED)
    const release = holdNext(addItem)

    await press()
    expect(alertText()).toBeNull()

    await release()
    expect(alertText()).toContain(ADDED)
  })

  it.each([
    ['재고 수량이 0', { stockQuantity: 0 }],
    ['재고는 남았지만 판매 상태가 품절', { status: 'SOLD_OUT' }],
  ])('%s이면 담기 버튼에 품절이라고 보이고 눌리지 않으며 주문하기는 그대로다', async (_, change) => {
    changeMockProduct(1, change)
    await renderRoutes()

    expect(addButton().textContent).toBe('품절')
    expect(addButton().disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '주문하기' }).disabled).toBe(false)
  })

  it('재고가 5면 5까지, 200이면 99까지 골라 담는다', async () => {
    changeMockProduct(1, { stockQuantity: 5 })
    changeMockProduct(2, { stockQuantity: 200 })
    const rendered = await renderRoutes()
    await click('수량 늘리기', 200)
    await press()
    expect(addItem).toHaveBeenLastCalledWith(BUYER, { productId: 1, quantity: 5 })

    await goTo(rendered, '/')
    await goTo(rendered, '/products/2')
    await click('수량 늘리기', 200)
    await press()
    expect(addItem).toHaveBeenLastCalledWith(BUYER, { productId: 2, quantity: 99 })
  })

  describe('거부', () => {
    it('요청이 잘못됐다는 응답을 받으면 그렇게 보인다', async () => {
      await renderRoutes()
      addItem.mockRejectedValueOnce(new CartError('INVALID_REQUEST'))

      await press()

      expect(alertText()).toBe('요청이 잘못됐습니다.')
    })

    it('화면을 연 뒤 품절되거나 판매가 중지됐으면 이유를 보인다', async () => {
      await renderRoutes()
      changeMockProduct(1, { status: 'SOLD_OUT' })
      await press()
      expect(alertText()).toBe('품절된 상품이라 담을 수 없습니다.')

      changeMockProduct(1, { status: 'STOPPED' })
      await press()
      expect(alertText()).toBe('판매하지 않는 상품이라 담을 수 없습니다.')
      expect(cartLink()).toBeNull()
    })

    it('장바구니가 가득 찼으면 그 이유와 장바구니 링크를 보인다', async () => {
      const productIds = Array.from({ length: 20 }, (_, i) => 100 + i)
      for (const productId of productIds) addMockProduct({ ...findMockProduct(1)!, productId })
      fillMockCart(BUYER, productIds.map((productId) => ({ productId, quantity: 1 })))
      await renderRoutes()

      await press()

      expect(alertText()).toContain('장바구니가 가득 찼습니다. 서로 다른 상품은 20개까지 담을 수 있습니다.')
      expect(cartLink()?.getAttribute('href')).toBe('/cart')
      expect(headerLabel()).toBe('장바구니, 상품 20개')
    })

    it('수량이 범위 밖이면 범위를 먼저 보이고 다시 조회가 끝나면 지금 장바구니 수량을 더한다', async () => {
      fillMockCart(BUYER, [{ productId: 1, quantity: 98 }])
      await renderRoutes()
      await click('수량 늘리기')
      const releaseCart = holdNext(getCart)

      await press()
      expect(alertText()).toBe(RANGE)

      fillMockCart(BUYER, [{ productId: 1, quantity: 99 }])
      await releaseCart()
      expect(alertText()).toBe(`${RANGE} 지금 장바구니에 99개 있습니다.`)
    })

    it('수량이 범위 밖이고 장바구니에 없는 상품이면 0개라고 보인다', async () => {
      await renderRoutes()
      addItem.mockRejectedValueOnce(new CartError('CART_QUANTITY_OUT_OF_RANGE'))

      await press()

      expect(alertText()).toBe(`${RANGE} 지금 장바구니에 0개 있습니다.`)
    })

    it('수량이 범위 밖이고 다시 조회가 실패하면 앞서 받은 장바구니가 있어도 범위만 보인다', async () => {
      fillMockCart(BUYER, [{ productId: 1, quantity: 99 }])
      await renderRoutes()
      getCart.mockRejectedValue(LOST())

      await press()
      await advance(9_000)

      expect(addButton().disabled).toBe(false)
      expect(alertText()).toBe(RANGE)
    })

    it('로그인 필요 응답을 받으면 오류 화면을 보인다', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await renderRoutes()
      addItem.mockRejectedValueOnce(new CartError('UNAUTHORIZED'))

      await press()

      expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
      expect(addItem).toHaveBeenCalledTimes(1)
    })
  })

  describe('결과를 모름', () => {
    const UNKNOWN = '담았는지 확인하지 못했습니다. 장바구니를 확인해 주세요.'

    it.each([
      ['계약에 없는 code', () => Promise.reject(new CartError('CART_ITEM_NOT_FOUND')), 1],
      ['모양이 어긋난 응답', () => Promise.resolve({ productId: 1 } as unknown as CartItemChange), 1],
      ['INTERNAL_ERROR', () => Promise.reject(new CartError('INTERNAL_ERROR')), 0],
    ])('%s를 받으면 장바구니로 옮겨 다시 조회한 장바구니와 toast를 보이고 다시 보내지 않는다', async (_, respond, logged) => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      const rendered = await renderRoutes()
      fillMockCart(BUYER, [{ productId: 1, quantity: 4 }])
      addItem.mockImplementationOnce(respond)

      await press()
      await advance(60_000)

      expect(pathOf(rendered)).toBe('/cart')
      expect(rendered.router.state.location.state).toBeNull()
      expect(screen.getByText(SHIRT)).toBeTruthy()
      expect(toast.warning).toHaveBeenCalledExactlyOnceWith(UNKNOWN)
      expect(addItem).toHaveBeenCalledTimes(1)
      expect(consoleError).toHaveBeenCalledTimes(logged)
    })

    it('답을 기다리는 동안 상품을 다시 불러오지 못했어도 장바구니로 옮겨 알린다', async () => {
      const rendered = await renderRoutes()
      let fail!: (error: unknown) => void
      addItem.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
      await press()
      getProduct.mockRejectedValue(noResponse())
      act(() => {
        focusManager.setFocused(false)
        focusManager.setFocused(true)
      })
      await advance(9_000)
      expect(screen.getByText('상품을 불러오지 못했습니다.')).toBeTruthy()

      fail(LOST())
      await advance(0)

      expect(pathOf(rendered)).toBe('/cart')
      expect(toast.warning).toHaveBeenCalledTimes(1)
    })
  })

  describe('응답 전에 화면이나 회원이 바뀜', () => {
    it.each([
      ['성공', undefined],
      ['응답 없음', LOST()],
    ])('상세를 떠난 뒤 온 답(%s)은 안내하지 않고 화면도 옮기지 않으며 헤더의 수만 따른다', async (_, error) => {
      const rendered = await renderRoutes()
      const release = holdNext(addItem)
      await press()
      await goTo(rendered, '/')
      if (error) getCart.mockRejectedValue(error)

      await release()

      expect(pathOf(rendered)).toBe('/')
      expect(headerLabel()).toBe('장바구니, 상품 1개')
      expect(alertText()).toBeNull()
      expect(toast.warning).not.toHaveBeenCalled()
    })

    it('다른 상품의 상세로 옮기면 앞 담기가 다시 조회까지 끝날 때까지 막히고, 앞 상품으로 돌아와도 결과를 보이지 않는다', async () => {
      const rendered = await renderRoutes()
      const releaseAdd = holdNext(addItem)
      await press()

      await goTo(rendered, '/products/2')
      expect(addButton().disabled).toBe(true)
      expect(isSpinning()).toBe(false)
      await goTo(rendered, '/products/1')
      expect(addButton().disabled).toBe(true)
      expect(isSpinning()).toBe(false)

      const releaseCart = holdNext(getCart)
      await releaseAdd()
      expect(addButton().disabled).toBe(true)
      expect(alertText()).toBeNull()

      await releaseCart()
      expect(addButton().disabled).toBe(false)
      expect(alertText()).toBeNull()
      expect(addItem).toHaveBeenCalledTimes(1)
    })

    it('결과를 모르는 채로 다른 상품의 상세로 옮겼으면 장바구니로 옮기지 않는다', async () => {
      const rendered = await renderRoutes()
      let fail!: (error: unknown) => void
      addItem.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
      await press()
      await goTo(rendered, '/products/2')

      fail(LOST())
      await advance(0)

      expect(pathOf(rendered)).toBe('/products/2')
      expect(alertText()).toBeNull()
      expect(toast.warning).not.toHaveBeenCalled()
    })

    it('로그아웃하면 결과를 보이지 않고, 같은 회원으로 다시 로그인해도 보이지 않는다', async () => {
      await renderRoutes()
      const release = holdNext(addItem)
      await press()
      act(() => signOut())
      expect(isSpinning()).toBe(false)

      await release()
      expect(alertText()).toBeNull()

      act(() => signIn(BUYER))
      await advance(0)
      expect(alertText()).toBeNull()
      expect(headerLabel()).toBe('장바구니, 상품 1개')
    })

    it('결과가 보이는 채로 로그아웃하거나 다른 상품으로 옮기면 결과가 사라진다', async () => {
      const rendered = await renderRoutes()
      await press()
      expect(alertText()).toContain(ADDED)
      act(() => signOut())
      expect(alertText()).toBeNull()
      act(() => signIn(BUYER))
      await advance(0)
      expect(alertText()).toBeNull()

      await press()
      expect(alertText()).toContain(ADDED)
      await goTo(rendered, '/products/2')
      expect(alertText()).toBeNull()
    })
  })

  describe('장바구니 화면과 오가기', () => {
    it('수량 변경의 응답과 다시 조회를 기다리는 동안 상품 상세의 담기가 막혀 있다', async () => {
      fillMockCart(BUYER, [{ productId: 1, quantity: 2 }])
      const rendered = await renderRoutes('/cart')
      const releaseChange = holdNext(vi.mocked(changeMockCartItemQuantity))
      await click(`${SHIRT} 수량 늘리기`)
      await advance(0)

      await goTo(rendered, '/products/1')
      expect(addButton().disabled).toBe(true)
      expect(isSpinning()).toBe(false)

      const releaseCart = holdNext(getCart)
      await releaseChange()
      expect(addButton().disabled).toBe(true)

      await releaseCart()
      expect(addButton().disabled).toBe(false)
      expect(addItem).not.toHaveBeenCalled()
    })

    it('담기의 응답이 장바구니 화면의 새 조회보다 먼저 오면 새 조회가 끝날 때까지 불러오는 중이고 담기 전의 목록을 보이지 않는다', async () => {
      fillMockCart(BUYER, [{ productId: 2, quantity: 1 }])
      const rendered = await renderRoutes()
      const releaseAdd = holdNext(addItem)
      await press()
      holdNext(getCart)
      await goTo(rendered, '/cart')
      const isLoading = () => screen.queryByRole('status', { name: '불러오는 중' }) !== null
      expect(isLoading()).toBe(true)

      const releaseCart = holdNext(getCart)
      await releaseAdd()
      expect(isLoading()).toBe(true)
      expect(screen.queryByText('울 블렌드 크루넥 니트')).toBeNull()
      expect(headerLabel()).toBe('장바구니, 상품 2개')

      await releaseCart()
      expect(isLoading()).toBe(false)
      expect(screen.getByText(SHIRT)).toBeTruthy()
    })
  })
})
