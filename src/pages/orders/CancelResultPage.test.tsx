import { act, fireEvent, screen, within } from '@testing-library/react'
import { notifyManager, onlineManager, type QueryClient } from '@tanstack/react-query'
import { type InitialEntry, type RouteObject } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type OrderCancelResult, type OrderHistoryDetail } from '../../api/orders'
import { cancelResultPath } from '../../components/order/cancelResult'
import { cancelMockOrder, resetMockOrders } from '../../mocks/orders'
import { resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { loggedText, restoreFromCache } from '../../test/app'
import { answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { answerAsMember, signIn } from '../../test/member'
import {
  GET_ORDER_DETAIL,
  answerMockOrders,
  detailIds,
  detailRequests,
  orderDetailAnswer,
  orderErrorAnswer,
} from '../../test/orders'
import { renderWithProviders } from '../../test/render'
import ErrorPage from '../ErrorPage'
import CancelResultPage from './CancelResultPage'
import OrderDetailPage from './OrderDetailPage'

// 취소는 mock 그대로 돌고, 테스트가 불린 횟수를 본다.
vi.mock('../../mocks/orders', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/orders')>()
  return {
    ...actual,
    cancelMockOrder: vi.fn(actual.cancelMockOrder),
  }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const cancelOrder = vi.mocked(cancelMockOrder)

const BUYER = 'buyer@example.com'
const VISIT_ID = '3f0c1c52-6f0e-4b0a-9d6e-0f5b1f1c2a34'

const METHOD_NOTICE = '결제한 수단으로 돌아가며, 카드사에 따라 영업일 3~4일이 걸릴 수 있습니다.'
const DELAY_NOTICE = '환불이 늦어지면 쇼핑몰에서 확인해 처리합니다.'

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
      {
        element: <PrivateRoute />,
        children: [
          { path: '/orders/:orderId', element: <OrderDetailPage /> },
          { path: '/orders/:orderId/cancel-result', element: <CancelResultPage /> },
        ],
      },
      { path: '/orders', element: <p>주문 내역 화면</p> },
      { path: '/', element: <p>상품 목록 화면</p> },
    ],
  },
]

async function renderAt(route: InitialEntry, queryClient?: QueryClient) {
  const rendered = renderWithProviders(<p>쓰지 않는 화면</p>, { route, path: '/unused', routes: ROUTES, queryClient })
  await advance(0)
  return rendered
}

type Rendered = Awaited<ReturnType<typeof renderAt>>

/** 새로고침은 같은 주소와 방문 기록의 state로 새 cache에서 다시 그린다. mock은 테스트 안에서 그대로 남는다. */
async function refresh({ router, unmount }: Rendered) {
  const { location } = router.state
  unmount()
  return renderAt(location)
}

const navigate = (router: Rendered['router'], to: string | number, state?: unknown) =>
  act(async () => {
    await (typeof to === 'number' ? router.navigate(to) : router.navigate(to, { state }))
    await vi.advanceTimersByTimeAsync(0)
  })

const cancelResult = (change: Partial<OrderCancelResult> = {}): OrderCancelResult => ({
  orderId: 14,
  status: 'CANCELED',
  refundStatus: 'PENDING',
  refundedAmount: 188000,
  remainingAmount: 0,
  ...change,
})

const justCancelled = (change: Partial<OrderCancelResult> = {}) => ({
  pathname: cancelResultPath(change.orderId ?? 14),
  state: { visitId: VISIT_ID, result: cancelResult(change) },
})

const detail = (change: Partial<OrderHistoryDetail> = {}): OrderHistoryDetail => ({
  orderId: 14,
  orderedAt: new Date(2026, 10, 18, 10, 5).toISOString(),
  totalPrice: 257000,
  productName: '린넨 와이드 팬츠',
  itemCount: 1,
  historyStatus: 'CANCELED',
  cancelRefund: { amount: 257000, status: 'PENDING' },
  rejectedRefund: null,
  items: [
    {
      orderItemId: 31,
      productId: 4,
      productName: '린넨 와이드 팬츠',
      unitPrice: 257000,
      quantity: 1,
      cancelledQuantity: 1,
    },
  ],
  ...change,
})

