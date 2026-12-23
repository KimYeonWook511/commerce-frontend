import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager, type QueryClient } from '@tanstack/react-query'
import { type InitialEntry, type RouteObject } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderError, type CreatedOrder, type InProgressOrder } from '../../api/orders'
import { PaymentError, type PaymentStart } from '../../api/payments'
import {
  abandonMockOrder,
  createMockOrder,
  findMockOrder,
  getMockInProgressOrder,
  mockOrderStatus,
  resetMockOrders,
} from '../../mocks/orders'
import { startMockPayment } from '../../mocks/payments'
import { changeMockProduct, findMockProduct, resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { handleWith, sentRequests, type Answer } from '../../test/authServer'
import { memberIdOf, signIn, signOut } from '../../test/member'
import { PRODUCT_NOT_FOUND, answerMockProducts, detailOf, productDetailAnswer } from '../../test/products'
import { renderWithProviders } from '../../test/render'
import ErrorPage from '../ErrorPage'
import PaymentPage from '../payments/PaymentPage'
import PaymentResultPage from '../payments/PaymentResultPage'
import ProductDetailPage from '../products/ProductDetailPage'
import OrderSheetPage from './OrderSheetPage'

// 기본은 mock 그대로 돌고, 테스트마다 응답을 바꾸거나 불린 횟수와 인자를 본다.
vi.mock('../../mocks/orders', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/orders')>()
  return {
    ...actual,
    createMockOrder: vi.fn(actual.createMockOrder),
    getMockInProgressOrder: vi.fn(actual.getMockInProgressOrder),
    abandonMockOrder: vi.fn(actual.abandonMockOrder),
  }
})

vi.mock('../../mocks/payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/payments')>()
  return { ...actual, startMockPayment: vi.fn(actual.startMockPayment) }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const createOrder = vi.mocked(createMockOrder)
const getInProgressOrder = vi.mocked(getMockInProgressOrder)
const abandonOrder = vi.mocked(abandonMockOrder)
const startPayment = vi.mocked(startMockPayment)

const BUYER = 'buyer@example.com'
const BUYER_ID = memberIdOf(BUYER)
const SHEET_PATH = '/order-sheet'
/** 오버핏 코튼 티셔츠, 29,000원, 재고 50 */
const SHEET = { items: [{ productId: 1, quantity: 2 }], orderSource: 'DIRECT', memberId: BUYER_ID }
const PRODUCT = '/products/1'
const SERVER_ERROR: Answer = { status: 500, body: { code: 'INTERNAL_ERROR', message: '실패', data: null } }
/** 계약의 가격은 양의 정수다. */
const MALFORMED = productDetailAnswer(detailOf(1, { price: 0 }))
const LOST = () => new Error('응답을 받지 못했습니다')

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const ROUTES: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      { element: <PrivateRoute />, children: [{ path: SHEET_PATH, element: <OrderSheetPage /> }] },
      { path: '/products/:productId', element: <ProductDetailPage /> },
      { path: '/orders/:orderId/payment', element: <PaymentPage /> },
      { path: '/orders/:orderId/payments/:paymentNumber', element: <p>결제 결과 화면</p> },
      { path: '/orders', element: <p>주문 내역 화면</p> },
      { path: '/login', element: <p>로그인 화면</p> },
      { path: '/', element: <p>상품 목록 화면</p> },
    ],
  },
]

/** 결제 결과 화면까지 실제로 그려 결제가 끝나는지 본다. */
const PAYING_ROUTES: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      { path: SHEET_PATH, element: <OrderSheetPage /> },
      { path: '/orders/:orderId/payment', element: <PaymentPage /> },
      { path: '/orders/:orderId/payments/:paymentNumber', element: <PaymentResultPage /> },
    ],
  },
]

/** 새로고침과 다른 탭은 `queryClient`를 생략해 새로 만든다. */
const renderApp = (route: InitialEntry, queryClient?: QueryClient, routes: RouteObject[] = ROUTES) =>
  renderWithProviders(<p>쓰지 않는 화면</p>, { route, path: '/unused', routes, queryClient })

async function renderSheet(state: unknown = SHEET, routes?: RouteObject[]) {
  const rendered = renderApp({ pathname: SHEET_PATH, state }, undefined, routes)
  await advance(0)
  return rendered
}

type Router = Awaited<ReturnType<typeof renderSheet>>['router']

const go = (router: Router, delta: number) =>
  act(async () => {
    await router.navigate(delta)
  })

const payButton = () => screen.queryByRole('button', { name: '결제하기' })

const clickPay = async () => {
  await act(() => {
    fireEvent.click(screen.getByRole('button', { name: '결제하기' }))
  })
  await advance(0)
}

const checkout = () => screen.queryByRole('dialog', { name: '결제창' })

const choose = async (label: string) => {
  await act(() => {
    fireEvent.click(within(screen.getByRole('dialog', { name: '결제창' })).getByRole('button', { name: label }))
  })
  await advance(0)
}

const selectMock = (label: '결제 기한' | '주문 결과', value: string) =>
  act(() => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  })

const LOAD_FAILED = '상품을 불러오지 못했습니다.'
const PRODUCT_NOT_FOUND_TEXT = '상품을 찾을 수 없습니다.'

/** 상품 조회가 실패하는 모든 방법과 그때의 안내다. */
const PRODUCT_FAILURES: [string, Answer, string][] = [
  ['서버 오류로', SERVER_ERROR, LOAD_FAILED],
  ['없는 상품이라', PRODUCT_NOT_FOUND, PRODUCT_NOT_FOUND_TEXT],
  ['계약 밖의 응답이라', MALFORMED, LOAD_FAILED],
]

/** 탭을 떠났다가 돌아온다. */
const returnToTab = async () => {
  act(() => {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
  })
  await advance(0)
}

/** 탭으로 돌아와 다시 하는 상품 조회가, 다시 부르기까지 모두 `answer`를 받는다. */
const refetchProductWith = async (answer: Answer) => {
  const before = sentRequests().length
  handleWith(PRODUCT, async () => answer)
  await returnToTab()
  await advance(9_000)
  expect(sentRequests().length).toBeGreaterThan(before)
}

/** 다음 상품 조회부터 돌려준 함수로 답할 때까지 기다리게 한다. */
const holdProduct = () => {
  let release!: (answer: Answer) => void
  handleWith(PRODUCT, () => new Promise((resolve) => (release = resolve)))
  return async (answer: Answer) => {
    release(answer)
    await advance(0)
  }
}

const shirtOf = (price: number) => productDetailAnswer(detailOf(1, { name: '오버핏 코튼 티셔츠', price }))

const reloadButton = () => screen.queryByRole('button', { name: '다시 불러오기' })

const clickReload = async () => {
  await act(() => {
    fireEvent.click(reloadButton()!)
  })
  await advance(0)
}

const spinner = () => screen.queryByRole('status', { name: '불러오는 중' })
const errorPage = () => screen.queryByText('문제가 생겼습니다')

const alertBox = () => screen.getByRole('alert')

/** 주문 생성에 실린 주문 멱등 키 */
const orderKeyOf = (index: number) => createOrder.mock.calls[index][2]
/** 결제 시작에 실린 결제 멱등 키 */
const paymentKeyOf = (index: number) => startPayment.mock.calls[index][2]

const stockOf = (productId: number) => findMockProduct(productId)?.stockQuantity

/** 주문은 만들고 응답은 잃는다. */
const createThenLose = () => {
  const real = createOrder.getMockImplementation()!
  createOrder.mockImplementationOnce(async (...args) => {
    await real(...args)
    throw LOST()
  })
}

