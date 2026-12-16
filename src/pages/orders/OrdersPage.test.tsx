import { act, fireEvent, screen, within } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { type RouteObject } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderError, type OrderHistoryEntry, type OrderHistoryPage } from '../../api/orders'
import { createMockOrder, getMockOrderHistory, resetMockOrders } from '../../mocks/orders'
import { approveMockPayment, createMockPaymentKey, startMockPayment } from '../../mocks/payments'
import { findMockProduct, resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { useAuthStore } from '../../store/authStore'
import { renderWithProviders } from '../../test/render'
import ErrorPage from '../ErrorPage'
import OrdersPage from './OrdersPage'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

// 기본은 mock 그대로 돌고, 테스트마다 응답을 바꾸거나 불린 인자를 본다.
vi.mock('../../mocks/orders', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/orders')>()
  return { ...actual, getMockOrderHistory: vi.fn(actual.getMockOrderHistory) }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getOrders = vi.mocked(getMockOrderHistory)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const LOST = () => new Error('응답을 받지 못했습니다')

const signIn = (email: string) => useAuthStore.setState({ user: { email, role: 'USER' } })

const stockOf = (productId: number) => findMockProduct(productId)?.stockQuantity

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const ROUTES: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      { element: <PrivateRoute />, children: [{ path: '/orders', element: <OrdersPage /> }] },
      { path: '/orders/:orderId', element: <p>주문 상세 화면</p> },
      { path: '/', element: <p>상품 목록 화면</p> },
    ],
  },
]

async function renderOrders() {
  const rendered = renderWithProviders(<p>쓰지 않는 화면</p>, { route: '/orders', path: '/unused', routes: ROUTES })
  await advance(0)
  return rendered
}

/** 이 기기의 시간대로 2026.11.18 10:05에 주문한 것이다. */
const ORDERED_AT = new Date(2026, 10, 18, 10, 5).toISOString()

const entry = (orderId: number, change: Partial<OrderHistoryEntry> = {}): OrderHistoryEntry => ({
  orderId,
  orderedAt: ORDERED_AT,
  totalPrice: 58000,
  productName: `상품 ${orderId}`,
  itemCount: 1,
  historyStatus: 'PAID',
  cancelRefund: null,
  rejectedRefund: null,
  ...change,
})

const page = (orders: OrderHistoryEntry[], nextCursor: number | null = null): OrderHistoryPage => ({ orders, nextCursor })

/** 네 구분과 두 환불을 모두 담은 한 쪽이다. */
const ALL_STATUSES = page([
  entry(15, { historyStatus: 'PENDING', productName: '확인 중 상품' }),
  entry(14, {
    historyStatus: 'PAID',
    productName: '결제 완료 상품',
    itemCount: 3,
    totalPrice: 139000,
    cancelRefund: { amount: 29000, status: 'SUCCEEDED' },
    rejectedRefund: { amount: 139000, status: 'SUCCEEDED' },
  }),
  entry(13, {
    historyStatus: 'CANCELED',
    productName: '전부 취소 상품',
    totalPrice: 79000,
    cancelRefund: { amount: 79000, status: 'PENDING' },
  }),
  entry(12, {
    historyStatus: 'REJECTED',
    productName: '결제 불성립 상품',
    totalPrice: 45000,
    rejectedRefund: { amount: 45000, status: 'PENDING' },
  }),
])

const cardOf = (productName: string) => screen.getByText(productName).closest('article') as HTMLElement
const cancelButtons = () => screen.queryAllByRole('button', { name: '주문 취소' })
const reloadButton = () => screen.queryByRole('button', { name: '다시 불러오기' })
const moreButton = () => screen.queryByRole('button', { name: '더 보기' })

const click = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element)
    await vi.advanceTimersByTimeAsync(0)
  })

