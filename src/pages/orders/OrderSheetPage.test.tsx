import { act, fireEvent, screen, within } from '@testing-library/react'
import { notifyManager, type QueryClient } from '@tanstack/react-query'
import { type InitialEntry, type RouteObject } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderError, type CreatedOrder, type InProgressOrder } from '../../api/orders'
import { PaymentError } from '../../api/payments'
import { createMockOrder, getMockInProgressOrder, resetMockOrders } from '../../mocks/orders'
import { startMockPayment } from '../../mocks/payments'
import { changeMockProduct, findMockProduct, getMockProduct, resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { useAuthStore } from '../../store/authStore'
import { renderWithProviders } from '../../test/render'
import ErrorPage from '../ErrorPage'
import ProductDetailPage from '../products/ProductDetailPage'
import OrderSheetPage from './OrderSheetPage'

// 기본은 mock 그대로 돌고, 테스트마다 응답을 바꾸거나 불린 횟수와 인자를 본다.
vi.mock('../../mocks/orders', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/orders')>()
  return {
    ...actual,
    createMockOrder: vi.fn(actual.createMockOrder),
    getMockInProgressOrder: vi.fn(actual.getMockInProgressOrder),
  }
})

vi.mock('../../mocks/payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/payments')>()
  return { ...actual, startMockPayment: vi.fn(actual.startMockPayment) }
})

vi.mock('../../mocks/products', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/products')>()
  return { ...actual, getMockProduct: vi.fn(actual.getMockProduct) }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const createOrder = vi.mocked(createMockOrder)
const getInProgressOrder = vi.mocked(getMockInProgressOrder)
const startPayment = vi.mocked(startMockPayment)
const getProduct = vi.mocked(getMockProduct)

const BUYER = 'buyer@example.com'
const SHEET_PATH = '/order-sheet'
/** 오버핏 코튼 티셔츠, 29,000원, 재고 50 */
const SHEET = { items: [{ productId: 1, quantity: 2 }], orderSource: 'DIRECT' }
const LOST = () => new Error('응답을 받지 못했습니다')

const signIn = (email: string | null) =>
  useAuthStore.setState({ user: email === null ? null : { email, role: 'USER' } })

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
      { path: '/orders/:orderId/payments/:paymentNumber', element: <p>결제 결과 화면</p> },
      { path: '/orders', element: <p>주문 내역 화면</p> },
      { path: '/login', element: <p>로그인 화면</p> },
      { path: '/', element: <p>상품 목록 화면</p> },
    ],
  },
]

/** 새로고침과 다른 탭은 `queryClient`를 생략해 새로 만든다. */
const renderApp = (route: InitialEntry, queryClient?: QueryClient) =>
  renderWithProviders(<p>쓰지 않는 화면</p>, { route, path: '/unused', routes: ROUTES, queryClient })

async function renderSheet(state: unknown = SHEET) {
  const rendered = renderApp({ pathname: SHEET_PATH, state })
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
  for (const mock of [createOrder, getInProgressOrder, startPayment, getProduct]) mock.mockReset()
  signIn(BUYER)
})

afterEach(() => {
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
    ['상품이 비었으면', { items: [], orderSource: 'DIRECT' }],
    ['같은 상품이 두 줄이면', { items: [{ productId: 1, quantity: 1 }, { productId: 1, quantity: 2 }], orderSource: 'DIRECT' }],
    ['수량이 0이면', { items: [{ productId: 1, quantity: 0 }], orderSource: 'DIRECT' }],
    ['수량이 100이면', { items: [{ productId: 1, quantity: 100 }], orderSource: 'DIRECT' }],
    ['수량이 정수가 아니면', { items: [{ productId: 1, quantity: 1.5 }], orderSource: 'DIRECT' }],
    ['상품 번호가 양의 정수가 아니면', { items: [{ productId: '1', quantity: 1 }], orderSource: 'DIRECT' }],
    ['주문 경로가 계약에 없으면', { items: [{ productId: 1, quantity: 1 }], orderSource: 'SHOP' }],
  ])('%s 주문할 상품이 없다는 안내와 상품 목록 링크가 보이고 결제하기가 없다', async (_, state) => {
    await renderSheet(state)

    expect(screen.getByText('주문할 상품이 없습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
    expect(getInProgressOrder).not.toHaveBeenCalled()
  })

  it('로그인하지 않고 열면 로그인 화면으로 가고 요청이 나가지 않는다', async () => {
    signIn(null)
    const { router } = await renderSheet()
    await advance(10_000)

    expect(router.state.location.pathname).toBe('/login')
    expect(getInProgressOrder).not.toHaveBeenCalled()
    expect(getProduct).not.toHaveBeenCalled()
  })

  it('없는 상품이면 찾을 수 없다는 안내와 상품 목록 링크가 보이고 결제하기가 없다', async () => {
    await renderSheet({ items: [{ productId: 999, quantity: 1 }], orderSource: 'DIRECT' })
    await advance(10_000)

    expect(screen.getByText('상품을 찾을 수 없습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
  })

  it('상품 조회가 3초 간격으로 3번 다시 불러도 실패하면 불러오지 못했다는 안내가 보이고 결제하기가 없다', async () => {
    getProduct.mockRejectedValue(LOST())
    await renderSheet()
    expect(getProduct).toHaveBeenCalledTimes(1)

    await advance(6_000)
    expect(screen.queryByText('상품을 불러오지 못했습니다.')).toBeNull()
    expect(payButton()).toBeNull()

    await advance(3_000)
    expect(getProduct).toHaveBeenCalledTimes(4)
    expect(screen.getByText('상품을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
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

  it('결제창에서 인증을 마치면 그 결제의 결제 결과 화면으로 간다', async () => {
    const { router } = await renderSheet()
    await clickPay()
    const created: CreatedOrder = await createOrder.mock.results[0].value

    await choose('완료')

    expect(router.state.location.pathname).toMatch(new RegExp(`^/orders/${created.orderId}/payments/`))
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

  it('주문서를 열 때 진행 중인 주문 조회의 응답 모양이 어긋나면 오류 화면이 보인다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getInProgressOrder.mockResolvedValueOnce({ orderId: 7 } as unknown as InProgressOrder)
    await renderSheet()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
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