beforeEach(() => {
  resetMockOrders()
  resetMockProducts()
  vi.useFakeTimers()
  localStorage.clear()
  for (const mock of [createOrder, getInProgressOrder, abandonOrder, startPayment]) mock.mockReset()
  signIn(BUYER)
  answerMockProducts(1)
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('주문서를 엶', () => {
  it('state의 상품마다 이름, 가격, 수량, 금액과 합계, mock 설정, 결제하기가 보이고 수량을 바꾸는 조작은 없다', async () => {
    await renderSheet()

    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    expect(screen.getAllByText('58,000원')).toHaveLength(2)
    expect(screen.getByRole('group', { name: 'mock 설정' })).toBeTruthy()
    expect(payButton()).toBeTruthy()
    expect(screen.queryByRole('button', { name: '수량 늘리기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '수량 줄이기' })).toBeNull()
  })

  it('열고 나가면 주문 생성을 보내지 않고 재고가 그대로다', async () => {
    const { router } = await renderSheet()

    await act(async () => {
      await router.navigate('/')
    })
    await advance(10_000)

    expect(screen.getByText('상품 목록 화면')).toBeTruthy()
    expect(createOrder).not.toHaveBeenCalled()
    expect(stockOf(1)).toBe(50)
  })

  it.each([
    ['state가 없으면', null],
    ['상품이 비었으면', { items: [], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['같은 상품이 두 줄이면', { items: [{ productId: 1, quantity: 1 }, { productId: 1, quantity: 2 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['수량이 0이면', { items: [{ productId: 1, quantity: 0 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['수량이 100이면', { items: [{ productId: 1, quantity: 100 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['수량이 정수가 아니면', { items: [{ productId: 1, quantity: 1.5 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['상품 번호가 양의 정수가 아니면', { items: [{ productId: '1', quantity: 1 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['주문 경로가 계약에 없으면', { items: [{ productId: 1, quantity: 1 }], orderSource: 'SHOP', memberId: BUYER_ID }],
    ['회원 번호가 없으면', { items: SHEET.items, orderSource: 'DIRECT' }],
    ['다른 회원이 고른 상품이면', { ...SHEET, memberId: memberIdOf('other@example.com') }],
  ])('%s 주문할 상품이 없다는 안내와 상품 목록 링크가 보이고 결제하기가 없다', async (_, state) => {
    await renderSheet(state)

    expect(screen.getByText('주문할 상품이 없습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
    expect(getInProgressOrder).not.toHaveBeenCalled()
  })

  it('로그인하지 않고 열면 로그인 화면으로 가고 요청이 나가지 않는다', async () => {
    signOut()
    const { router } = await renderSheet()
    await advance(10_000)

    expect(router.state.location.pathname).toBe('/login')
    expect(getInProgressOrder).not.toHaveBeenCalled()
    expect(sentRequests()).toHaveLength(0)
  })

  it('없는 상품이면 찾을 수 없다는 안내와 상품 목록 링크가 보이고 결제하기가 없다', async () => {
    answerMockProducts(999)
    await renderSheet({ items: [{ productId: 999, quantity: 1 }], orderSource: 'DIRECT', memberId: BUYER_ID })
    await advance(10_000)

    expect(screen.getByText('상품을 찾을 수 없습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
  })

  it.each([true, false])('상품 조회가 3초 간격으로 3번 다시 불러도 실패하면 불러오지 못했다는 안내가 보이고 결제하기가 없다 (온라인: %s)', async (isOnline) => {
    onlineManager.setOnline(isOnline)
    handleWith(PRODUCT, async () => SERVER_ERROR)
    await renderSheet()
    expect(sentRequests()).toHaveLength(1)

    await advance(6_000)
    expect(screen.queryByText('상품을 불러오지 못했습니다.')).toBeNull()
    expect(payButton()).toBeNull()

    await advance(3_000)
    expect(sentRequests()).toHaveLength(4)
    expect(screen.getByText('상품을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
  })

  it('상품 조회가 계약 밖의 응답을 받으면 다시 부르지 않고 오류 화면이 보이며 console에 남는다', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(PRODUCT, async () => MALFORMED)
    await renderSheet()
    await advance(60_000)

    expect(sentRequests()).toHaveLength(1)
    expect(errorPage()).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(consoleError).toHaveBeenCalled()
  })

  it('진행 중인 주문 조회가 끝나기 전에는 결제하기가 없고, 실패해도 다시 부르지 않고 주문서를 연다', async () => {
    getInProgressOrder.mockRejectedValue(LOST())
    renderApp({ pathname: SHEET_PATH, state: SHEET })
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    expect(payButton()).toBeNull()

    await advance(10_000)

    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
    expect(payButton()).toBeTruthy()
  })

  it('진행 중인 주문이 있으면 결제하기 대신 그 주문이 보인다', async () => {
    const { orderId } = await createMockOrder(
      BUYER,
      { items: [{ productId: 3, quantity: 1 }], expectedAmount: 79000, orderSource: 'DIRECT' },
      'earlier-key',
    )
    await renderSheet()

    expect(screen.getByText('결제하지 않은 주문이 있습니다.')).toBeTruthy()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(payButton()).toBeNull()
  })
})

describe('결제하기', () => {
  it('누르면 상품·수량·본 금액·주문 경로를 실어 주문을 만들고 결제창에 주문 금액이 보인다', async () => {
    await renderSheet()

    await clickPay()

    expect(createOrder).toHaveBeenCalledTimes(1)
    expect(createOrder).toHaveBeenCalledWith(
      BUYER,
      { items: [{ productId: 1, quantity: 2 }], expectedAmount: 58000, orderSource: 'DIRECT' },
      expect.any(String),
    )
    const created: CreatedOrder = await createOrder.mock.results[0].value
    expect(startPayment).toHaveBeenCalledWith(BUYER, { orderId: created.orderId, provider: 'TOSSPAYMENTS' }, expect.any(String))
    expect(within(checkout()!).getByText('58,000원')).toBeTruthy()
    expect(within(checkout()!).getByText('오버핏 코튼 티셔츠')).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('결제창에서 인증을 마치면 주문서의 상품·수량·주문 경로를 방문 기록의 state에 싣고 그 결제의 결제 결과 화면으로 간다', async () => {
    const { router } = await renderSheet()
    await clickPay()
    const created: CreatedOrder = await createOrder.mock.results[0].value

    await choose('완료')

    expect(router.state.location.pathname).toMatch(new RegExp(`^/orders/${created.orderId}/payments/`))
    expect(router.state.location.state).toEqual({ reorder: SHEET })
    expect(new URLSearchParams(router.state.location.search).get('amount')).toBe('58000')
  })

  it('결제창을 닫으면 안내 없이 주문서이고, 다시 누르면 같은 주문 멱등 키로 같은 주문을 결제하며 재고는 한 번만 준다', async () => {
    await renderSheet()
    await clickPay()

    await choose('닫기')
    expect(checkout()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(payButton()).toBeTruthy()

    await clickPay()

    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    const first: CreatedOrder = await createOrder.mock.results[0].value
    const second: CreatedOrder = await createOrder.mock.results[1].value
    expect(second.orderId).toBe(first.orderId)
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('결제창에서 인증에 실패하면 안내와 함께 주문서이고, 다시 누르면 같은 주문을 결제한다', async () => {
    await renderSheet()
    await clickPay()

    await choose('인증 실패')
    expect(checkout()).toBeNull()
    expect(alertBox().textContent).toContain('결제 인증에 실패했습니다.')

    await clickPay()
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('연달아 눌러도 처리하는 동안 주문 생성과 결제 시작이 한 번씩만 나간다', async () => {
    await renderSheet()

    await act(() => {
      const button = screen.getByRole('button', { name: '결제하기' })
      fireEvent.click(button)
      fireEvent.click(button)
      fireEvent.click(button)
    })
    await advance(0)

    expect(createOrder).toHaveBeenCalledTimes(1)
    expect(startPayment).toHaveBeenCalledTimes(1)
    expect(checkout()).toBeTruthy()
  })
})

describe('주문 생성의 결과를 모름', () => {
  it('응답을 못 받으면 결제창을 열지 않고 같은 키로 3초 간격으로 3번 다시 보내며, 그동안 결제하기가 막힌다', async () => {
    createOrder.mockRejectedValue(LOST())
    await renderSheet()
    await clickPay()

    expect(screen.getByRole('button', { name: '결제하기' }).hasAttribute('disabled')).toBe(true)
    await clickPay()
    await advance(9_000)

    expect(createOrder).toHaveBeenCalledTimes(4)
    expect(new Set(createOrder.mock.calls.map((call) => call[2])).size).toBe(1)
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')
    expect(checkout()).toBeNull()
    expect(startPayment).not.toHaveBeenCalled()

    await clickPay()
    expect(createOrder).toHaveBeenCalledTimes(5)
    expect(orderKeyOf(4)).toBe(orderKeyOf(0))
  })

  it('INTERNAL_ERROR를 받아도 같은 키로 다시 보낸다', async () => {
    createOrder.mockRejectedValueOnce(new OrderError('INTERNAL_ERROR'))
    await renderSheet()
    await clickPay()

    await advance(3_000)

    expect(createOrder).toHaveBeenCalledTimes(2)
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it('주문은 만들어졌지만 응답을 잃었으면 다시 보낸 주문 생성이 처음 주문을 돌려줘 그 주문을 결제하고 재고는 한 번만 준다', async () => {
    createThenLose()
    await renderSheet()
    await clickPay()
    expect(checkout()).toBeNull()

    await advance(3_000)

    expect(createOrder).toHaveBeenCalledTimes(2)
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('끝내 모른 뒤 다시 눌러 같은 키로 보내면 처음 주문을 결제한다', async () => {
    createThenLose()
    createOrder.mockRejectedValueOnce(LOST())
    createOrder.mockRejectedValueOnce(LOST())
    createOrder.mockRejectedValueOnce(LOST())
    await renderSheet()
    await clickPay()
    await advance(9_000)
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')

    await clickPay()

    expect(orderKeyOf(4)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('주문서를 떠나면 남은 재시도를 보내지 않는다', async () => {
    createOrder.mockRejectedValue(LOST())
    const { router } = await renderSheet()
    await clickPay()

    await act(async () => {
      await router.navigate('/')
    })
    await advance(30_000)

    expect(createOrder).toHaveBeenCalledTimes(1)
  })
})

describe('주문 생성의 거부', () => {
  it.each([
    ['INVALID_REQUEST', '요청을 처리할 수 없습니다.', null],
    ['ORDER_IDEMPOTENCY_KEY_CONFLICT', '주문하지 못했습니다. 다시 결제하기를 눌러 주세요.', null],
    ['ORDER_PRODUCT_NOT_ORDERABLE', '살 수 없는 상품이 있어 주문하지 못했습니다.', '상품 목록'],
    ['ORDER_OUT_OF_STOCK', '주문하려는 수량만큼 살 수 없는 상품이 있어 주문하지 못했습니다.', '상품 목록'],
  ])('%s를 받으면 안내가 보이고 결제창이 열리지 않는다', async (code, message, link) => {
    createOrder.mockRejectedValueOnce(new OrderError(code))
    await renderSheet()

    await clickPay()

    expect(alertBox().textContent).toContain(message)
    if (link) expect(within(alertBox()).getByRole('link', { name: link }).getAttribute('href')).toBe('/')
    expect(checkout()).toBeNull()
    expect(startPayment).not.toHaveBeenCalled()
    expect(payButton()).toBeTruthy()
  })

  it.each([
    ['ORDER_PRODUCT_NOT_ORDERABLE', '살 수 없는 상품이 있어 주문하지 못했습니다.'],
    ['ORDER_OUT_OF_STOCK', '주문하려는 수량만큼 살 수 없는 상품이 있어 주문하지 못했습니다.'],
  ])('장바구니에서 연 주문서가 %s를 받으면 안내의 링크가 상품 목록 대신 장바구니로 간다', async (code, message) => {
    createOrder.mockRejectedValueOnce(new OrderError(code))
    await renderSheet({ ...SHEET, orderSource: 'CART' })

    await clickPay()

    expect(alertBox().textContent).toContain(message)
    const links = within(alertBox()).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([['장바구니', '/cart']])
    expect(checkout()).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it('주문 멱등 키가 다른 주문에 쓰였다는 거부 뒤 다시 누르면 새 키로 보낸다', async () => {
    createOrder.mockRejectedValueOnce(new OrderError('ORDER_IDEMPOTENCY_KEY_CONFLICT'))
    await renderSheet()
    await clickPay()

    await clickPay()

    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it.each(['INVALID_REQUEST', 'ORDER_PRODUCT_NOT_ORDERABLE', 'ORDER_OUT_OF_STOCK'])(
    '%s 뒤 다시 누르면 같은 키로 보낸다',
    async (code) => {
      createOrder.mockRejectedValueOnce(new OrderError(code))
      await renderSheet()
      await clickPay()

      await clickPay()

      expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    },
  )

  it('다시 보낸 주문 생성이 결제 완료 주문을 돌려주면 이미 결제된 주문이라는 안내와 주문 내역 링크가 보이고 결제창이 열리지 않으며, 다시 누르면 새 키로 보낸다', async () => {
    createOrder.mockResolvedValueOnce({ orderId: 70, totalPrice: 58000, status: 'PAID' })
    await renderSheet()

    await clickPay()

    expect(alertBox().textContent).toContain('이미 결제된 주문입니다.')
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')
    expect(checkout()).toBeNull()
    expect(startPayment).not.toHaveBeenCalled()

    await clickPay()
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it('1분 기한이 지나 같은 키의 주문 생성이 취소된 주문을 돌려주면 더 결제할 수 없다는 안내가 보이고, 다시 누르면 새 키로 새 주문을 만들어 재고가 한 번 더 준다', async () => {
    await renderSheet()
    await selectMock('결제 기한', 'ONE_MINUTE')
    await clickPay()
    const first: CreatedOrder = await createOrder.mock.results[0].value
    await choose('닫기')
    expect(stockOf(1)).toBe(48)

    await advance(61_000)
    await clickPay()

    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(alertBox().textContent).toBe('이 주문은 더 결제할 수 없습니다. 다시 결제하기를 누르면 새로 주문합니다.')
    expect(checkout()).toBeNull()
    expect(stockOf(1)).toBe(50)

    await clickPay()

    expect(orderKeyOf(2)).not.toBe(orderKeyOf(0))
    const next: CreatedOrder = await createOrder.mock.results[2].value
    expect(next.orderId).not.toBe(first.orderId)
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('진행 중인 주문이 있다는 거부를 받으면 진행 중인 주문을 다시 조회해 그 주문을 보인다', async () => {
    getInProgressOrder.mockRejectedValueOnce(LOST())
    const { orderId } = await createMockOrder(
      BUYER,
      { items: [{ productId: 3, quantity: 1 }], expectedAmount: 79000, orderSource: 'DIRECT' },
      'earlier-key',
    )
    createOrder.mockClear()
    await renderSheet()
    expect(payButton()).toBeTruthy()

    await clickPay()

    expect(createOrder).toHaveBeenCalledTimes(1)
    expect(getInProgressOrder).toHaveBeenCalledTimes(2)
    expect(screen.getByText('결제하지 않은 주문이 있습니다.')).toBeTruthy()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(checkout()).toBeNull()
  })
})

describe('결제 시작의 결과', () => {
  it('결과를 모르면 결제 화면과 같은 안내가 보이고, 다시 누르면 같은 주문 멱등 키와 같은 결제 멱등 키로 보낸다', async () => {
    startPayment.mockRejectedValueOnce(LOST())
    startPayment.mockRejectedValueOnce(LOST())
    startPayment.mockRejectedValueOnce(LOST())
    startPayment.mockRejectedValueOnce(LOST())
    await renderSheet()
    await clickPay()
    await advance(9_000)

    expect(startPayment).toHaveBeenCalledTimes(4)
    expect(alertBox().textContent).toContain('결제를 시작했는지 확인하지 못했습니다.')
    expect(checkout()).toBeNull()

    await clickPay()

    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(paymentKeyOf(4)).toBe(paymentKeyOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it.each([
    ['계약에 없는 code', () => Promise.reject(new PaymentError('SOMETHING_NEW'))],
    ['다른 요청에만 있는 code', () => Promise.reject(new PaymentError('PAYMENT_PG_UNAVAILABLE'))],
    ['결제 번호가 없는 성공 응답', () => Promise.resolve<PaymentStart>({ paymentNumber: '', status: 'READY', amount: 58000 })],
    ['결제 금액이 양수가 아닌 성공 응답', () => Promise.resolve<PaymentStart>({ paymentNumber: 'pay_x', status: 'READY', amount: 0 })],
    [
      '계약의 상태값이 아닌 성공 응답',
      () => Promise.resolve({ paymentNumber: 'pay_x', status: 'DONE', amount: 58000 } as unknown as PaymentStart),
    ],
  ])('%s를 받으면 결제창을 열지 않고 같은 키로 3초 간격으로 3번 다시 보낸 뒤 안내하고, 다시 누르면 같은 주문 멱등 키와 같은 결제 멱등 키로 보낸다', async (_, respond) => {
    for (let i = 0; i < 4; i++) startPayment.mockImplementationOnce(respond)
    await renderSheet()
    await clickPay()
    expect(startPayment).toHaveBeenCalledTimes(1)
    await advance(2_999)
    expect(startPayment).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(startPayment).toHaveBeenCalledTimes(2)
    await advance(6_000)
    expect(startPayment).toHaveBeenCalledTimes(4)
    await advance(30_000)
    expect(startPayment).toHaveBeenCalledTimes(4)

    expect(checkout()).toBeNull()
    expect(alertBox().textContent).toContain('결제를 시작했는지 확인하지 못했습니다.')
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')

    await clickPay()

    expect(startPayment).toHaveBeenCalledTimes(5)
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(new Set([0, 1, 2, 3, 4].map(paymentKeyOf)).size).toBe(1)
    expect(checkout()).toBeTruthy()
  })

  it('결과를 모른 뒤 결제할 주문이 바뀌면 새 결제 멱등 키로 보낸다', async () => {
    startPayment.mockRejectedValue(LOST())
    await renderSheet()
    await clickPay()
    await advance(9_000)
    const first: CreatedOrder = await createOrder.mock.results[0].value
    createOrder.mockResolvedValueOnce({ orderId: first.orderId + 100, totalPrice: 58000, status: 'INIT' })

    await clickPay()

    expect(startPayment.mock.calls[4][1].orderId).toBe(first.orderId + 100)
    expect(paymentKeyOf(4)).not.toBe(paymentKeyOf(0))
  })

  it('이미 결제된 주문이라는 거부를 받으면 안내와 주문 내역 링크가 보이고, 다시 누르면 새 주문 멱등 키로 보낸다', async () => {
    startPayment.mockRejectedValueOnce(new PaymentError('ORDER_ALREADY_PAID'))
    await renderSheet()
    await clickPay()

    expect(alertBox().textContent).toContain('이미 결제된 주문입니다.')
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' })).toBeTruthy()
    expect(checkout()).toBeNull()
    expect(payButton()).toBeTruthy()

    await clickPay()
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
  })

  it('결제할 수 없는 주문이라는 거부를 받으면 다시 주문하기 없이 안내가 보이고, 다시 누르면 새 주문 멱등 키로 보낸다', async () => {
    startPayment.mockRejectedValueOnce(new PaymentError('ORDER_NOT_PAYABLE'))
    await renderSheet()
    await clickPay()

    expect(alertBox().textContent).toBe('이 주문은 더 결제할 수 없습니다. 다시 결제하기를 누르면 새로 주문합니다.')
    expect(within(alertBox()).queryByRole('link')).toBeNull()
    expect(checkout()).toBeNull()

    await clickPay()
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
  })
})

describe('mock 설정', () => {
  it('결제 기한은 1분·60분, 주문 결과는 정상·살 수 없는 상품·재고 부족·가격 바뀜이고 처음은 60분과 정상이다', async () => {
    await renderSheet()

    const deadline = screen.getByLabelText('결제 기한') as HTMLSelectElement
    const outcome = screen.getByLabelText('주문 결과') as HTMLSelectElement
    expect([...deadline.options].map((option) => option.text)).toEqual(['1분', '60분'])
    expect(deadline.selectedOptions[0].text).toBe('60분')
    expect([...outcome.options].map((option) => option.text)).toEqual(['정상', '살 수 없는 상품', '재고 부족', '가격 바뀜'])
    expect(outcome.selectedOptions[0].text).toBe('정상')
  })

  it('60분을 고르면 1분이 지나도 같은 주문을 결제할 수 있다', async () => {
    await renderSheet()
    await clickPay()
    await choose('닫기')

    await advance(61_000)
    await clickPay()

    const first: CreatedOrder = await createOrder.mock.results[0].value
    const second: CreatedOrder = await createOrder.mock.results[1].value
    expect(second).toEqual({ ...first, status: 'INIT' })
    expect(checkout()).toBeTruthy()
  })

  it.each([
    ['살 수 없는 상품', 'NOT_ORDERABLE', '살 수 없는 상품이 있어 주문하지 못했습니다.', 'STOPPED'],
    ['재고 부족', 'OUT_OF_STOCK', '주문하려는 수량만큼 살 수 없는 상품이 있어 주문하지 못했습니다.', 'SOLD_OUT'],
  ])('%s을 고르면 첫 상품이 바뀌어 거부되고 재고 수량은 그대로다', async (_, outcome, message, status) => {
    await renderSheet()
    await selectMock('주문 결과', outcome)

    await clickPay()

    expect(alertBox().textContent).toContain(message)
    expect(checkout()).toBeNull()
    expect(findMockProduct(1)?.status).toBe(status)
    expect(stockOf(1)).toBe(50)
  })

  it('가격 바뀜을 고르면 바뀐 가격과 합계가 보이고, 정상을 골라 다시 누르면 그 합계로 주문이 만들어진다', async () => {
    await renderSheet()
    await selectMock('주문 결과', 'AMOUNT_CHANGED')

    await clickPay()

    expect(alertBox().textContent).toContain('상품 금액이 바뀌었습니다. 바뀐 금액을 확인하고 다시 결제하기를 눌러 주세요.')
    expect(checkout()).toBeNull()
    expect(screen.getByText('30,000원 × 2')).toBeTruthy()
    expect(screen.getAllByText('60,000원')).toHaveLength(2)
    expect(stockOf(1)).toBe(50)

    await selectMock('주문 결과', 'NORMAL')
    await clickPay()

    expect(createOrder.mock.calls[1][1].expectedAmount).toBe(60000)
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    expect(within(checkout()!).getByText('60,000원')).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('진행 중인 주문이 있다는 거부를 받을 요청에서는 상품을 바꾸지 않는다', async () => {
    getInProgressOrder.mockRejectedValueOnce(LOST())
    await createMockOrder(
      BUYER,
      { items: [{ productId: 3, quantity: 1 }], expectedAmount: 79000, orderSource: 'DIRECT' },
      'earlier-key',
    )
    await renderSheet()
    await selectMock('주문 결과', 'AMOUNT_CHANGED')

    await clickPay()

    expect(findMockProduct(1)?.price).toBe(29000)
  })
})

describe('계약에 없는 값', () => {
  it.each([
    ['모양이 어긋난 주문 생성 응답', () => createOrder.mockResolvedValueOnce({ orderId: 'x' } as unknown as CreatedOrder)],
    [
      '계약에 없는 주문 상태',
      () => createOrder.mockResolvedValueOnce({ orderId: 7, totalPrice: 58000, status: 'RECEIVED' } as unknown as CreatedOrder),
    ],
    ['주문 생성에 없는 오류 code', () => createOrder.mockRejectedValueOnce(new OrderError('PAYMENT_NOT_FOUND'))],
  ])('%s를 받으면 오류 화면과 돌아갈 링크가 보이고 console에 남으며 결제창이 열리지 않는다', async (_, arrange) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    arrange()
    await renderSheet()

    await clickPay()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(consoleError).toHaveBeenCalled()
    expect(startPayment).not.toHaveBeenCalled()
    expect(checkout()).toBeNull()
  })

  it.each([
    ['요청과 다른 주문 번호의 포기 응답', () => abandonOrder.mockResolvedValueOnce({ orderId: 999, status: 'CANCELED' })],
    ['포기에 없는 오류 code', () => abandonOrder.mockRejectedValueOnce(new OrderError('ORDER_IN_PROGRESS'))],
  ])('%s를 받으면 오류 화면과 돌아갈 링크가 보이고 console에 남는다', async (_, arrange) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    arrange()
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(consoleError).toHaveBeenCalled()
  })

  it('진행 중인 주문이 있다는 거부 뒤 다시 조회의 응답 모양이 어긋나면 오류 화면이 보이고 결제창이 열리지 않는다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    createOrder.mockRejectedValueOnce(new OrderError('ORDER_IN_PROGRESS'))
    await renderSheet()
    getInProgressOrder.mockResolvedValue({ orderId: 7, orderSource: 'SHOP' } as unknown as InProgressOrder)

    await clickPay()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(checkout()).toBeNull()
  })

  it('주문서를 열 때 진행 중인 주문 조회의 응답 모양이 어긋나면 오류 화면이 보인다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getInProgressOrder.mockResolvedValueOnce({ orderId: 7 } as unknown as InProgressOrder)
    await renderSheet()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
  })
})

/** 다른 탭에서 먼저 만든 진행 중인 주문이다. */
const placeEarlierOrder = (items = [{ productId: 3, quantity: 1 }], expectedAmount = 79000) =>
  createMockOrder(BUYER, { items, expectedAmount, orderSource: 'DIRECT' }, 'earlier-key')

const unpaidNotice = () => screen.queryByText('결제하지 않은 주문이 있습니다.')
const pendingNotice = () => screen.queryByText('결제 결과를 확인하고 있는 주문이 있습니다.')
const continueLink = () => screen.queryByRole('link', { name: '이어서 하기' })
const restartButton = () => screen.queryByRole('button', { name: '새로 하기' })

const clickRestart = async () => {
  await act(() => {
    fireEvent.click(screen.getByRole('button', { name: '새로 하기' }))
  })
  await advance(0)
}

const statusOf = (orderId: number) => mockOrderStatus(findMockOrder(BUYER, orderId)!)

/** 포기는 받아들여 취소한 뒤 이 거부를 돌려준다. 그 뒤 조회에는 진행 중인 주문이 없다. */
const abandonThenReject = (code: string) => {
  const real = abandonOrder.getMockImplementation()!
  abandonOrder.mockImplementationOnce(async (...args) => {
    await real(...args)
    throw new OrderError(code)
  })
}

const PENDING_ORDER: InProgressOrder = {
  orderId: 7,
  totalPrice: 79000,
  orderSource: 'DIRECT',
  pendingPaymentNumber: 'pay_7',
  items: [{ productId: 3, productName: '와이드 데님 팬츠', unitPrice: 79000, quantity: 1 }],
}

describe('진행 중인 주문 안내', () => {
  it.each([
    ['같은 상품', [{ productId: 1, quantity: 1 }], 29000, '오버핏 코튼 티셔츠', '29,000원'],
    ['다른 상품', [{ productId: 3, quantity: 1 }], 79000, '와이드 데님 팬츠', '79,000원'],
  ])('%s의 진행 중인 주문이 있으면 열 때 그 주문의 품목·주문 금액과 이어서 하기·새로 하기가 보이고 결제하기는 없다', async (_, items, amount, name, price) => {
    const { orderId } = await placeEarlierOrder(items, amount)
    await renderSheet()

    expect(unpaidNotice()).toBeTruthy()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(screen.getByText(name)).toBeTruthy()
    expect(screen.getAllByText(price).length).toBeGreaterThan(0)
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
    expect(payButton()).toBeNull()
  })

  it('열고 나서 다른 곳에서 주문이 생겼으면 결제하기를 눌렀을 때 진행 중인 주문이 있다는 거부를 받고 그 주문과 이어서 하기·새로 하기가 보이며 재고가 더 줄지 않는다', async () => {
    await renderSheet()
    const { orderId } = await placeEarlierOrder()

    await clickPay()

    expect(unpaidNotice()).toBeTruthy()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
    expect(checkout()).toBeNull()
    expect(startPayment).not.toHaveBeenCalled()
    expect(stockOf(1)).toBe(50)
  })

  it('열 때 조회가 실패해도 주문서가 열리고, 진행 중인 주문이 있었으면 결제하기에서 그 주문과 이어서 하기·새로 하기가 보인다', async () => {
    getInProgressOrder.mockRejectedValueOnce(LOST())
    await placeEarlierOrder()
    await renderSheet()
    expect(payButton()).toBeTruthy()

    await clickPay()

    expect(unpaidNotice()).toBeTruthy()
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
  })

  it('진행 중인 주문이 있다는 거부 뒤 다시 조회해 없으면 다시 결제하기를 눌러 달라는 안내와 결제하기가 보이고 주문할 수 있다', async () => {
    createOrder.mockRejectedValueOnce(new OrderError('ORDER_IN_PROGRESS'))
    await renderSheet()

    await clickPay()

    expect(unpaidNotice()).toBeNull()
    expect(alertBox().textContent).toBe('다시 결제하기를 눌러 주세요.')
    await clickPay()
    expect(checkout()).toBeTruthy()
  })

  it('다시 조회가 실패하면 3초 간격으로 3번 다시 부르는 동안 확인 중이고 결제하기가 없으며, 그 뒤 주문서와 주문 상태를 불러오지 못했다는 안내가 보인다', async () => {
    createOrder.mockRejectedValueOnce(new OrderError('ORDER_IN_PROGRESS'))
    await renderSheet()
    getInProgressOrder.mockRejectedValue(LOST())

    await clickPay()
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    expect(payButton()).toBeNull()

    await advance(6_000)
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    expect(payButton()).toBeNull()

    await advance(3_000)
    expect(alertBox().textContent).toBe('주문 상태를 불러오지 못했습니다.')
    expect(payButton()).toBeTruthy()
  })

  it('결제창을 닫은 뒤 다시 불린 조회가 방금 만든 주문을 돌려줘도 안내 없이 주문서가 보인다', async () => {
    await renderSheet()
    await clickPay()

    await choose('닫기')
    await advance(10_000)

    expect(getInProgressOrder.mock.calls.length).toBeGreaterThan(1)
    expect(await getMockInProgressOrder(BUYER)).not.toBeNull()
    expect(unpaidNotice()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it('주문 생성의 결과를 끝내 모른 뒤 다시 불린 조회가 방금 보낸 주문을 돌려줘도 안내가 열리지 않는다', async () => {
    const real = createOrder.getMockImplementation()!
    createOrder.mockImplementation(async (...args) => {
      await real(...args)
      throw LOST()
    })
    await renderSheet()

    await clickPay()
    await advance(10_000)

    expect(getInProgressOrder.mock.calls.length).toBeGreaterThan(1)
    expect(await getMockInProgressOrder(BUYER)).not.toBeNull()
    expect(unpaidNotice()).toBeNull()
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
    expect(payButton()).toBeTruthy()
  })

  it('회원이 바뀌면 앞 회원의 진행 중인 주문 안내가 보이지 않는다', async () => {
    await placeEarlierOrder()
    await renderSheet()
    expect(unpaidNotice()).toBeTruthy()

    await act(() => {
      signIn('other@example.com')
    })
    await advance(0)

    expect(unpaidNotice()).toBeNull()
    expect(screen.queryByText('와이드 데님 팬츠')).toBeNull()
    expect(screen.getByText('주문할 상품이 없습니다.')).toBeTruthy()
  })
})

describe('결제하는 동안 상품 조회가 실패함', () => {
  const expectSheetKept = () => {
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    expect(screen.queryByText(LOAD_FAILED)).toBeNull()
    expect(screen.queryByText(PRODUCT_NOT_FOUND_TEXT)).toBeNull()
    expect(errorPage()).toBeNull()
  }

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it.each(PRODUCT_FAILURES)('주문 생성의 답을 기다리는 동안 %s 실패해도 주문서가 그대로이고 답이 오면 결제창이 열린다', async (_, answer) => {
    const real = createOrder.getMockImplementation()!
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    createOrder.mockImplementationOnce(async (...args) => {
      await held
      return real(...args)
    })
    await renderSheet()
    await clickPay()

    await refetchProductWith(answer)
    expectSheetKept()

    release()
    await advance(0)
    expect(checkout()).toBeTruthy()
    expectSheetKept()
  })

  it.each(PRODUCT_FAILURES)('결제 시작의 답을 기다리는 동안 %s 실패해도 주문서가 그대로이고 답이 오면 결제창이 열린다', async (_, answer) => {
    const real = startPayment.getMockImplementation()!
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    startPayment.mockImplementationOnce(async (...args) => {
      await held
      return real(...args)
    })
    await renderSheet()
    await clickPay()

    await refetchProductWith(answer)
    expectSheetKept()

    release()
    await advance(0)
    expect(checkout()).toBeTruthy()
    expectSheetKept()
  })

  it.each(PRODUCT_FAILURES)('결제창이 떠 있는 동안 %s 실패해도 결제창이 남고 인증을 마치면 결제 결과 화면으로 간다', async (_, answer) => {
    const { router } = await renderSheet()
    await clickPay()

    await refetchProductWith(answer)
    expect(within(checkout()!).getByText('58,000원')).toBeTruthy()
    expectSheetKept()

    await choose('완료')
    expect(router.state.location.pathname).toMatch(/^\/orders\/\d+\/payments\//)
    expect(screen.getByText('결제 결과 화면')).toBeTruthy()
  })

  it.each(PRODUCT_FAILURES)('결제 시작의 답을 기다리는 동안 %s 실패해도 이미 확인 중인 결제라는 답이 오면 결제 결과 화면으로 간다', async (_, answer) => {
    let release!: (started: PaymentStart) => void
    startPayment.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    const { router } = await renderSheet()
    await clickPay()
    await refetchProductWith(answer)

    release({ paymentNumber: 'pay_x', status: 'PENDING', amount: 58000 })
    await advance(0)

    expect(router.state.location.pathname).toMatch(/\/payments\/pay_x$/)
    expect(screen.getByText('결제 결과 화면')).toBeTruthy()
  })

  it.each([
    ['서버 오류로', SERVER_ERROR, LOAD_FAILED],
    ['없는 상품이라', PRODUCT_NOT_FOUND, PRODUCT_NOT_FOUND_TEXT],
    ['계약 밖의 응답이라', MALFORMED, '문제가 생겼습니다'],
  ])('%s 실패한 뒤 결제창을 닫으면 보일 안내가 없어 상품 조회의 실패만 보인다', async (_, answer, text) => {
    await renderSheet()
    await clickPay()
    await refetchProductWith(answer)

    await choose('닫기')

    expect(screen.getByText(text)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(reloadButton()).toBeNull()
    expect(payButton()).toBeNull()
  })
})

describe('주문이나 결제의 안내가 떠 있을 때 상품 조회가 실패함', () => {
  /** 주문 생성을 3번 다시 보내도 답을 받지 못한다. */
  const loseOrder = async () => {
    for (let i = 0; i < 4; i++) createOrder.mockRejectedValueOnce(LOST())
    await clickPay()
    await advance(9_000)
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
  }

  const expectFailureWithNotice = (notice: string, text: string) => {
    expect(alertBox().textContent).toContain(notice)
    expect(screen.getByText(text)).toBeTruthy()
    expect(reloadButton()).toHaveProperty('disabled', false)
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
    expect(errorPage()).toBeNull()
  }

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it.each(PRODUCT_FAILURES)('주문했는지 모른다는 안내에서 %s 실패해도 안내가 남고, 다시 불러와 합계가 그대로면 같은 주문 멱등 키로 보낸다', async (_, answer, text) => {
    await renderSheet()
    await loseOrder()

    await refetchProductWith(answer)
    expectFailureWithNotice('주문했는지 확인하지 못했습니다.', text)
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')

    const release = holdProduct()
    await clickReload()
    expect(reloadButton()).toHaveProperty('disabled', true)
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
    expect(payButton()).toBeNull()

    await release(shirtOf(29_000))
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
    expect(reloadButton()).toBeNull()

    await clickPay()
    expect(orderKeyOf(4)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it('다시 불러와 합계가 바뀌었으면 바뀐 합계와 새 주문 멱등 키로 보낸다', async () => {
    await renderSheet()
    await loseOrder()
    await refetchProductWith(SERVER_ERROR)

    handleWith(PRODUCT, async () => shirtOf(30_000))
    await clickReload()
    expect(screen.getByText('30,000원 × 2')).toBeTruthy()

    await clickPay()
    expect(createOrder.mock.calls[4][1].expectedAmount).toBe(60_000)
    expect(orderKeyOf(4)).not.toBe(orderKeyOf(0))
  })

  it('다시 불러오기가 또 실패하면 안내와 다시 불러오기가 그대로 남는다', async () => {
    await renderSheet()
    await loseOrder()
    await refetchProductWith(SERVER_ERROR)

    await clickReload()
    await advance(9_000)

    expectFailureWithNotice('주문했는지 확인하지 못했습니다.', LOAD_FAILED)
  })

  it.each(PRODUCT_FAILURES)('결제를 시작했는지 모른다는 안내에서 %s 실패해도 안내와 주문 내역 링크가 남는다', async (_, answer, text) => {
    for (let i = 0; i < 4; i++) startPayment.mockRejectedValueOnce(LOST())
    await renderSheet()
    await clickPay()
    await advance(9_000)

    await refetchProductWith(answer)

    expectFailureWithNotice('결제를 시작했는지 확인하지 못했습니다.', text)
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')
  })

  it.each(PRODUCT_FAILURES)('결제창이 떠 있는 동안 %s 실패한 뒤 인증에 실패하면 그 안내가 함께 보인다', async (_, answer, text) => {
    await renderSheet()
    await clickPay()
    await refetchProductWith(answer)

    await choose('인증 실패')

    expectFailureWithNotice('결제 인증에 실패했습니다.', text)
  })

  it.each(PRODUCT_FAILURES)('금액이 바뀌었다는 거부 뒤 바뀐 가격의 조회가 %s 실패해도 그 안내가 남고 결제하기가 없다', async (_, answer, text) => {
    createOrder.mockRejectedValueOnce(new OrderError('ORDER_AMOUNT_CHANGED'))
    await renderSheet()
    handleWith(PRODUCT, async () => answer)

    await clickPay()
    await advance(9_000)

    expectFailureWithNotice('상품 금액이 바뀌었습니다.', text)
  })
})

describe('상품을 받지 못한 채 안내가 생김', () => {
  const NOTICE = '이미 결제된 주문입니다. 새로 주문할 수 있습니다.'

  const expectLoadingWithNotice = () => {
    expect(alertBox().textContent).toBe(NOTICE)
    expect(spinner()).toBeTruthy()
    expect(reloadButton()).toBeNull()
    expect(payButton()).toBeNull()
  }

  /** 새로 하기가 거부돼 안내가 뜬다. */
  const openWithNotice = async () => {
    abandonThenReject('ORDER_ALREADY_PAID')
    await placeEarlierOrder()
    await renderSheet()
    await clickRestart()
  }

  it('첫 조회의 답이 오지 않았으면 안내와 불러오는 중이 함께 보이고, 답이 오면 안내와 결제하기가 보인다', async () => {
    const release = holdProduct()
    await openWithNotice()
    expectLoadingWithNotice()

    await release(shirtOf(29_000))

    expect(alertBox().textContent).toBe(NOTICE)
    expect(spinner()).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it.each(PRODUCT_FAILURES)('첫 조회가 %s 실패한 뒤 다시 불러오기를 누르면 안내와 불러오는 중이 함께 보인다', async (_, answer, text) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(PRODUCT, async () => answer)
    await openWithNotice()
    await advance(9_000)
    expect(alertBox().textContent).toBe(NOTICE)
    expect(screen.getByText(text)).toBeTruthy()

    const release = holdProduct()
    await clickReload()
    expectLoadingWithNotice()

    await release(shirtOf(29_000))
    expect(alertBox().textContent).toBe(NOTICE)
    expect(payButton()).toBeTruthy()
  })
})

describe('진행 중인 주문 안내가 떠 있을 때 상품 조회가 계약 밖의 응답을 받음', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(PRODUCT, async () => MALFORMED)
  })

  it('이어서 하기로 그 주문의 결제 화면에 갈 수 있다', async () => {
    const { orderId } = await placeEarlierOrder()
    const { router } = await renderSheet()
    expect(unpaidNotice()).toBeTruthy()

    await act(() => {
      fireEvent.click(continueLink()!)
    })
    await advance(0)

    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payment`)
    expect(screen.getByText('와이드 데님 팬츠')).toBeTruthy()
  })

  it('새로 하기를 처리하는 동안에도 안내가 남고, 끝나면 상품을 다시 받아 새로 주문할 수 있다', async () => {
    abandonOrder.mockRejectedValueOnce(LOST())
    const { orderId } = await placeEarlierOrder()
    await renderSheet()

    await clickRestart()
    await returnToTab()
    expect(errorPage()).toBeNull()
    expect(unpaidNotice()).toBeTruthy()

    handleWith(PRODUCT, async () => shirtOf(29_000))
    await advance(3_000)

    expect(statusOf(orderId)).toBe('CANCELED')
    expect(unpaidNotice()).toBeNull()
    await clickPay()
    expect(checkout()).toBeTruthy()
  })
})

describe('이어서 하기', () => {
  it('누르면 결제 화면에 그 주문의 품목과 처음 주문 금액이 보이고, 결제하면 그 주문이 결제되며 재고가 더 줄지 않는다', async () => {
    const { orderId } = await placeEarlierOrder()
    createOrder.mockClear()
    changeMockProduct(3, { price: 99000 })
    const { router } = await renderSheet(SHEET, PAYING_ROUTES)

    await act(() => {
      fireEvent.click(continueLink()!)
    })
    await advance(0)

    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payment`)
    expect(screen.getByText('와이드 데님 팬츠')).toBeTruthy()
    expect(screen.getAllByText('79,000원').length).toBeGreaterThan(0)
    expect(screen.queryByText('99,000원')).toBeNull()

    await clickPay()
    expect(within(checkout()!).getByText('79,000원')).toBeTruthy()
    await choose('완료')
    await advance(1_000)

    expect(statusOf(orderId)).toBe('PAID')
    expect(createOrder).not.toHaveBeenCalled()
    expect(stockOf(3)).toBe(39)
  })

  it('새 탭으로 열면 이 화면이 그대로이고 새로 하기를 누를 수 있다', async () => {
    const { orderId } = await placeEarlierOrder()
    abandonOrder.mockClear()
    const { router } = await renderSheet()

    await act(() => {
      fireEvent.click(continueLink()!, { metaKey: true })
    })
    await advance(0)
    expect(router.state.location.pathname).toBe(SHEET_PATH)

    await act(() => {
      fireEvent.click(screen.getByRole('button', { name: '새로 하기' }))
    })
    await advance(0)

    expect(abandonOrder).toHaveBeenCalledWith(BUYER, orderId)
  })

  it('연달아 눌러도 결제 화면으로 한 번만 가 뒤로 가기는 주문서로 돌아온다', async () => {
    const { orderId } = await placeEarlierOrder()
    const { router } = await renderSheet()

    await act(() => {
      const link = continueLink()!
      fireEvent.click(link)
      fireEvent.click(link)
    })
    await advance(0)
    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payment`)

    await go(router, -1)
    await advance(0)
    expect(router.state.location.pathname).toBe(SHEET_PATH)
  })
})

describe('새로 하기', () => {
  it('앞 주문이 마지막 재고를 가졌어도 누르면 앞 주문이 취소되고 곧바로 재고가 돌아오며, 결제하기를 누르면 새 주문 멱등 키로 새 주문이 만들어진다', async () => {
    changeMockProduct(1, { stockQuantity: 2 })
    getInProgressOrder.mockRejectedValueOnce(LOST())
    const { orderId } = await placeEarlierOrder([{ productId: 1, quantity: 2 }], 58000)
    expect(stockOf(1)).toBe(0)
    createOrder.mockClear()
    await renderSheet()
    await clickPay()
    expect(unpaidNotice()).toBeTruthy()

    await clickRestart()

    expect(abandonOrder).toHaveBeenCalledWith(BUYER, orderId)
    expect(statusOf(orderId)).toBe('CANCELED')
    expect(stockOf(1)).toBe(2)
    expect(unpaidNotice()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(payButton()).toBeTruthy()

    await clickPay()

    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    const created: CreatedOrder = await createOrder.mock.results[1].value
    expect(created.orderId).not.toBe(orderId)
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(0)
  })

  it('연달아 눌러도 포기는 한 번만 나가고 처리하는 동안 두 동작이 막힌다', async () => {
    abandonOrder.mockRejectedValueOnce(LOST())
    await placeEarlierOrder()
    const { router } = await renderSheet()

    await act(() => {
      const button = restartButton()!
      fireEvent.click(button)
      fireEvent.click(button)
      fireEvent.click(continueLink()!)
    })
    await advance(0)

    expect(abandonOrder).toHaveBeenCalledTimes(1)
    expect(restartButton()!.hasAttribute('disabled')).toBe(true)
    expect(continueLink()!.getAttribute('aria-disabled')).toBe('true')
    expect(router.state.location.pathname).toBe(SHEET_PATH)
  })

  it('늦게 온 조회가 포기한 주문을 돌려줘도 안내를 다시 열지 않는다', async () => {
    const { orderId } = await placeEarlierOrder()
    await renderSheet()
    const stale = await getMockInProgressOrder(BUYER)
    getInProgressOrder.mockResolvedValue(stale)

    await clickRestart()

    expect(statusOf(orderId)).toBe('CANCELED')
    expect(unpaidNotice()).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it('요청이 잘못됐다는 거부를 받으면 안내 안에 요청을 처리할 수 없다는 안내가 보이고 다시 고를 수 있다', async () => {
    abandonOrder.mockRejectedValueOnce(new OrderError('INVALID_REQUEST'))
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(unpaidNotice()).toBeTruthy()
    expect(alertBox().textContent).toBe('요청을 처리할 수 없습니다.')
    expect(restartButton()!.hasAttribute('disabled')).toBe(false)
  })

  it('주문을 찾을 수 없다는 거부를 받으면 그 안내와 함께 다시 조회한 결과가 보인다', async () => {
    abandonThenReject('ORDER_NOT_FOUND')
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(alertBox().textContent).toBe('주문을 찾을 수 없습니다.')
    expect(unpaidNotice()).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it('이미 결제된 주문이라는 거부를 받으면 안내를 닫고 주문서와 그 안내가 보이며 새로 주문할 수 있다', async () => {
    abandonThenReject('ORDER_ALREADY_PAID')
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(unpaidNotice()).toBeNull()
    expect(alertBox().textContent).toBe('이미 결제된 주문입니다. 새로 주문할 수 있습니다.')
    await clickPay()
    expect(checkout()).toBeTruthy()
  })

  it('결제 결과를 확인하고 있다는 거부 뒤 다시 조회해 없으면 결제하기가 보이고 주문할 수 있다', async () => {
    abandonThenReject('PAYMENT_RESULT_PENDING')
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(unpaidNotice()).toBeNull()
    expect(alertBox().textContent).toBe('다시 결제하기를 눌러 주세요.')
    await clickPay()
    expect(checkout()).toBeTruthy()
  })

  it('결제 결과를 확인하고 있다는 거부 뒤 다시 조회해 확인 중이면 새로 하기 없이 결제 결과 보기가 보인다', async () => {
    abandonOrder.mockRejectedValueOnce(new OrderError('PAYMENT_RESULT_PENDING'))
    await placeEarlierOrder()
    await renderSheet()
    getInProgressOrder.mockResolvedValue(PENDING_ORDER)

    await clickRestart()

    expect(pendingNotice()).toBeTruthy()
    expect(restartButton()).toBeNull()
    expect(screen.getByRole('link', { name: '결제 결과 보기' })).toBeTruthy()
  })

  it('응답을 못 받으면 3초 간격으로 3번 다시 보내는 동안 막히고, 그래도 모르면 취소했는지 확인하지 못했다는 안내와 다시 조회한 결과가 보인다', async () => {
    abandonOrder.mockRejectedValue(LOST())
    const { orderId } = await placeEarlierOrder()
    await renderSheet()

    await clickRestart()
    await advance(6_000)
    expect(abandonOrder).toHaveBeenCalledTimes(3)
    expect(restartButton()!.hasAttribute('disabled')).toBe(true)

    await advance(3_000)

    expect(abandonOrder).toHaveBeenCalledTimes(4)
    expect(abandonOrder.mock.calls.every(([, id]) => id === orderId)).toBe(true)
    expect(alertBox().textContent).toBe('주문을 취소했는지 확인하지 못했습니다.')
    expect(unpaidNotice()).toBeTruthy()
    expect(restartButton()!.hasAttribute('disabled')).toBe(false)
  })

  it('포기 뒤 다시 조회가 실패하면 3번 다시 부르는 동안 확인 중이고, 그 뒤 주문서와 주문 상태를 불러오지 못했다는 안내가 보인다', async () => {
    await placeEarlierOrder()
    await renderSheet()
    getInProgressOrder.mockRejectedValue(LOST())

    await clickRestart()
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    await advance(6_000)
    expect(payButton()).toBeNull()

    await advance(3_000)
    expect(alertBox().textContent).toBe('주문 상태를 불러오지 못했습니다.')
    expect(payButton()).toBeTruthy()
  })
})

describe('결제를 확인 중인 주문', () => {
  it('열 때 확인 중인 주문이 있으면 새로 하기 없이 그 결제의 결제 결과 보기가 보이고, 결과가 확정돼 다시 열면 이어서 하기·새로 하기가 보인다', async () => {
    getInProgressOrder.mockResolvedValueOnce(PENDING_ORDER)
    const { unmount } = await renderSheet()

    expect(pendingNotice()).toBeTruthy()
    expect(screen.getByText('와이드 데님 팬츠')).toBeTruthy()
    expect(restartButton()).toBeNull()
    expect(continueLink()).toBeNull()
    expect(screen.getByRole('link', { name: '결제 결과 보기' }).getAttribute('href')).toBe('/orders/7/payments/pay_7')
    expect(payButton()).toBeNull()

    unmount()
    getInProgressOrder.mockResolvedValueOnce({ ...PENDING_ORDER, pendingPaymentNumber: undefined })
    await renderSheet()

    expect(unpaidNotice()).toBeTruthy()
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
  })

  it('결제하기에서 진행 중인 주문이 있다는 거부를 받고 다시 조회해 확인 중이면 새로 하기 없이 결제 결과 보기가 보인다', async () => {
    createOrder.mockRejectedValueOnce(new OrderError('ORDER_IN_PROGRESS'))
    getInProgressOrder.mockResolvedValueOnce(null)
    await renderSheet()
    getInProgressOrder.mockResolvedValue(PENDING_ORDER)

    await clickPay()

    expect(pendingNotice()).toBeTruthy()
    expect(restartButton()).toBeNull()
    expect(screen.getByRole('link', { name: '결제 결과 보기' })).toBeTruthy()
  })
})

describe('상품 상세에서 연 주문서', () => {
  async function openFromProductDetail() {
    const rendered = renderApp('/products/1')
    await advance(0)
    await act(() => {
      fireEvent.click(screen.getByRole('button', { name: '수량 늘리기' }))
    })
    await act(() => {
      fireEvent.click(screen.getByRole('button', { name: '주문하기' }))
    })
    await advance(0)
    return rendered
  }

  it('주문을 만들지 않고 고른 상품·수량과 주문 경로 DIRECT를 state에 담아 주문서를 연다', async () => {
    const { router } = await openFromProductDetail()

    expect(router.state.location.pathname).toBe(SHEET_PATH)
    expect(router.state.location.search).toBe('')
    expect(router.state.location.state).toEqual(SHEET)
    expect(createOrder).not.toHaveBeenCalled()
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    expect(payButton()).toBeTruthy()
  })

  it('새로고침·뒤로 가기·앞으로 가기로 돌아온 주문서는 같은 내용과 DIRECT로 새 키를 쓰고, 같은 화면에서 다시 누르면 같은 키다', async () => {
    createOrder.mockRejectedValue(new OrderError('ORDER_OUT_OF_STOCK'))
    const { router, unmount } = await openFromProductDetail()
    await clickPay()
    await clickPay()
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))

    await go(router, -1)
    await advance(0)
    expect(router.state.location.pathname).toBe('/products/1')
    await go(router, 1)
    await advance(0)
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    await clickPay()
    expect(orderKeyOf(2)).not.toBe(orderKeyOf(0))

    const { location } = router.state
    unmount()
    renderApp(location)
    await advance(0)
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    await clickPay()
    expect(orderKeyOf(3)).not.toBe(orderKeyOf(2))

    for (const [, body] of createOrder.mock.calls) {
      expect(body).toEqual({ items: [{ productId: 1, quantity: 2 }], expectedAmount: 58000, orderSource: 'DIRECT' })
    }
  })

  it('주문서에서 결제하면 결제창에 그 주문의 금액이 보인다', async () => {
    changeMockProduct(1, { stockQuantity: 5 })
    await openFromProductDetail()

    await clickPay()

    expect(within(checkout()!).getByText('58,000원')).toBeTruthy()
    expect(stockOf(1)).toBe(3)
  })
})

describe('다시 주문하기', () => {
  it('주문서에서 결제한 주문이 결제 결과 화면에서 결제할 수 없게 되면 다시 주문하기로 같은 상품·수량·주문 경로의 주문서를 열어 새 주문을 만든다', async () => {
    const { router } = await renderSheet(SHEET, PAYING_ROUTES)
    await clickPay()
    const first: CreatedOrder = await createOrder.mock.results[0].value

    await choose('주문 만료')
    expect(screen.getByText('이 주문은 더 결제할 수 없습니다. 상품을 다시 주문해 주세요.')).toBeTruthy()
    expect(stockOf(1)).toBe(50)

    await act(() => {
      fireEvent.click(screen.getByRole('link', { name: '다시 주문하기' }))
    })
    await advance(0)
    expect(router.state.location.pathname).toBe(SHEET_PATH)
    expect(router.state.location.state).toEqual(SHEET)
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()

    await clickPay()
    expect(createOrder).toHaveBeenCalledTimes(2)
    expect(createOrder.mock.calls[1][1]).toEqual({
      items: [{ productId: 1, quantity: 2 }],
      expectedAmount: 58000,
      orderSource: 'DIRECT',
    })
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    const second: CreatedOrder = await createOrder.mock.results[1].value
    expect(second.orderId).not.toBe(first.orderId)
    expect(stockOf(1)).toBe(48)
  })
})
