import { act, fireEvent, screen, within } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { type RouteObject } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type OrderHistoryDetail } from '../../api/orders'
import { resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { useAuthStore } from '../../store/authStore'
import { loggedText } from '../../test/app'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { runCartServer } from '../../test/cart'
import { answerAsMember, signIn, signOut } from '../../test/member'
import {
  CANCEL_ORDER,
  GET_ORDER_DETAIL,
  cancelInServer,
  cancelKeys,
  cancelPlacedOrder,
  cancelRefundsOf,
  cancelRequests,
  canceledIds,
  canceledOrderAnswer,
  detailIds,
  detailInServer,
  detailRequests,
  loseCancelAnswers,
  orderDetailAnswer,
  orderErrorAnswer,
  placePaidOrder,
  runOrderServer,
} from '../../test/orders'
import { renderWithProviders } from '../../test/render'
import ErrorPage from '../ErrorPage'
import CancelResultPage from './CancelResultPage'
import OrderDetailPage from './OrderDetailPage'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'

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
      { path: '/login', element: <p>로그인 화면</p> },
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

type Rendered = Awaited<ReturnType<typeof renderDetail>>

const navigate = (router: Rendered['router'], to: string | number) =>
  act(async () => {
    await (typeof to === 'number' ? router.navigate(to) : router.navigate(to))
    await vi.advanceTimersByTimeAsync(0)
  })

/** 서버는 취소를 바로 처리하고, 답만 돌려준 함수를 부를 때까지 붙잡아 둔다. */
function holdCancelResponse() {
  let release!: () => void
  const released = new Promise<void>((resolve) => (release = resolve))
  answerWith(CANCEL_ORDER, async (request) => {
    const answer = await cancelInServer(request)
    await released
    return answer
  })
  return () =>
    act(async () => {
      release()
      await vi.advanceTimersByTimeAsync(0)
    })
}

const loseCancel = () => handleWith(CANCEL_ORDER, disconnect)
const rejectCancel = (code: string) => handleWith(CANCEL_ORDER, async () => orderErrorAnswer(code))
/** 취소의 답이 네 번 모두 오지 않아 결과를 모르는 것으로 끝날 때까지 */
const UNTIL_UNKNOWN = 49_000

const valueOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent
const linkTargets = () =>
  within(screen.getByRole('main'))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')])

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

/** 주문 상세 조회마다 `order`로 답한다. */
const answerDetail = (order: OrderHistoryDetail) => handleWith(GET_ORDER_DETAIL, async () => orderDetailAnswer(order))
/** 다음 주문 상세 조회 한 번만 `order`로 답한다. */
const answerDetailOnce = (order: OrderHistoryDetail) => answerWith(GET_ORDER_DETAIL, orderDetailAnswer(order))
const loseDetail = () => handleWith(GET_ORDER_DETAIL, disconnect)
const rejectDetail = (code: string) => handleWith(GET_ORDER_DETAIL, async () => orderErrorAnswer(code))

const main = () => within(screen.getByRole('main'))
const cancelButton = () => screen.queryByRole('button', { name: '주문 취소' })
const reloadButton = () => screen.queryByRole('button', { name: '다시 불러오기' })
const ordersLink = () => main().getByRole('link', { name: '주문 내역' })
const rowOf = (productName: string) => screen.getByText(productName).closest('tr') as HTMLElement

beforeEach(() => {
  localStorage.clear()
  resetMockProducts()
  runCartServer()
  vi.mocked(toast.success).mockReset()
  vi.mocked(toast.error).mockReset()
  vi.mocked(toast.warning).mockReset()
  signIn(BUYER)
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('주문 있음', () => {
  it('품목마다 상품 이름·단가·주문 수량·취소된 수량과 주문 금액, 두 환불의 금액과 상태가 보인다', async () => {
    answerDetail(detail())
    await renderDetail(14)

    expect(detailIds()).toEqual([14])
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

  it('품목이 상품 이름이나 번호와 상관없이 받은 순서로 보인다', async () => {
    const [pants, bag] = detail().items
    const items = [bag, { ...pants, orderItemId: 40, productName: '가죽 벨트' }, pants]
    answerDetail(detail({ itemCount: 3, items }))
    await renderDetail(14)

    const names = main()
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0].textContent)
    expect(names).toEqual(['리사이클 나일론 숄더백', '가죽 벨트', '린넨 와이드 팬츠'])
  })

  it('환불이 없으면 환불 줄이 없다', async () => {
    answerDetail(detail({ cancelRefund: null, rejectedRefund: null }))
    await renderDetail(14)

    expect(screen.queryByText(/환불/)).toBeNull()
  })

  it('결제 완료인 주문에는 주문 취소와 주문 내역 링크가 있다', async () => {
    answerDetail(detail())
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
      answerDetail(detail({ historyStatus }))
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
    answerDetail(detail({ historyStatus: 'PENDING' }))
    const pending = await renderDetail(14)
    expect(screen.getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()
    pending.unmount()

    answerDetail(detail({ historyStatus: 'REJECTED' }))
    await renderDetail(14)
    expect(screen.getByText('결제가 성립하지 않았습니다. 빠져나간 금액은 돌려드립니다.')).toBeTruthy()
    expect(screen.queryByText('결제 결과를 확인하고 있습니다.')).toBeNull()
  })

  it('주문 내역 링크를 누르면 주문 내역 목록으로 간다', async () => {
    answerDetail(detail())
    const { router } = await renderDetail(14)

    await click(ordersLink())

    expect(router.state.location.pathname).toBe('/orders')
    expect(screen.getByText('주문 내역 화면')).toBeTruthy()
  })

  it('일부 취소한 주문의 두 환불이 끝났으면 둘 다 환불 완료로 보인다', async () => {
    answerDetail(detail({ cancelRefund: { amount: 69000, status: 'SUCCEEDED' } }))
    await renderDetail(14)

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
  it.each(['0', '12abc', '007', '1e2', '1.5', '-3', '9007199254740993'])(
    '주소의 번호 칸이 %s면 주문 번호를 짐작하지 않고 조회 없이 요청이 잘못됐다는 안내와 주문 내역 링크가 보인다',
    async (param) => {
      await renderDetail(param)

      // 헤더의 장바구니 조회는 뺀다.
      expect(sentRequests().filter(({ url }) => !url.endsWith('/cart'))).toEqual([])
      expect(screen.getByText('요청이 잘못됐습니다.')).toBeTruthy()
      expect(ordersLink().getAttribute('href')).toBe('/orders')
      expect(cancelButton()).toBeNull()
      expect(reloadButton()).toBeNull()
    },
  )

  it('조회가 INVALID_REQUEST를 받으면 다시 부르지 않고 같은 안내와 주문 내역 링크가 보인다', async () => {
    rejectDetail('INVALID_REQUEST')
    await renderDetail(14)
    await advance(9000)

    expect(detailRequests()).toHaveLength(1)
    expect(screen.getByText('요청이 잘못됐습니다.')).toBeTruthy()
    expect(ordersLink().getAttribute('href')).toBe('/orders')
    expect(cancelButton()).toBeNull()
    expect(reloadButton()).toBeNull()
  })
})

describe('찾을 수 없음', () => {
  it('조회가 ORDER_NOT_FOUND를 받으면 주문을 찾을 수 없다는 안내와 주문 내역 링크가 보이고 다시 부르지 않는다', async () => {
    rejectDetail('ORDER_NOT_FOUND')
    await renderDetail(999)
    await advance(9000)

    expect(detailRequests()).toHaveLength(1)
    expect(screen.getByText('주문을 찾을 수 없습니다.')).toBeTruthy()
    expect(ordersLink().getAttribute('href')).toBe('/orders')
    expect(cancelButton()).toBeNull()
  })
})

describe('불러오지 못함', () => {
  it.each<[string, Handler]>([
    ['응답을 받지 못하면', disconnect],
    ['INTERNAL_ERROR를 받으면', async () => orderErrorAnswer('INTERNAL_ERROR')],
  ])(
    '%s 3초 간격으로 3번 다시 부르고, 그래도 안 되면 안내와 다시 불러오기, 주문 내역 링크가 보이며 주문 취소는 없다',
    async (_, fail) => {
      handleWith(GET_ORDER_DETAIL, fail)
      await renderDetail(14)

      expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
      await advance(6000)
      expect(detailRequests()).toHaveLength(3)
      expect(screen.queryByText('주문을 불러오지 못했습니다.')).toBeNull()

      await advance(3000)

      expect(detailRequests()).toHaveLength(4)
      expect(screen.getByText('주문을 불러오지 못했습니다.')).toBeTruthy()
      expect(reloadButton()).toBeTruthy()
      expect(ordersLink().getAttribute('href')).toBe('/orders')
      expect(cancelButton()).toBeNull()
    },
  )

  it('다시 불러오기를 누르면 다시 조회해 받은 주문을 보인다', async () => {
    loseDetail()
    await renderDetail(14)
    await advance(9000)
    answerDetail(detail())

    await click(reloadButton() as HTMLElement)

    expect(screen.getByText('주문 번호 14')).toBeTruthy()
    expect(cancelButton()).toBeTruthy()
  })

  it('보이던 주문을 다시 조회하다 실패하면 보이던 주문과 주문 취소를 치우고 불러오지 못했다고 보인다', async () => {
    answerDetailOnce(detail())
    const { queryClient } = await renderDetail(14)
    loseDetail()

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
  it.each<[string, Answer]>([
    ['계약에 없는 구분', orderDetailAnswer(detail({ historyStatus: 'REFUNDED' as never }))],
    [
      '계약에 없는 환불 상태',
      orderDetailAnswer(detail({ cancelRefund: { amount: 69000, status: 'FAILED' as never } })),
    ],
    ['요청과 다른 주문 번호', orderDetailAnswer(detail({ orderId: 15 }))],
    ['품목이 없는 응답', orderDetailAnswer(detail({ items: [] }))],
    ['모양이 어긋난 응답', orderDetailAnswer({ orderId: 14, email: BUYER })],
    ['계약에 없는 오류 code', { status: 409, body: { code: 'ORDER_NOT_CANCELLABLE', message: BUYER, data: null } }],
  ])(
    '%s를 받으면 오류 화면과 돌아갈 링크가 보이고 토큰과 이메일 없이 console에 남으며 주문 취소가 없다',
    async (_, answer) => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      handleWith(GET_ORDER_DETAIL, async () => answer)
      await renderDetail(14)

      expect(detailRequests()).toHaveLength(1)
      expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
      expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
      expect(consoleError).toHaveBeenCalled()
      expect(loggedText(consoleError.mock.calls)).not.toMatch(/test-access-token|buyer@example\.com/)
      expect(cancelButton()).toBeNull()
    },
  )
})

describe('회원이 바뀜', () => {
  const switchMember = () =>
    act(async () => {
      signIn(OTHER_BUYER)
      await vi.advanceTimersByTimeAsync(0)
    })

  const expectNotFound = () => {
    expect(screen.getByText('주문을 찾을 수 없습니다.')).toBeTruthy()
    expect(screen.queryByText('주문 번호 14')).toBeNull()
    expect(screen.queryByText('린넨 와이드 팬츠')).toBeNull()
    expect(cancelButton()).toBeNull()
  }

  it('한 탭에서 회원이 바뀌면 앞 회원의 주문 상세를 치우고 새 회원으로 다시 조회한다', async () => {
    handleWith(GET_ORDER_DETAIL, async () =>
      useAuthStore.getState().user?.email === BUYER ? orderDetailAnswer(detail()) : orderErrorAnswer('ORDER_NOT_FOUND'),
    )
    await renderDetail(14)
    expect(screen.getByText('주문 번호 14')).toBeTruthy()

    await switchMember()

    expect(detailIds()).toEqual([14, 14])
    expectNotFound()
  })

  it('앞 회원이 보낸 조회의 답이 회원이 바뀐 뒤에 와도 앞 회원의 주문 상세가 보이지 않는다', async () => {
    let release!: () => void
    answerWith(
      GET_ORDER_DETAIL,
      () => new Promise((resolve) => (release = () => resolve(orderDetailAnswer(detail())))),
      orderErrorAnswer('ORDER_NOT_FOUND'),
    )
    await renderDetail(14)

    await switchMember()
    await act(async () => {
      release()
      await vi.advanceTimersByTimeAsync(0)
    })

    expectNotFound()
  })
})

describe('화면을 다시 엶', () => {
  const REOPENINGS: [string, (opened: Rendered) => Promise<unknown>][] = [
    [
      '다른 화면에 갔다가 뒤로 가기로 돌아오면',
      async ({ router }) => {
        await navigate(router, '/orders')
        await navigate(router, -1)
      },
    ],
    [
      '뒤로 갔다가 앞으로 가기로 돌아오면',
      async ({ router }) => {
        await navigate(router, '/orders')
        await navigate(router, '/orders/14')
        await navigate(router, -1)
        await navigate(router, 1)
      },
    ],
    [
      '새로고침하면',
      async ({ unmount }) => {
        unmount()
        await renderDetail(14)
      },
    ],
  ]

  it.each(REOPENINGS)('%s 로딩이 끝나고 다시 조회한 구분과 할 수 있는 동작이 보인다', async (_, reopen) => {
    answerDetailOnce(detail({ historyStatus: 'PENDING' }))
    answerDetail(detail())
    const opened = await renderDetail(14)
    expect(screen.getByText('확인 중')).toBeTruthy()
    expect(cancelButton()).toBeNull()

    await reopen(opened)

    expect(screen.queryByRole('status', { name: '불러오는 중' })).toBeNull()
    expect(screen.queryByText('확인 중')).toBeNull()
    expect(screen.getByText('결제 완료')).toBeTruthy()
    expect(cancelButton()).toBeTruthy()
    expect(ordersLink().getAttribute('href')).toBe('/orders')
  })
})

describe('로그인을 이어 가지 못함', () => {
  const expectLoadFailed = (router: Rendered['router']) => {
    expect(router.state.location.pathname).toBe('/orders/14')
    expect(screen.getByText('주문을 불러오지 못했습니다.')).toBeTruthy()
    expect(reloadButton()).toBeTruthy()
    expect(ordersLink().getAttribute('href')).toBe('/orders')
    expect(cancelButton()).toBeNull()
  }

  it('재발급한 뒤 다시 보낸 조회도 로그인 필요 응답을 받으면 불러오지 못했다는 안내와 다시 불러오기가 보인다', async () => {
    answerAsMember()
    rejectDetail('UNAUTHORIZED')
    const { router } = await renderDetail(14)

    expectLoadFailed(router)
    await advance(60_000)
    expect(detailRequests()).toHaveLength(2)
  })

  it('로그인을 확인하지 못했으면 조회를 3번 다시 부르지 않고 불러오지 못했다는 안내와 다시 불러오기가 보인다', async () => {
    handleWith('/auth/reissue', async () => orderErrorAnswer('INTERNAL_ERROR'))
    rejectDetail('UNAUTHORIZED')
    const { router } = await renderDetail(14)
    await advance(9_000)

    expectLoadFailed(router)
    await advance(60_000)
    expect(detailRequests()).toHaveLength(1)
    expect(sentRequests().filter(({ url }) => url.endsWith('/auth/reissue'))).toHaveLength(4)
  })
})

describe('주문 취소', () => {
  const CONFIRM_TEXT = '이 주문을 취소할까요? 남은 상품이 모두 취소됩니다.'
  const UNKNOWN_TEXT = '취소됐는지 확인하지 못했습니다. 주문 내역을 다시 확인해 주세요.'

  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement

  const confirmCancel = async () => {
    await click(button('주문 취소'))
    await click(button('취소하기'))
  }

  /** 마지막으로 띄운 toast에 단 버튼이다. */
  const toastActionOf = (show: typeof toast.warning) =>
    vi.mocked(show).mock.lastCall?.[1]?.action as { label: string; onClick: (event: unknown) => void }

  const pressToastAction = () =>
    act(async () => {
      toastActionOf(toast.success).onClick({})
      await vi.advanceTimersByTimeAsync(0)
    })

  /** 결제한 레더 첼시 부츠 1개, 139,000원의 주문을 만든다. */
  const addPaidBoots = () => placePaidOrder(BUYER, [{ productId: 8, quantity: 1 }])

  /** 가짜 서버가 처음 만든 두 주문의 번호 */
  const SHIRT_ORDER = 101
  const COAT_ORDER = 102

  beforeEach(() => {
    runOrderServer()
    placePaidOrder(BUYER, [{ productId: 1, quantity: 1 }])
    placePaidOrder(BUYER, [{ productId: 5, quantity: 2 }])
  })

  /** 69,000원을 이미 취소한 257,000원의 주문에서 남은 상품을 모두 취소한다. */
  const answerPartlyCancelled = () => {
    answerDetail(detail())
    handleWith(CANCEL_ORDER, async () =>
      canceledOrderAnswer({
        orderId: 14,
        status: 'CANCELED',
        refundStatus: 'PENDING',
        refundedAmount: 188000,
        remainingAmount: 0,
      }),
    )
  }

  it.each([
    ['결제한', SHIRT_ORDER, '승인 금액 전부의', '29,000원', () => {}],
    ['일부 취소한', 14, '이번 취소의', '188,000원', answerPartlyCancelled],
  ])('%s 주문 %i을 취소하면 취소 결과 화면에 %s 환불 금액 %s과 환불 상태, 두 링크가 보인다', async (_, orderId, __, amount, arrange) => {
    arrange()
    const { router } = await renderDetail(orderId)

    await confirmCancel()

    expect(router.state.location.pathname).toBe(`/orders/${orderId}/cancel-result`)
    expect(screen.getByText('주문을 취소했습니다.')).toBeTruthy()
    expect(valueOf('환불 금액')).toBe(amount)
    expect(valueOf('환불 상태')).toBe('환불 진행 중')
    expect(linkTargets()).toEqual([
      ['주문 상세', `/orders/${orderId}`],
      ['주문 내역', '/orders'],
    ])
    expect(cancelRequests()).toHaveLength(1)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('취소 결과 화면에서 뒤로 가면 주문 상세에 전부 취소가, 앞으로 가면 다시 조회한 취소 결과가 보이고 취소는 다시 보내지 않는다', async () => {
    const { router } = await renderDetail(SHIRT_ORDER)
    expect(within(rowOf('오버핏 코튼 티셔츠')).getByText('0')).toBeTruthy()
    await confirmCancel()

    await navigate(router, -1)

    expect(router.state.location.pathname).toBe(`/orders/${SHIRT_ORDER}`)
    expect(screen.getByText('전부 취소')).toBeTruthy()
    const row = within(rowOf('오버핏 코튼 티셔츠'))
    expect(row.getAllByText('1')).toHaveLength(2)
    expect(screen.getByText('취소 환불 29,000원 · 환불 진행 중')).toBeTruthy()
    expect(cancelButton()).toBeNull()

    await navigate(router, 1)

    expect(valueOf('취소 환불 금액')).toBe('29,000원')
    expect(screen.queryByText('주문을 취소했습니다.')).toBeNull()
    expect(linkTargets()).toHaveLength(2)
    expect(cancelRequests()).toHaveLength(1)
  })

  it.each([
    ['다른 주문의 주문 상세로 옮겨 있으면', [`/orders/${COAT_ORDER}`], `/orders/${COAT_ORDER}`],
    ['다른 주문의 주문 상세에 갔다가 돌아와 있으면', [`/orders/${COAT_ORDER}`, `/orders/${SHIRT_ORDER}`], `/orders/${SHIRT_ORDER}`],
    ['목록에 갔다가 돌아와 있으면', ['/orders', `/orders/${SHIRT_ORDER}`], `/orders/${SHIRT_ORDER}`],
  ])('응답을 기다리는 동안 %s 화면을 바꾸지 않고 알리며, 취소 결과 버튼은 다시 조회한 값을 보인다', async (_, moves, stay) => {
    const release = holdCancelResponse()
    const { router } = await renderDetail(SHIRT_ORDER)
    await confirmCancel()
    for (const to of moves) await navigate(router, to)

    await release()

    expect(router.state.location.pathname).toBe(stay)
    expect(vi.mocked(toast.success).mock.calls.map(([message]) => message)).toEqual(['주문을 취소했습니다.'])
    expect(toastActionOf(toast.success).label).toBe('취소 결과')

    await pressToastAction()

    expect(router.state.location.pathname).toBe(`/orders/${SHIRT_ORDER}/cancel-result`)
    expect(router.state.location.state).toBeNull()
    expect(valueOf('취소 환불 금액')).toBe('29,000원')
    expect(cancelRequests()).toHaveLength(1)
  })

  it.each([
    ['다른 주문', COAT_ORDER, '318,000원'],
    ['같은 주문', SHIRT_ORDER, '29,000원'],
  ])('%s의 취소 결과 화면이 떠 있을 때 알림의 버튼을 누르면 앞서 보이던 값을 치우고 다시 조회한 값을 보인다', async (_, shownId, shown) => {
    cancelPlacedOrder(COAT_ORDER)
    const release = holdCancelResponse()
    const { router } = await renderDetail(SHIRT_ORDER)
    await confirmCancel()
    await navigate(router, `/orders/${shownId}/cancel-result`)
    await release()
    expect(valueOf('취소 환불 금액')).toBe(shown)

    let answer!: () => void
    const answered = new Promise<void>((resolve) => (answer = resolve))
    answerWith(GET_ORDER_DETAIL, async (request) => {
      await answered
      return detailInServer(request)
    })
    await pressToastAction()
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    expect(screen.queryByText('취소 환불 금액')).toBeNull()

    await act(async () => {
      answer()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByText(`주문 번호 ${SHIRT_ORDER}`)).toBeTruthy()
    expect(valueOf('취소 환불 금액')).toBe('29,000원')
  })

  it('다시 보내는 동안 다시 조회한 주문이 전부 취소로 보여 취소 확인이 사라져도, 받아들여지면 취소 결과 화면으로 간다', async () => {
    loseCancelAnswers(1)
    const { router } = await renderDetail(SHIRT_ORDER)
    await confirmCancel()

    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByText('전부 취소')).toBeTruthy()
    expect(screen.queryByText(CONFIRM_TEXT)).toBeNull()
    expect(router.state.location.pathname).toBe(`/orders/${SHIRT_ORDER}`)

    // 10초 동안 답이 없어 3초 뒤 다시 보낸다.
    await advance(13_000)

    expect(cancelRequests()).toHaveLength(2)
    expect(router.state.location.pathname).toBe(`/orders/${SHIRT_ORDER}/cancel-result`)
    expect(valueOf('환불 금액')).toBe('29,000원')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it.each([
    ['다른 회원으로 바뀌면', () => signIn(OTHER_BUYER), `/orders/${SHIRT_ORDER}`],
    ['로그아웃하면', () => signOut(), '/login'],
  ])('응답을 기다리는 동안 %s 취소가 받아들여져도 이동과 알림이 없다', async (_, switchMember, stay) => {
    const release = holdCancelResponse()
    const { router } = await renderDetail(SHIRT_ORDER)
    await confirmCancel()
    await act(async () => {
      switchMember()
      await vi.advanceTimersByTimeAsync(0)
    })

    await release()

    expect(router.state.location.pathname).toBe(stay)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('주문 취소를 누르면 확인이 열리고, 돌아가기는 요청 없이 닫으며, 취소하기를 눌러야 요청이 나간다', async () => {
    answerDetail(detail())
    rejectCancel('ORDER_NOT_FOUND')
    await renderDetail(14)

    await click(button('주문 취소'))
    expect(screen.getByText(CONFIRM_TEXT)).toBeTruthy()
    expect(screen.getByRole('group', { name: '주문 취소 확인' }).textContent).not.toMatch(/\d|원/)

    await click(button('돌아가기'))
    expect(screen.queryByText(CONFIRM_TEXT)).toBeNull()
    expect(cancelRequests()).toHaveLength(0)

    await confirmCancel()
    expect(cancelRequests()).toHaveLength(1)
    expect(canceledIds()).toEqual([14])
    expect(cancelKeys()).toEqual([expect.any(String)])
  })

  it('보내는 동안 취소하기와 돌아가기가 눌리지 않고, 연달아 눌러도 요청은 한 번이며 결과 안내도 하나다', async () => {
    answerDetail(detail())
    loseCancel()
    await renderDetail(14)

    await click(button('주문 취소'))
    const confirm = button('취소하기')
    await act(async () => {
      fireEvent.click(confirm)
      fireEvent.click(confirm)
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(cancelRequests()).toHaveLength(1)

    await advance(3000)
    expect(cancelRequests()).toHaveLength(2)
    expect(button('취소하기').disabled).toBe(true)
    expect(button('돌아가기').disabled).toBe(true)

    await advance(6000)

    expect(cancelRequests()).toHaveLength(4)
    expect(toast.warning).toHaveBeenCalledTimes(1)
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('결과를 모르면 안내하고 오류 화면으로 가지 않으며, 다시 조회가 실패해 다시 불러오기를 거친 뒤 다시 누르면 같은 취소 멱등 키로 보내 처음 취소의 결과를 받는다', async () => {
    const { orderId } = addPaidBoots()
    // 아직 결제 완료로 보이는 주문 상세다.
    const paidView = detail({
      orderId,
      totalPrice: 139000,
      productName: '레더 첼시 부츠',
      itemCount: 1,
      cancelRefund: null,
      rejectedRefund: null,
      items: [
        {
          orderItemId: 1,
          productId: 8,
          productName: '레더 첼시 부츠',
          unitPrice: 139000,
          quantity: 1,
          cancelledQuantity: 0,
        },
      ],
    })
    answerDetailOnce(paidView)
    loseDetail()
    loseCancelAnswers(4)
    await renderDetail(orderId)

    await confirmCancel()
    await advance(UNTIL_UNKNOWN)

    expect(cancelRequests()).toHaveLength(4)
    expect(vi.mocked(toast.warning).mock.lastCall?.[0]).toBe(UNKNOWN_TEXT)
    expect(toastActionOf(toast.warning).label).toBe('주문 내역')

    await advance(9000)
    expect(screen.getByText('주문을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.queryByText('문제가 생겼습니다')).toBeNull()

    answerDetail(paidView)
    await click(reloadButton() as HTMLElement)
    await confirmCancel()

    expect(cancelRequests()).toHaveLength(5)
    expect(new Set(cancelKeys()).size).toBe(1)
    expect(valueOf('환불 금액')).toBe('139,000원')
    expect(cancelRefundsOf(orderId)).toHaveLength(1)
  })

  it.each([
    ['ORDER_NOT_CANCELLABLE', '이미 취소됐거나 취소할 수 없는 주문입니다.'],
    ['ORDER_NOT_FOUND', '주문을 찾을 수 없습니다.'],
    ['CANCEL_QUANTITY_EXCEEDED', '남은 수량이 바뀌었습니다.'],
    ['CANCEL_IDEMPOTENCY_KEY_CONFLICT', '주문을 취소하지 못했습니다.'],
    ['INVALID_REQUEST', '요청이 잘못됐습니다.'],
    ['CANCEL_ITEMS_INVALID', '요청이 잘못됐습니다.'],
  ])('취소가 %s로 거절되면 "%s"와 주문 내역 버튼이 보이고 주문 상세를 다시 조회하며 오류 화면으로 가지 않는다', async (code, message) => {
    answerDetail(detail())
    rejectCancel(code)
    const { router } = await renderDetail(14)
    const queried = detailRequests().length

    await confirmCancel()

    expect(cancelRequests()).toHaveLength(1)
    expect(vi.mocked(toast.error).mock.lastCall?.[0]).toBe(message)
    expect(toastActionOf(toast.error).label).toBe('주문 내역')
    expect(detailRequests().length).toBeGreaterThan(queried)
    expect(router.state.location.pathname).toBe('/orders/14')
    expect(screen.queryByText('문제가 생겼습니다')).toBeNull()
    expect(screen.queryByText(CONFIRM_TEXT)).toBeNull()
  })

  it.each<[string, Answer]>([
    ['10초 안에 응답이 없으면', NO_ANSWER],
    ['INTERNAL_ERROR를 받으면', orderErrorAnswer('INTERNAL_ERROR')],
  ])('취소가 %s 같은 취소 멱등 키로 3번 다시 보내고, 그래도 모르면 실패나 취소됨이 아니라 확인하지 못했다고 알린다', async (_, answer) => {
    answerDetail(detail())
    handleWith(CANCEL_ORDER, async () => answer)
    await renderDetail(14)

    await confirmCancel()
    await advance(UNTIL_UNKNOWN)

    expect(cancelRequests()).toHaveLength(4)
    expect(new Set(cancelKeys()).size).toBe(1)
    expect(vi.mocked(toast.warning).mock.calls.map(([message]) => message)).toEqual([UNKNOWN_TEXT])
    expect(toastActionOf(toast.warning).label).toBe('주문 내역')
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(screen.getByText('결제 완료')).toBeTruthy()
  })

  it.each<[string, (opened: Rendered) => Promise<unknown>]>([
    ['그 자리에서', async () => {}],
    [
      '새로고침한 뒤',
      async ({ unmount }) => {
        unmount()
        await renderDetail(14)
      },
    ],
    [
      '다른 화면에 갔다가 돌아와',
      async ({ router }) => {
        await navigate(router, '/')
        await navigate(router, -1)
      },
    ],
  ])('결과를 모르는 취소를 %s 다시 누르면 같은 취소 멱등 키로 보낸다', async (_, move) => {
    answerDetail(detail())
    loseCancel()
    const opened = await renderDetail(14)
    await confirmCancel()
    await advance(9000)
    expect(cancelRequests()).toHaveLength(4)

    await move(opened)
    expect(cancelRequests()).toHaveLength(4)
    await confirmCancel()

    expect(cancelRequests()).toHaveLength(5)
    expect(new Set(cancelKeys()).size).toBe(1)
  })

  it('취소가 ORDER_NOT_CANCELLABLE로 거절되면 다시 조회한 주문의 구분이 보이고 주문 취소가 없다', async () => {
    answerDetailOnce(detail())
    answerDetail(detail({ historyStatus: 'CANCELED' }))
    rejectCancel('ORDER_NOT_CANCELLABLE')
    await renderDetail(14)

    await confirmCancel()

    expect(screen.getByText('전부 취소')).toBeTruthy()
    expect(cancelButton()).toBeNull()
  })

  it('받은 환불 금액이 주문 금액과 달라도 취소 결과 화면에 받은 대로 보인다', async () => {
    answerDetail(detail({ cancelRefund: null }))
    handleWith(CANCEL_ORDER, async () =>
      canceledOrderAnswer({
        orderId: 14,
        status: 'CANCELED',
        refundStatus: 'SUCCEEDED',
        refundedAmount: 12345,
        remainingAmount: 0,
      }),
    )
    await renderDetail(14)

    await confirmCancel()

    expect(valueOf('환불 금액')).toBe('12,345원')
    expect(valueOf('환불 상태')).toBe('환불 완료')
  })

  it('재발급한 뒤 다시 보낸 취소도 로그인 필요 응답을 받으면 더 보내지 않고 결과를 모른다고 알리며 오류 화면으로 가지 않는다', async () => {
    answerDetail(detail())
    answerAsMember()
    rejectCancel('UNAUTHORIZED')
    const { router } = await renderDetail(14)

    await confirmCancel()

    expect(vi.mocked(toast.warning).mock.calls.map(([message]) => message)).toEqual([UNKNOWN_TEXT])
    expect(toastActionOf(toast.warning).label).toBe('주문 내역')
    expect(toast.error).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe('/orders/14')
    expect(screen.queryByText('문제가 생겼습니다')).toBeNull()
    await advance(60_000)
    expect(cancelRequests()).toHaveLength(2)
    expect(new Set(cancelKeys()).size).toBe(1)
  })

  it.each([
    ['다른 회원으로 바뀌면', () => signIn(OTHER_BUYER)],
    ['로그아웃하면', () => signOut()],
  ])('앞 회원이 보낸 취소의 결과를 모르게 된 뒤 %s 그 안내가 뜨지 않는다', async (_, switchMember) => {
    answerDetail(detail())
    loseCancel()
    await renderDetail(14)

    await confirmCancel()
    await act(async () => {
      switchMember()
      await vi.advanceTimersByTimeAsync(0)
    })
    await advance(9000)

    expect(toast.warning).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('다시 보내는 중에 화면을 떠나도 주문 내역 버튼이 달린 안내가 뜨고, 누르면 페이지를 새로 불러오지 않고 주문 내역으로 간다', async () => {
    answerDetail(detail())
    loseCancel()
    const { router } = await renderDetail(14)

    await confirmCancel()
    await act(async () => {
      await router.navigate('/')
    })
    expect(screen.getByText('상품 목록 화면')).toBeTruthy()
    await advance(3000)

    // 화면이 사라져 남은 재시도는 보내지 않는다.
    expect(cancelRequests()).toHaveLength(1)
    expect(vi.mocked(toast.warning).mock.lastCall?.[0]).toBe(UNKNOWN_TEXT)
    const action = toastActionOf(toast.warning)
    expect(action.label).toBe('주문 내역')

    await act(async () => {
      action.onClick({})
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(router.state.location.pathname).toBe('/orders')
    expect(screen.getByText('주문 내역 화면')).toBeTruthy()
  })

  it('취소 확인을 연 채 새로고침하면 확인이 닫힌 채 주문 취소가 보인다', async () => {
    answerDetail(detail())
    const first = await renderDetail(14)
    await click(button('주문 취소'))
    expect(screen.getByText(CONFIRM_TEXT)).toBeTruthy()

    first.unmount()
    await renderDetail(14)

    expect(screen.queryByText(CONFIRM_TEXT)).toBeNull()
    expect(cancelButton()).toBeTruthy()
    expect(cancelRequests()).toHaveLength(0)
  })
})