/** 주문 상세 조회마다 `order`로 답한다. */
const answerDetail = (order: OrderHistoryDetail) => handleWith(GET_ORDER_DETAIL, async () => orderDetailAnswer(order))
const loseDetail = () => handleWith(GET_ORDER_DETAIL, disconnect)
const rejectDetail = (code: string) => handleWith(GET_ORDER_DETAIL, async () => orderErrorAnswer(code))

/** 다음 조회의 응답을 붙잡고, 부르면 `order`로 답하는 함수를 돌려준다. */
function holdDetail(order: OrderHistoryDetail) {
  let resolve!: (answer: Answer) => void
  answerWith(GET_ORDER_DETAIL, () => new Promise((done) => (resolve = done)))
  return () =>
    act(async () => {
      resolve(orderDetailAnswer(order))
      await vi.advanceTimersByTimeAsync(0)
    })
}

const valueOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent
const main = () => within(screen.getByRole('main'))
const linkTargets = () =>
  main()
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')])
const reloadButton = () => screen.queryByRole('button', { name: '다시 불러오기' })

const ORDERS_LINK = ['주문 내역', '/orders']
const bothLinks = (orderId: number) => [['주문 상세', `/orders/${orderId}`], ORDERS_LINK]

const expectLoading = () => {
  expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
  expectNoRefund()
}

/** 환불 금액과 상태가 보이지 않는다. */
const expectNoRefund = () => {
  expect(screen.queryByText(/환불 금액/)).toBeNull()
  expect(screen.queryByText(/원$/)).toBeNull()
  expect(screen.queryByText(/환불 (진행 중|완료)/)).toBeNull()
  expect(screen.queryByText('주문을 취소했습니다.')).toBeNull()
}

beforeEach(() => {
  localStorage.clear()
  resetMockOrders()
  resetMockProducts()
  cancelOrder.mockClear()
  signIn(BUYER)
  vi.useFakeTimers()
})

