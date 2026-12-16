import { act, fireEvent, screen, within } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { type RouteObject } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderError, type OrderHistoryDetail } from '../../api/orders'
import { createMockOrder, getMockOrderDetail, getMockOrderHistory, resetMockOrders } from '../../mocks/orders'
import { resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { useAuthStore } from '../../store/authStore'
import { renderWithProviders } from '../../test/render'
import ErrorPage from '../ErrorPage'
import OrderDetailPage from './OrderDetailPage'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const actualMocks = vi.hoisted(() => ({
  getDetail: null as null | typeof import('../../mocks/orders')['getMockOrderDetail'],
}))

// 기본은 mock 그대로 돌고, 테스트마다 응답을 바꾸거나 불린 인자를 본다.
vi.mock('../../mocks/orders', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/orders')>()
  actualMocks.getDetail = actual.getMockOrderDetail
  return { ...actual, getMockOrderDetail: vi.fn(actual.getMockOrderDetail) }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getDetail = vi.mocked(getMockOrderDetail)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const LOST = () => new Error('응답을 받지 못했습니다')

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const click = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element)
    await vi.advanceTimersByTimeAsync(0)
  })

const ROUTES: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      { element: <PrivateRoute />, children: [{ path: '/orders/:orderId', element: <OrderDetailPage /> }] },
      { path: '/orders', element: <p>주문 내역 화면</p> },
    ],
  },
]

async function renderDetail(orderIdParam: string | number) {
  const rendered = renderWithProviders(<p>쓰지 않는 화면</p>, {
    route: `/orders/${orderIdParam}`,
    path: '/unused',
    routes: ROUTES,
  })
  await advance(0)
  return rendered
}

/** 이 기기의 시간대로 2026.11.18 10:05에 주문한 것이다. */
const ORDERED_AT = new Date(2026, 10, 18, 10, 5).toISOString()

const detail = (change: Partial<OrderHistoryDetail> = {}): OrderHistoryDetail => ({
  orderId: 14,
  orderedAt: ORDERED_AT,
  totalPrice: 257000,
  productName: '린넨 와이드 팬츠',
  itemCount: 2,
  historyStatus: 'PAID',
  cancelRefund: { amount: 69000, status: 'PENDING' },
  rejectedRefund: { amount: 257000, status: 'SUCCEEDED' },
  items: [
    {
      orderItemId: 31,
      productId: 4,
      productName: '린넨 와이드 팬츠',
      unitPrice: 69000,
      quantity: 2,
      cancelledQuantity: 1,
    },
    {
      orderItemId: 32,
      productId: 6,
      productName: '리사이클 나일론 숄더백',
      unitPrice: 119000,
      quantity: 1,
      cancelledQuantity: 0,
    },
  ],
  ...change,
})

const main = () => within(screen.getByRole('main'))
const cancelButton = () => screen.queryByRole('button', { name: '주문 취소' })
const reloadButton = () => screen.queryByRole('button', { name: '다시 불러오기' })
const ordersLink = () => main().getByRole('link', { name: '주문 내역' })
const rowOf = (productName: string) => screen.getByText(productName).closest('tr') as HTMLElement