/** 결제한 레더 첼시 부츠 1개, 139,000원의 주문이다. */
async function payForBoots(email: string) {
  const { orderId } = await createMockOrder(
    email,
    { items: [{ productId: 8, quantity: 1 }], expectedAmount: 139000, orderSource: 'DIRECT' },
    'order-key',
  )
  const start = await startMockPayment(email, { orderId, provider: 'TOSSPAYMENTS' }, 'payment-key')
  await approveMockPayment(email, start.paymentNumber, { paymentKey: createMockPaymentKey('SUCCEEDED'), amount: start.amount })
}

beforeEach(() => {
  resetMockOrders()
  resetMockProducts()
  getOrders.mockReset()
  signIn(BUYER)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('주문 있음', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('결제 완료인 주문의 구분, 주문한 때, 상품 이름과 나머지 품목 수, 주문 금액이 보인다', async () => {
    getOrders.mockResolvedValue(ALL_STATUSES)
    await renderOrders()

    const card = within(cardOf('결제 완료 상품'))
    expect(card.getByText('결제 완료')).toBeTruthy()
    expect(card.getByText('2026.11.18 10:05')).toBeTruthy()
    expect(card.getByText('외 2건')).toBeTruthy()
    expect(card.getByText('139,000원')).toBeTruthy()
    expect(within(cardOf('전부 취소 상품')).queryByText(/외 \d+건/)).toBeNull()
  })

  it('네 구분이 저마다의 배지로 보인다', async () => {
    getOrders.mockResolvedValue(ALL_STATUSES)
    await renderOrders()

    expect(within(cardOf('확인 중 상품')).getByText('확인 중')).toBeTruthy()
    expect(within(cardOf('전부 취소 상품')).getByText('전부 취소')).toBeTruthy()
    expect(within(cardOf('결제 불성립 상품')).getByText('결제 불성립')).toBeTruthy()
  })

  it('전부 취소인 주문은 취소 환불이, 불성립 환불이 있는 주문은 구분과 상관없이 그 금액과 상태가 보인다', async () => {
    getOrders.mockResolvedValue(ALL_STATUSES)
    await renderOrders()

    expect(within(cardOf('전부 취소 상품')).getByText('취소 환불 79,000원 · 환불 진행 중')).toBeTruthy()
    expect(within(cardOf('결제 불성립 상품')).getByText('불성립 환불 45,000원 · 환불 진행 중')).toBeTruthy()
    const paid = within(cardOf('결제 완료 상품'))
    expect(paid.getByText('불성립 환불 139,000원 · 환불 완료')).toBeTruthy()
    // 결제 완료인 주문의 일부 취소 환불은 주문 상세에서만 보인다.
    expect(paid.queryByText(/취소 환불/)).toBeNull()
  })

  it('확인 중인 주문과 결제 불성립인 주문에 그 구분의 안내가 보인다', async () => {
    getOrders.mockResolvedValue(ALL_STATUSES)
    await renderOrders()

    expect(within(cardOf('확인 중 상품')).getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()
    expect(
      within(cardOf('결제 불성립 상품')).getByText('결제가 성립하지 않았습니다. 빠져나간 금액은 돌려드립니다.'),
    ).toBeTruthy()
    expect(screen.getAllByText(/결제 결과를 확인하고 있습니다|결제가 성립하지 않았습니다/)).toHaveLength(2)
  })

  it('결제 완료인 주문에만 주문 취소가 있고, 어느 구분에도 결제·다시 주문·결제 결과로 가는 링크가 없다', async () => {
    getOrders.mockResolvedValue(ALL_STATUSES)
    await renderOrders()

    expect(cancelButtons()).toHaveLength(1)
    expect(within(cardOf('결제 완료 상품')).getByRole('button', { name: '주문 취소' })).toBeTruthy()
    const hrefs = within(screen.getByRole('main'))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
    expect(hrefs).toEqual(['/orders/15', '/orders/14', '/orders/13', '/orders/12'])
    expect(screen.queryByText(/결제하기|다시 결제|다시 주문|결제 결과 보기/)).toBeNull()
  })

  it('카드의 주문 정보를 누르면 그 주문의 주문 상세로 가고, 주문 취소는 링크 밖에 있다', async () => {
    getOrders.mockResolvedValue(ALL_STATUSES)
    const { router } = await renderOrders()
    const card = cardOf('결제 완료 상품')

    expect(within(card).getByRole('button', { name: '주문 취소' }).closest('a')).toBeNull()

    await click(within(card).getByRole('link'))

    expect(router.state.location.pathname).toBe('/orders/14')
    expect(screen.getByText('주문 상세 화면')).toBeTruthy()
  })

  it('이어 볼 위치가 있으면 더 보기가 보이고, 누르면 그 위치로 다음 주문을 받아 뒤에 붙인다', async () => {
    getOrders.mockResolvedValueOnce(page([entry(30), entry(29)], 29)).mockResolvedValueOnce(page([entry(28)]))
    await renderOrders()

    expect(getOrders).toHaveBeenLastCalledWith(BUYER, null)

    await click(moreButton() as HTMLElement)

    expect(getOrders).toHaveBeenLastCalledWith(BUYER, 29)
    expect(['상품 30', '상품 29', '상품 28'].map((name) => screen.getByText(name))).toHaveLength(3)
    expect(moreButton()).toBeNull()
  })
})

describe('주문 없음', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('보이는 주문이 없으면 주문 내역이 없다는 안내와 상품 목록 링크가 보인다', async () => {
    getOrders.mockResolvedValue(page([]))
    await renderOrders()

    expect(screen.getByText('주문 내역이 없습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(moreButton()).toBeNull()
  })
})

describe('불러오지 못함', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it.each([
    ['응답을 받지 못하면', LOST],
    ['INTERNAL_ERROR를 받으면', () => new OrderError('INTERNAL_ERROR')],
  ])(
    '%s 3초 간격으로 3번 다시 부르고, 그래도 안 되면 안내와 다시 불러오기가 보이며 주문 취소는 없다',
    async (_, failure) => {
      getOrders.mockRejectedValue(failure())
      await renderOrders()

      expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
      await advance(6000)
      expect(getOrders).toHaveBeenCalledTimes(3)
      expect(screen.queryByText('주문 내역을 불러오지 못했습니다.')).toBeNull()

      await advance(3000)

      expect(getOrders).toHaveBeenCalledTimes(4)
      expect(screen.getByText('주문 내역을 불러오지 못했습니다.')).toBeTruthy()
      expect(reloadButton()).toBeTruthy()
      expect(cancelButtons()).toHaveLength(0)
    },
  )

  it('다시 불러오기를 누르면 다시 조회해 받은 주문을 보인다', async () => {
    getOrders.mockRejectedValue(LOST())
    await renderOrders()
    await advance(9000)
    getOrders.mockResolvedValue(ALL_STATUSES)

    await click(reloadButton() as HTMLElement)

    expect(screen.getByText('결제 완료 상품')).toBeTruthy()
    expect(cancelButtons()).toHaveLength(1)
  })

  it('보이던 목록을 다시 조회하다 실패하면 보이던 주문과 주문 취소를 치우고 불러오지 못했다고 보인다', async () => {
    getOrders.mockResolvedValueOnce(ALL_STATUSES)
    const { queryClient } = await renderOrders()
    getOrders.mockRejectedValue(LOST())

    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      await vi.advanceTimersByTimeAsync(9000)
    })

    expect(screen.getByText('주문 내역을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.queryByText('결제 완료 상품')).toBeNull()
    expect(cancelButtons()).toHaveLength(0)
  })

  it('더 보기만 실패하면 보이던 주문을 두고 더 불러오지 못했다는 안내와 더 보기가 보인다', async () => {
    getOrders.mockResolvedValueOnce(page([entry(30), entry(29)], 29)).mockRejectedValue(LOST())
    await renderOrders()

    await click(moreButton() as HTMLElement)
    await advance(9000)

    expect(screen.getByText('주문을 더 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.getByText('상품 30')).toBeTruthy()
    expect(screen.getByText('상품 29')).toBeTruthy()
    expect(cancelButtons()).toHaveLength(2)
    expect(moreButton()).toBeTruthy()
    expect(screen.queryByText('주문 내역을 불러오지 못했습니다.')).toBeNull()
  })

  it('INVALID_REQUEST를 받으면 다시 부르지 않고 요청이 잘못됐다는 안내와 다시 불러오기가 보인다', async () => {
    getOrders.mockRejectedValue(new OrderError('INVALID_REQUEST'))
    await renderOrders()

    expect(getOrders).toHaveBeenCalledTimes(1)
    expect(screen.getByText('요청이 잘못됐습니다.')).toBeTruthy()
    expect(reloadButton()).toBeTruthy()
  })
})

describe('계약에 없는 응답', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it.each([
    ['계약에 없는 구분', () => getOrders.mockResolvedValue(page([entry(1, { historyStatus: 'REFUNDED' as never })]))],
    [
      '계약에 없는 환불 상태',
      () =>
        getOrders.mockResolvedValue(
          page([entry(1, { rejectedRefund: { amount: 1000, status: 'FAILED' as never } })]),
        ),
    ],
    ['모양이 어긋난 응답', () => getOrders.mockResolvedValue({ orders: null } as unknown as OrderHistoryPage)],
    ['계약에 없는 오류 code', () => getOrders.mockRejectedValue(new OrderError('ORDER_NOT_FOUND'))],
    ['로그인 필요 응답', () => getOrders.mockRejectedValue(new OrderError('UNAUTHORIZED'))],
  ])('%s를 받으면 오류 화면과 돌아갈 링크가 보이고 console에 남으며 주문 취소가 없다', async (_, arrange) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    arrange()
    await renderOrders()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(consoleError).toHaveBeenCalled()
    expect(cancelButtons()).toHaveLength(0)
  })

  it('더 보기가 계약에 없는 응답을 받아도 오류 화면이 보인다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getOrders
      .mockResolvedValueOnce(page([entry(30)], 30))
      .mockResolvedValueOnce({ orders: [{ orderId: 'x' }], nextCursor: null } as unknown as OrderHistoryPage)
    await renderOrders()

    await click(moreButton() as HTMLElement)

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
  })
})

describe('mock 주문', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('결제한 자기 주문과 처음부터 있는 주문이 구분과 함께 보이고, 한 탭에서 회원이 바뀌면 앞 회원의 주문이 보이지 않는다', async () => {
    await payForBoots(BUYER)
    await renderOrders()

    expect(screen.getByText('레더 첼시 부츠')).toBeTruthy()
    expect(screen.getByText('139,000원')).toBeTruthy()
    expect(screen.getAllByText('결제 완료')).toHaveLength(4)
    expect(screen.getByText('전부 취소')).toBeTruthy()
    expect(screen.getByText('결제 불성립')).toBeTruthy()
    expect(screen.getByText('울 블렌드 크루넥 니트')).toBeTruthy()
    expect(screen.getAllByText('외 1건')).toHaveLength(2)

    await act(async () => {
      signIn(OTHER_BUYER)
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(screen.queryByText('레더 첼시 부츠')).toBeNull()
    expect(screen.getAllByText('결제 완료')).toHaveLength(3)
    expect(getOrders).toHaveBeenLastCalledWith(OTHER_BUYER, null)
  })

  it('결제 완료 주문을 취소하면 전부 취소로 보이고 처음부터 있는 주문은 재고가 바뀌지 않는다', async () => {
    await renderOrders()
    const [latest] = cancelButtons()

    await click(latest)

    expect(screen.getAllByText('전부 취소')).toHaveLength(2)
    expect(screen.getAllByText('결제 완료')).toHaveLength(2)
    expect(stockOf(4)).toBe(35)
    expect(stockOf(6)).toBe(25)
  })
})