afterEach(() => {
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('방금 취소함', () => {
  it('취소 응답의 환불 금액과 진행 중인 상태, 두 안내와 두 링크가 보이고 주문 상세를 조회하지 않는다', async () => {
    await renderAt(justCancelled())

    expect(screen.getByRole('heading', { name: '취소 결과' })).toBeTruthy()
    expect(screen.getByText('주문을 취소했습니다.')).toBeTruthy()
    expect(screen.getByText('주문 번호 14')).toBeTruthy()
    expect(valueOf('환불 금액')).toBe('188,000원')
    expect(valueOf('환불 상태')).toBe('환불 진행 중')
    expect(screen.getByText(METHOD_NOTICE)).toBeTruthy()
    expect(screen.getByText(DELAY_NOTICE)).toBeTruthy()
    expect(linkTargets()).toEqual(bothLinks(14))
    expect(detailRequests()).toHaveLength(0)
    expect(cancelOrder).not.toHaveBeenCalled()
  })

  it('환불이 완료됐으면 완료로 보이고 늦어질 때의 안내가 없다', async () => {
    await renderAt(justCancelled({ refundStatus: 'SUCCEEDED' }))

    expect(valueOf('환불 상태')).toBe('환불 완료')
    expect(screen.getByText(METHOD_NOTICE)).toBeTruthy()
    expect(screen.queryByText(DELAY_NOTICE)).toBeNull()
  })

  it('방문 기록에서 취소 응답만 지우고 방문 값은 남긴다', async () => {
    const { router } = await renderAt(justCancelled())

    expect(router.state.location.pathname).toBe('/orders/14/cancel-result')
    expect(router.state.location.state).toEqual({ visitId: VISIT_ID })
  })

  it.each([
    ['주문 상세', '/orders/14'],
    ['주문 내역', '/orders'],
  ])('%s 링크를 누르면 그 화면으로 간다', async (name, path) => {
    answerDetail(detail())
    const { router } = await renderAt(justCancelled())

    await click(main().getByRole('link', { name }))

    expect(router.state.location.pathname).toBe(path)
  })

  it.each([
    ['다른 주문의 취소 응답', { visitId: VISIT_ID, result: cancelResult({ orderId: 15 }) }],
    ['계약에 없는 환불 상태', { visitId: VISIT_ID, result: cancelResult({ refundStatus: 'FAILED' as never }) }],
    ['방문 값이 없는 취소 응답', { result: cancelResult() }],
  ])('방문 기록의 state가 %s이면 쓰지 않고 조회한 값을 보인다', async (_, state) => {
    answerDetail(detail())
    await renderAt({ pathname: '/orders/14/cancel-result', state })

    expect(detailIds()).toEqual([14])
    expect(screen.queryByText('주문을 취소했습니다.')).toBeNull()
    expect(valueOf('취소 환불 금액')).toBe('257,000원')
  })
})

describe('다시 엶', () => {
  it('주소로 열면 취소를 보내지 않고 주문 상세를 조회해 취소 환불의 금액과 상태, 안내와 두 링크를 보인다', async () => {
    answerDetail(detail({ rejectedRefund: { amount: 99000, status: 'SUCCEEDED' } }))
    await renderAt('/orders/14/cancel-result')

    expect(detailIds()).toEqual([14])
    expect(cancelOrder).not.toHaveBeenCalled()
    expect(screen.getByText('주문 번호 14')).toBeTruthy()
    expect(valueOf('취소 환불 금액')).toBe('257,000원')
    expect(valueOf('환불 상태')).toBe('환불 진행 중')
    expect(screen.getByText(METHOD_NOTICE)).toBeTruthy()
    expect(screen.getByText(DELAY_NOTICE)).toBeTruthy()
    expect(linkTargets()).toEqual(bothLinks(14))
    expect(screen.queryByText('99,000원')).toBeNull()
  })

  it('취소한 뒤 새로고침하면 그때의 상태를, 환불이 완료된 뒤 다시 새로고침하면 완료를 보이고 취소는 다시 나가지 않는다', async () => {
    answerMockOrders()
    const result = await cancelMockOrder(BUYER, 1, 'cancel-key')
    let app = await renderAt({ pathname: cancelResultPath(1), state: { visitId: VISIT_ID, result } })
    expect(valueOf('환불 금액')).toBe('29,000원')
    expect(valueOf('환불 상태')).toBe('환불 진행 중')

    app = await refresh(app)
    expect(valueOf('취소 환불 금액')).toBe('29,000원')
    expect(valueOf('환불 상태')).toBe('환불 진행 중')

    await advance(10_000)
    expect(valueOf('환불 상태')).toBe('환불 진행 중')

    await refresh(app)
    expect(valueOf('취소 환불 금액')).toBe('29,000원')
    expect(valueOf('환불 상태')).toBe('환불 완료')
    expect(screen.queryByText(DELAY_NOTICE)).toBeNull()
    expect(cancelOrder).toHaveBeenCalledTimes(1)
  })

  it('새로고침한 뒤 앞서 받은 취소 응답은 조회가 끝나기 전에도, 그 조회가 실패해도 보이지 않는다', async () => {
    const app = await renderAt(justCancelled())
    loseDetail()

    await refresh(app)
    expectLoading()

    await advance(9000)
    expect(screen.getByText('취소 결과를 불러오지 못했습니다.')).toBeTruthy()
    expectNoRefund()
  })

  it('화면을 열기 전에 주문 상세가 시작한 조회의 응답은 늦게 와도 쓰지 않고 새로 조회한다', async () => {
    const releaseOld = holdDetail(detail({ cancelRefund: { amount: 69000, status: 'PENDING' } }))
    const { router } = await renderAt('/orders/14')
    const releaseNew = holdDetail(detail({ cancelRefund: { amount: 257000, status: 'SUCCEEDED' } }))

    await navigate(router, '/orders/14/cancel-result')
    expect(detailRequests()).toHaveLength(2)
    await releaseOld()
    expectLoading()

    await releaseNew()
    expect(valueOf('취소 환불 금액')).toBe('257,000원')
    expect(valueOf('환불 상태')).toBe('환불 완료')
  })

  it.each([
    ['방문 값이 있는 방문', { visitId: VISIT_ID }],
    ['방문 값이 없는 방문', null],
  ])('%s의 조회가 끝나기 전에 떠났다가 돌아오면 새로 조회하고 앞 조회의 응답은 쓰지 않는다', async (_, state) => {
    const releaseOld = holdDetail(detail())
    const { router } = await renderAt({ pathname: '/orders/14/cancel-result', state })
    await navigate(router, '/orders')
    const releaseNew = holdDetail(detail({ cancelRefund: { amount: 257000, status: 'SUCCEEDED' } }))

    await navigate(router, -1)
    expect(detailRequests()).toHaveLength(2)
    await releaseOld()
    expectLoading()

    await releaseNew()
    expect(valueOf('환불 상태')).toBe('환불 완료')
  })

  it('취소 응답으로 열린 화면을 떠났다가 뒤로 가기로 돌아오면 조회한 값을 보인다', async () => {
    answerDetail(detail({ cancelRefund: { amount: 257000, status: 'SUCCEEDED' } }))
    const { router } = await renderAt(justCancelled())
    await navigate(router, '/orders')

    await navigate(router, -1)

    expect(detailRequests()).toHaveLength(1)
    expect(screen.queryByText('주문을 취소했습니다.')).toBeNull()
    expect(valueOf('취소 환불 금액')).toBe('257,000원')
    expect(valueOf('환불 상태')).toBe('환불 완료')
  })

  it.each([
    ['취소 응답으로 열린 화면', justCancelled()],
    ['조회한 값을 보이는 화면', '/orders/14/cancel-result'],
  ])('브라우저가 %s을 되살리면 앞서 보이던 값을 치우고 새로 조회한다', async (_, route) => {
    answerDetail(detail())
    await renderAt(route)
    expect(valueOf('환불 상태')).toBe('환불 진행 중')
    const queried = detailRequests().length
    const release = holdDetail(detail({ cancelRefund: { amount: 257000, status: 'SUCCEEDED' } }))

    await restoreFromCache(true)
    expect(detailRequests()).toHaveLength(queried + 1)
    expectLoading()

    await release()
    expect(valueOf('취소 환불 금액')).toBe('257,000원')
    expect(valueOf('환불 상태')).toBe('환불 완료')
  })

  it('브라우저가 되살린 것이 아니라 처음 연 화면이면 한 번만 조회한다', async () => {
    answerDetail(detail())
    await renderAt('/orders/14/cancel-result')

    await restoreFromCache(false)

    expect(detailRequests()).toHaveLength(1)
  })

  it.each([
    ['같은 주문', 14],
    ['다른 주문', 15],
  ])('취소 결과가 떠 있을 때 %s의 취소 결과 화면을 열면 앞서 보이던 값을 치우고 새로 조회한다', async (_, orderId) => {
    const { router } = await renderAt(justCancelled())
    const release = holdDetail(detail({ orderId, cancelRefund: { amount: 39000, status: 'SUCCEEDED' } }))

    await navigate(router, cancelResultPath(orderId))
    expect(detailIds()).toEqual([orderId])
    expectLoading()

    await release()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(valueOf('취소 환불 금액')).toBe('39,000원')
  })
})

describe('취소한 내역 없음', () => {
  it('취소 환불이 없는 주문이면 불성립 환불이 있어도 취소한 내역이 없다는 안내와 두 링크가 보인다', async () => {
    answerDetail(
      detail({ historyStatus: 'REJECTED', cancelRefund: null, rejectedRefund: { amount: 257000, status: 'SUCCEEDED' } }),
    )
    await renderAt('/orders/14/cancel-result')

    expect(screen.getByText('취소한 내역이 없습니다.')).toBeTruthy()
    expect(linkTargets()).toEqual(bothLinks(14))
    expectNoRefund()
  })
})

describe('불러오지 못함', () => {
  it.each<[string, Handler]>([
    ['응답을 받지 못하면', disconnect],
    ['INTERNAL_ERROR를 받으면', async () => orderErrorAnswer('INTERNAL_ERROR')],
  ])('%s 3초 간격으로 3번 다시 부르고, 그래도 안 되면 안내와 다시 불러오기, 주문 내역 링크가 보인다', async (_, fail) => {
    handleWith(GET_ORDER_DETAIL, fail)
    await renderAt('/orders/14/cancel-result')
    expectLoading()

    await advance(6000)
    expect(detailRequests()).toHaveLength(3)
    expectLoading()

    await advance(3000)
    expect(detailRequests()).toHaveLength(4)
    expect(screen.getByText('취소 결과를 불러오지 못했습니다.')).toBeTruthy()
    expect(reloadButton()).toBeTruthy()
    expect(linkTargets()).toEqual([ORDERS_LINK])
    expectNoRefund()

    await advance(60_000)
    expect(detailRequests()).toHaveLength(4)
  })

  it('다시 불러오기를 누르면 로딩을 보이고, 받은 취소 환불을 보인다', async () => {
    loseDetail()
    await renderAt('/orders/14/cancel-result')
    await advance(9000)
    const release = holdDetail(detail())

    await click(reloadButton() as HTMLElement)
    expectLoading()
    expect(reloadButton()).toBeNull()

    await release()
    expect(valueOf('취소 환불 금액')).toBe('257,000원')
    expect(cancelOrder).not.toHaveBeenCalled()
  })
})

describe('볼 수 없거나 잘못된 주소', () => {
  it('ORDER_NOT_FOUND를 받으면 다시 부르지 않고 주문을 찾을 수 없다는 안내와 주문 내역 링크를 보인다', async () => {
    rejectDetail('ORDER_NOT_FOUND')
    await renderAt('/orders/999/cancel-result')
    await advance(9000)

    expect(detailRequests()).toHaveLength(1)
    expect(screen.getByText('주문을 찾을 수 없습니다.')).toBeTruthy()
    expect(linkTargets()).toEqual([ORDERS_LINK])
    expect(reloadButton()).toBeNull()
    expectNoRefund()
  })

  it('INVALID_REQUEST를 받으면 요청이 잘못됐다는 안내와 주문 내역 링크를 보인다', async () => {
    rejectDetail('INVALID_REQUEST')
    await renderAt('/orders/14/cancel-result')

    expect(screen.getByText('요청이 잘못됐습니다.')).toBeTruthy()
    expect(linkTargets()).toEqual([ORDERS_LINK])
    expectNoRefund()
  })

  it.each(['0', '3abc', '003', '3e0', '3.0', '-3', '9007199254740993'])(
    '주소의 번호 칸이 %s면 주문 번호를 짐작하지 않고 조회 없이 요청이 잘못됐다는 안내를 보인다',
    async (param) => {
      await renderAt(`/orders/${param}/cancel-result`)

      expect(sentRequests()).toEqual([])
      expect(screen.getByText('요청이 잘못됐습니다.')).toBeTruthy()
      expect(linkTargets()).toEqual([ORDERS_LINK])
      expectNoRefund()
    },
  )
})

describe('계약에 없는 응답', () => {
  it.each<[string, Answer]>([
    [
      '계약에 없는 환불 상태',
      orderDetailAnswer(detail({ cancelRefund: { amount: 257000, status: 'FAILED' as never } })),
    ],
    ['계약에 없는 구분', orderDetailAnswer(detail({ historyStatus: 'REFUNDED' as never }))],
    ['요청과 다른 주문 번호', orderDetailAnswer(detail({ orderId: 15 }))],
    ['모양이 어긋난 응답', orderDetailAnswer({ orderId: 14, email: BUYER })],
    ['계약에 없는 오류 code', { status: 409, body: { code: 'ORDER_NOT_CANCELLABLE', message: BUYER, data: null } }],
  ])('%s를 받으면 오류 화면과 돌아갈 링크가 보이고 토큰과 이메일 없이 console에 남는다', async (_, answer) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(GET_ORDER_DETAIL, async () => answer)
    await renderAt('/orders/14/cancel-result')

    expect(detailRequests()).toHaveLength(1)
    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(consoleError).toHaveBeenCalled()
    expect(loggedText(consoleError.mock.calls)).not.toMatch(/test-access-token|buyer@example\.com/)
    expectNoRefund()
  })
})

describe('로그인을 이어 가지 못함', () => {
  const expectLoadFailed = ({ router }: Rendered) => {
    expect(router.state.location.pathname).toBe('/orders/14/cancel-result')
    expect(screen.getByText('취소 결과를 불러오지 못했습니다.')).toBeTruthy()
    expect(reloadButton()).toBeTruthy()
    expect(linkTargets()).toEqual([ORDERS_LINK])
    expectNoRefund()
  }

  it('재발급한 뒤 다시 보낸 조회도 로그인 필요 응답을 받으면 불러오지 못했다는 안내와 다시 불러오기가 보인다', async () => {
    answerAsMember()
    rejectDetail('UNAUTHORIZED')
    const app = await renderAt('/orders/14/cancel-result')

    expectLoadFailed(app)
    await advance(60_000)
    expect(detailRequests()).toHaveLength(2)
  })

  it('로그인을 확인하지 못했으면 조회를 3번 다시 부르지 않고 불러오지 못했다는 안내와 다시 불러오기가 보인다', async () => {
    handleWith('/auth/reissue', async () => orderErrorAnswer('INTERNAL_ERROR'))
    rejectDetail('UNAUTHORIZED')
    const app = await renderAt('/orders/14/cancel-result')
    await advance(9_000)

    expectLoadFailed(app)
    await advance(60_000)
    expect(detailRequests()).toHaveLength(1)
  })
})

describe('열어 둔 동안', () => {
  const returnToTab = () =>
    act(async () => {
      window.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
    })

  const reconnect = () =>
    act(async () => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
      await vi.advanceTimersByTimeAsync(0)
    })

  it.each([
    ['취소 응답으로 열린 화면', justCancelled(), 0],
    ['조회한 값을 보이는 화면', '/orders/14/cancel-result', 1],
  ])(
    '%s은 시간이 지나거나 다른 탭에서 돌아오거나 네트워크가 다시 연결되거나 주문 조회가 새로고쳐져도 저절로 조회하지 않는다',
    async (_, route, calls) => {
      answerDetail(detail())
      const { queryClient } = await renderAt(route)

      await advance(60 * 60 * 1000)
      await returnToTab()
      await reconnect()
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: ['orders'] })
      })
      await advance(0)

      expect(detailRequests()).toHaveLength(calls)
      expect(valueOf('환불 상태')).toBe('환불 진행 중')
    },
  )

  it('오프라인이어도 조회를 미루지 않는다', async () => {
    onlineManager.setOnline(false)
    answerDetail(detail())
    await renderAt('/orders/14/cancel-result')

    expect(valueOf('취소 환불 금액')).toBe('257,000원')
  })
})