beforeEach(() => {
  resetMockOrders()
  resetMockProducts()
  getDetail.mockReset()
  getDetail.mockImplementation(actualMocks.getDetail!)
  useAuthStore.setState({ user: { email: BUYER, role: 'USER' } })
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('주문 있음', () => {
  it('품목마다 상품 이름·단가·주문 수량·취소된 수량과 주문 금액, 두 환불의 금액과 상태가 보인다', async () => {
    getDetail.mockResolvedValue(detail())
    await renderDetail(14)

    expect(getDetail).toHaveBeenCalledWith(BUYER, 14)
    expect(screen.getByText('주문 번호 14')).toBeTruthy()
    expect(screen.getByText('2026.11.18 10:05')).toBeTruthy()
    expect(screen.getByText('결제 완료')).toBeTruthy()

    const pants = within(rowOf('린넨 와이드 팬츠'))
    expect(pants.getByText('69,000원')).toBeTruthy()
    expect(pants.getByText('2')).toBeTruthy()
    expect(pants.getByText('1')).toBeTruthy()
    const bag = within(rowOf('리사이클 나일론 숄더백'))
    expect(bag.getByText('119,000원')).toBeTruthy()
    expect(bag.getByText('1')).toBeTruthy()
    expect(bag.getByText('0')).toBeTruthy()

    expect(screen.getByText('257,000원')).toBeTruthy()
    expect(screen.getByText('취소 환불 69,000원 · 환불 진행 중')).toBeTruthy()
    expect(screen.getByText('불성립 환불 257,000원 · 환불 완료')).toBeTruthy()
  })

  it('환불이 없으면 환불 줄이 없다', async () => {
    getDetail.mockResolvedValue(detail({ cancelRefund: null, rejectedRefund: null }))
    await renderDetail(14)

    expect(screen.queryByText(/환불/)).toBeNull()
  })

  it('결제 완료인 주문에는 주문 취소와 주문 내역 링크가 있다', async () => {
    getDetail.mockResolvedValue(detail())
    await renderDetail(14)

    expect(cancelButton()).toBeTruthy()
    expect(ordersLink().getAttribute('href')).toBe('/orders')
  })

  it.each([
    ['확인 중', 'PENDING'],
    ['전부 취소', 'CANCELED'],
    ['결제 불성립', 'REJECTED'],
    ['결제 완료', 'PAID'],
  ] as const)(
    '%s인 주문에 결제·다시 주문·결제 결과로 가는 링크가 없고 주문 내역 링크만 있으며, 결제 완료가 아니면 주문 취소가 없다',
    async (label, historyStatus) => {
      getDetail.mockResolvedValue(detail({ historyStatus }))
      await renderDetail(14)

      expect(main().getByText(label)).toBeTruthy()
      const hrefs = main()
        .getAllByRole('link')
        .map((link) => link.getAttribute('href'))
      expect(hrefs).toEqual(['/orders'])
      expect(screen.queryByText(/결제하기|다시 결제|다시 주문|결제 결과 보기/)).toBeNull()
      expect(cancelButton() !== null).toBe(historyStatus === 'PAID')
    },
  )

  it('확인 중인 주문에 결제 결과를 확인하고 있다는 안내가, 결제 불성립인 주문에 결제가 성립하지 않았다는 안내가 보인다', async () => {
    getDetail.mockResolvedValue(detail({ historyStatus: 'PENDING' }))
    const pending = await renderDetail(14)
    expect(screen.getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()
    pending.unmount()

    getDetail.mockResolvedValue(detail({ historyStatus: 'REJECTED' }))
    await renderDetail(14)
    expect(screen.getByText('결제가 성립하지 않았습니다. 빠져나간 금액은 돌려드립니다.')).toBeTruthy()
    expect(screen.queryByText('결제 결과를 확인하고 있습니다.')).toBeNull()
  })

  it('주문 내역 링크를 누르면 주문 내역 목록으로 간다', async () => {
    getDetail.mockResolvedValue(detail())
    const { router } = await renderDetail(14)

    await click(ordersLink())

    expect(router.state.location.pathname).toBe('/orders')
    expect(screen.getByText('주문 내역 화면')).toBeTruthy()
  })

  it('처음부터 있는 일부 취소한 주문을 열면 mock이 준 품목과 두 환불이 보인다', async () => {
    await renderDetail(3)

    expect(screen.getByText('결제 완료')).toBeTruthy()
    expect(within(rowOf('린넨 와이드 팬츠')).getByText('2')).toBeTruthy()
    expect(within(rowOf('린넨 와이드 팬츠')).getByText('1')).toBeTruthy()
    expect(within(rowOf('리사이클 나일론 숄더백')).getByText('0')).toBeTruthy()
    expect(screen.getByText('257,000원')).toBeTruthy()
    expect(screen.getByText('취소 환불 69,000원 · 환불 완료')).toBeTruthy()
    expect(screen.getByText('불성립 환불 257,000원 · 환불 완료')).toBeTruthy()
  })
})

describe('요청이 잘못됨', () => {
  it.each(['0', '12abc', '007', '1e2', '1.5', '-3'])(
    '주소의 번호 칸이 %s면 주문 번호를 짐작하지 않고 요청이 잘못됐다는 안내와 주문 내역 링크가 보인다',
    async (param) => {
      await renderDetail(param)

      expect(getDetail).toHaveBeenCalledTimes(1)
      expect(getDetail.mock.calls[0][1]).toBeNaN()
      expect(screen.getByText('요청이 잘못됐습니다.')).toBeTruthy()
      expect(ordersLink().getAttribute('href')).toBe('/orders')
      expect(cancelButton()).toBeNull()
      expect(reloadButton()).toBeNull()
    },
  )
})

describe('찾을 수 없음', () => {
  /** 다른 회원의 처음부터 있는 주문이 1~5번, 이 회원의 것이 6~10번이고, 결제하지 않은 이 회원의 주문 번호를 돌려준다. */
  async function arrangeOrders() {
    await getMockOrderHistory(OTHER_BUYER)
    const { orderId } = await createMockOrder(
      BUYER,
      { items: [{ productId: 8, quantity: 1 }], expectedAmount: 139000, orderSource: 'DIRECT' },
      'order-key',
    )
    return orderId
  }

  it.each([
    ['다른 회원의 주문', () => 1],
    ['결제하지 않아 주문 내역에 보이지 않는 자기 주문', (unpaid: number) => unpaid],
    ['없는 주문', () => 999],
  ])('%s의 주소를 열면 주문을 찾을 수 없다는 안내와 주문 내역 링크가 보이고 다시 부르지 않는다', async (_, pick) => {
    const unpaid = await arrangeOrders()
    await renderDetail(pick(unpaid))
    await advance(9000)

    expect(getDetail).toHaveBeenCalledTimes(1)
    expect(screen.getByText('주문을 찾을 수 없습니다.')).toBeTruthy()
    expect(ordersLink().getAttribute('href')).toBe('/orders')
    expect(cancelButton()).toBeNull()
  })
})

describe('불러오지 못함', () => {
  it.each([
    ['응답을 받지 못하면', LOST],
    ['INTERNAL_ERROR를 받으면', () => new OrderError('INTERNAL_ERROR')],
  ])(
    '%s 3초 간격으로 3번 다시 부르고, 그래도 안 되면 안내와 다시 불러오기, 주문 내역 링크가 보이며 주문 취소는 없다',
    async (_, failure) => {
      getDetail.mockRejectedValue(failure())
      await renderDetail(14)

      expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
      await advance(6000)
      expect(getDetail).toHaveBeenCalledTimes(3)
      expect(screen.queryByText('주문을 불러오지 못했습니다.')).toBeNull()

      await advance(3000)

      expect(getDetail).toHaveBeenCalledTimes(4)
      expect(screen.getByText('주문을 불러오지 못했습니다.')).toBeTruthy()
      expect(reloadButton()).toBeTruthy()
      expect(ordersLink().getAttribute('href')).toBe('/orders')
      expect(cancelButton()).toBeNull()
    },
  )

  it('다시 불러오기를 누르면 다시 조회해 받은 주문을 보인다', async () => {
    getDetail.mockRejectedValue(LOST())
    await renderDetail(14)
    await advance(9000)
    getDetail.mockResolvedValue(detail())

    await click(reloadButton() as HTMLElement)

    expect(screen.getByText('주문 번호 14')).toBeTruthy()
    expect(cancelButton()).toBeTruthy()
  })

  it('보이던 주문을 다시 조회하다 실패하면 보이던 주문과 주문 취소를 치우고 불러오지 못했다고 보인다', async () => {
    getDetail.mockResolvedValueOnce(detail())
    const { queryClient } = await renderDetail(14)
    getDetail.mockRejectedValue(LOST())

    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      await vi.advanceTimersByTimeAsync(9000)
    })

    expect(screen.getByText('주문을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.queryByText('주문 번호 14')).toBeNull()
    expect(cancelButton()).toBeNull()
  })
})

describe('계약에 없는 응답', () => {
  it.each([
    ['계약에 없는 구분', () => getDetail.mockResolvedValue(detail({ historyStatus: 'REFUNDED' as never }))],
    [
      '계약에 없는 환불 상태',
      () => getDetail.mockResolvedValue(detail({ cancelRefund: { amount: 69000, status: 'FAILED' as never } })),
    ],
    ['요청과 다른 주문 번호', () => getDetail.mockResolvedValue(detail({ orderId: 15 }))],
    ['품목이 없는 응답', () => getDetail.mockResolvedValue(detail({ items: [] }))],
    ['모양이 어긋난 응답', () => getDetail.mockResolvedValue({ orderId: 14 } as unknown as OrderHistoryDetail)],
    ['계약에 없는 오류 code', () => getDetail.mockRejectedValue(new OrderError('ORDER_NOT_CANCELLABLE'))],
    ['로그인 필요 응답', () => getDetail.mockRejectedValue(new OrderError('UNAUTHORIZED'))],
  ])('%s를 받으면 오류 화면과 돌아갈 링크가 보이고 console에 남으며 주문 취소가 없다', async (_, arrange) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    arrange()
    await renderDetail(14)

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(consoleError).toHaveBeenCalled()
    expect(cancelButton()).toBeNull()
  })
})
