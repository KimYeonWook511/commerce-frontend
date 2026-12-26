import { act, fireEvent, screen, within } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { type RouteObject } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type OrderHistoryEntry, type OrderHistoryPage } from '../../api/orders'
import { resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { useAuthStore } from '../../store/authStore'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { loggedText } from '../../test/app'
import { runCartServer } from '../../test/cart'
import { answerAsMember, signIn, signOut } from '../../test/member'
import {
  CANCEL_ORDER,
  GET_ORDER_HISTORY,
  cancelInServer,
  cancelKeys,
  cancelPlacedOrder,
  cancelRefundsOf,
  cancelRequests,
  canceledIds,
  historyEntryOf,
  historyQueries,
  historyRequests,
  loseCancelAnswers,
  orderErrorAnswer,
  orderHistoryAnswer,
  placePaidOrder,
  runOrderServer,
} from '../../test/orders'
import { renderWithProviders } from '../../test/render'
import ErrorPage from '../ErrorPage'
import CancelResultPage from './CancelResultPage'
import OrdersPage from './OrdersPage'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const ROUTES: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      {
        element: <PrivateRoute />,
        children: [
          { path: '/orders', element: <OrdersPage /> },
          { path: '/orders/:orderId/cancel-result', element: <CancelResultPage /> },
        ],
      },
      { path: '/orders/:orderId', element: <p>주문 상세 화면</p> },
      { path: '/', element: <p>상품 목록 화면</p> },
      { path: '/login', element: <p>로그인 화면</p> },
    ],
  },
]

async function renderOrders() {
  const rendered = renderWithProviders(<p>쓰지 않는 화면</p>, { route: '/orders', path: '/unused', routes: ROUTES })
  await advance(0)
  return rendered
}

type Rendered = Awaited<ReturnType<typeof renderOrders>>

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

const page = (orders: OrderHistoryEntry[], nextCursor: number | null = null): OrderHistoryPage => ({ orders, nextCursor })

/** 목록 조회마다 `body`로 답한다. */
const answerHistory = (body: unknown) => handleWith(GET_ORDER_HISTORY, async () => orderHistoryAnswer(body))
/** 다음 목록 조회 한 번만 `body`로 답한다. */
const answerHistoryOnce = (body: unknown) => answerWith(GET_ORDER_HISTORY, orderHistoryAnswer(body))
const loseHistory = () => handleWith(GET_ORDER_HISTORY, disconnect)
const rejectHistory = (code: string) => handleWith(GET_ORDER_HISTORY, async () => orderErrorAnswer(code))

/** 네 구분과 두 환불을 모두 담은 한 쪽이다. */
const ALL_STATUSES = page([
  historyEntryOf(15, { historyStatus: 'PENDING', productName: '확인 중 상품' }),
  historyEntryOf(14, {
    historyStatus: 'PAID',
    productName: '결제 완료 상품',
    itemCount: 3,
    totalPrice: 139000,
    cancelRefund: { amount: 29000, status: 'SUCCEEDED' },
    rejectedRefund: { amount: 139000, status: 'SUCCEEDED' },
  }),
  historyEntryOf(13, {
    historyStatus: 'CANCELED',
    productName: '전부 취소 상품',
    totalPrice: 79000,
    cancelRefund: { amount: 79000, status: 'PENDING' },
  }),
  historyEntryOf(12, {
    historyStatus: 'REJECTED',
    productName: '결제 불성립 상품',
    totalPrice: 45000,
    rejectedRefund: { amount: 45000, status: 'PENDING' },
  }),
])

/** 단순한 주문의 상품 이름을 보이는 순서대로 */
const shownNames = () => screen.queryAllByText(/^상품 \d+$/).map((name) => name.textContent)
const cardOf = (productName: string) => screen.getByText(productName).closest('article') as HTMLElement
const cancelButtons = () => screen.queryAllByRole('button', { name: '주문 취소' })
const reloadButton = () => screen.queryByRole('button', { name: '다시 불러오기' })
const moreButton = () => screen.queryByRole('button', { name: '더 보기' })

const click = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element)
    await vi.advanceTimersByTimeAsync(0)
  })

/** 결제한 레더 첼시 부츠 1개, 139,000원의 주문을 만든다. */
const addPaidBoots = () => placePaidOrder(BUYER, [{ productId: 8, quantity: 1 }])

beforeEach(() => {
  localStorage.clear()
  resetMockProducts()
  runCartServer()
  vi.mocked(toast.success).mockReset()
  vi.mocked(toast.error).mockReset()
  vi.mocked(toast.warning).mockReset()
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
    answerHistory(ALL_STATUSES)
    await renderOrders()

    const card = within(cardOf('결제 완료 상품'))
    expect(card.getByText('결제 완료')).toBeTruthy()
    expect(card.getByText('2026.11.18 10:05')).toBeTruthy()
    expect(card.getByText('외 2건')).toBeTruthy()
    expect(card.getByText('139,000원')).toBeTruthy()
    expect(within(cardOf('전부 취소 상품')).queryByText(/외 \d+건/)).toBeNull()
  })

  it('네 구분이 저마다의 배지로 보인다', async () => {
    answerHistory(ALL_STATUSES)
    await renderOrders()

    expect(within(cardOf('확인 중 상품')).getByText('확인 중')).toBeTruthy()
    expect(within(cardOf('전부 취소 상품')).getByText('전부 취소')).toBeTruthy()
    expect(within(cardOf('결제 불성립 상품')).getByText('결제 불성립')).toBeTruthy()
  })

  it('전부 취소인 주문은 취소 환불이, 불성립 환불이 있는 주문은 구분과 상관없이 그 금액과 상태가 보인다', async () => {
    answerHistory(ALL_STATUSES)
    await renderOrders()

    expect(within(cardOf('전부 취소 상품')).getByText('취소 환불 79,000원 · 환불 진행 중')).toBeTruthy()
    expect(within(cardOf('결제 불성립 상품')).getByText('불성립 환불 45,000원 · 환불 진행 중')).toBeTruthy()
    const paid = within(cardOf('결제 완료 상품'))
    expect(paid.getByText('불성립 환불 139,000원 · 환불 완료')).toBeTruthy()
    // 결제 완료인 주문의 일부 취소 환불은 주문 상세에서만 보인다.
    expect(paid.queryByText(/취소 환불/)).toBeNull()
  })

  it('확인 중인 주문과 결제 불성립인 주문에 그 구분의 안내가 보인다', async () => {
    answerHistory(ALL_STATUSES)
    await renderOrders()

    expect(within(cardOf('확인 중 상품')).getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()
    expect(
      within(cardOf('결제 불성립 상품')).getByText('결제가 성립하지 않았습니다. 빠져나간 금액은 돌려드립니다.'),
    ).toBeTruthy()
    expect(screen.getAllByText(/결제 결과를 확인하고 있습니다|결제가 성립하지 않았습니다/)).toHaveLength(2)
  })

  it('결제 완료인 주문에만 주문 취소가 있고, 어느 구분에도 결제·다시 주문·결제 결과로 가는 링크가 없다', async () => {
    answerHistory(ALL_STATUSES)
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
    answerHistory(ALL_STATUSES)
    const { router } = await renderOrders()
    const card = cardOf('결제 완료 상품')

    expect(within(card).getByRole('button', { name: '주문 취소' }).closest('a')).toBeNull()

    await click(within(card).getByRole('link'))

    expect(router.state.location.pathname).toBe('/orders/14')
    expect(screen.getByText('주문 상세 화면')).toBeTruthy()
  })

  it('이어 볼 위치가 있으면 더 보기가 보이고, 누르면 그 위치로 다음 주문을 받아 뒤에 붙인다', async () => {
    answerHistoryOnce(page([historyEntryOf(30), historyEntryOf(29)], 29))
    answerHistoryOnce(page([historyEntryOf(28)]))
    await renderOrders()

    expect(historyQueries()).toEqual([''])

    await click(moreButton() as HTMLElement)

    expect(historyQueries()).toEqual(['', 'cursor=29'])
    expect(shownNames()).toEqual(['상품 30', '상품 29', '상품 28'])
    expect(moreButton()).toBeNull()
  })
})

describe('주문 없음', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('보이는 주문이 없으면 주문 내역이 없다는 안내와 상품 목록 링크가 보인다', async () => {
    answerHistory(page([]))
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

  it.each<[string, Handler]>([
    ['응답을 받지 못하면', disconnect],
    ['INTERNAL_ERROR를 받으면', async () => orderErrorAnswer('INTERNAL_ERROR')],
  ])(
    '%s 3초 간격으로 3번 다시 부르고, 그래도 안 되면 안내와 다시 불러오기가 보이며 주문 취소는 없다',
    async (_, fail) => {
      handleWith(GET_ORDER_HISTORY, fail)
      await renderOrders()

      expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
      await advance(6000)
      expect(historyRequests()).toHaveLength(3)
      expect(screen.queryByText('주문 내역을 불러오지 못했습니다.')).toBeNull()

      await advance(3000)

      expect(historyRequests()).toHaveLength(4)
      expect(screen.getByText('주문 내역을 불러오지 못했습니다.')).toBeTruthy()
      expect(reloadButton()).toBeTruthy()
      expect(cancelButtons()).toHaveLength(0)
    },
  )

  it('다시 불러오기를 누르면 다시 조회해 받은 주문을 보인다', async () => {
    loseHistory()
    await renderOrders()
    await advance(9000)
    answerHistory(ALL_STATUSES)

    await click(reloadButton() as HTMLElement)

    expect(screen.getByText('결제 완료 상품')).toBeTruthy()
    expect(cancelButtons()).toHaveLength(1)
  })

  it('보이던 목록을 다시 조회하다 실패하면 보이던 주문과 주문 취소를 치우고 불러오지 못했다고 보인다', async () => {
    answerHistoryOnce(ALL_STATUSES)
    const { queryClient } = await renderOrders()
    loseHistory()

    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      await vi.advanceTimersByTimeAsync(9000)
    })

    expect(screen.getByText('주문 내역을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.queryByText('결제 완료 상품')).toBeNull()
    expect(cancelButtons()).toHaveLength(0)
  })

  it('더 보기만 실패하면 보이던 주문을 두고 더 불러오지 못했다는 안내와 더 보기가 보인다', async () => {
    answerHistoryOnce(page([historyEntryOf(30), historyEntryOf(29)], 29))
    loseHistory()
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

  it('더 보기가 실패한 뒤 다시 조회하는 동안에도 보이던 주문을 그대로 둔다', async () => {
    answerHistoryOnce(page([historyEntryOf(30), historyEntryOf(29)], 29))
    loseHistory()
    const { queryClient } = await renderOrders()
    await click(moreButton() as HTMLElement)
    await advance(9000)
    handleWith(GET_ORDER_HISTORY, async () => NO_ANSWER)

    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(screen.queryByRole('status', { name: '불러오는 중' })).toBeNull()
    expect(screen.getByText('상품 30')).toBeTruthy()
    expect(screen.getByText('상품 29')).toBeTruthy()
    expect(screen.queryByText('주문 내역을 불러오지 못했습니다.')).toBeNull()
  })

  it('더 보기가 실패한 뒤 다시 조회까지 실패하면 불러오지 못했다고 보인다', async () => {
    answerHistoryOnce(page([historyEntryOf(30), historyEntryOf(29)], 29))
    loseHistory()
    const { queryClient } = await renderOrders()
    await click(moreButton() as HTMLElement)
    await advance(9000)

    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      await vi.advanceTimersByTimeAsync(9000)
    })

    expect(screen.getByText('주문 내역을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.queryByText('상품 30')).toBeNull()
  })

  it('INVALID_REQUEST를 받으면 다시 부르지 않고 요청이 잘못됐다는 안내와 다시 불러오기가 보인다', async () => {
    rejectHistory('INVALID_REQUEST')
    await renderOrders()

    expect(historyRequests()).toHaveLength(1)
    expect(screen.getByText('요청이 잘못됐습니다.')).toBeTruthy()
    expect(reloadButton()).toBeTruthy()
  })

  it('더 보기가 INVALID_REQUEST를 받으면 보이던 주문을 두고 더 불러오지 못했다는 안내를 보인다', async () => {
    answerHistoryOnce(page([historyEntryOf(30), historyEntryOf(29)], 29))
    rejectHistory('INVALID_REQUEST')
    await renderOrders()

    await click(moreButton() as HTMLElement)

    expect(screen.getByText('주문을 더 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.getByText('상품 30')).toBeTruthy()
    expect(screen.getByText('상품 29')).toBeTruthy()
    expect(screen.queryByText('요청이 잘못됐습니다.')).toBeNull()
  })
})

describe('계약에 없는 응답', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it.each<[string, Answer]>([
    ['계약에 없는 구분', orderHistoryAnswer(page([historyEntryOf(1, { historyStatus: 'REFUNDED' as never })]))],
    [
      '계약에 없는 환불 상태',
      orderHistoryAnswer(page([historyEntryOf(1, { rejectedRefund: { amount: 1000, status: 'FAILED' as never } })])),
    ],
    ['모양이 어긋난 응답', orderHistoryAnswer({ orders: null, email: BUYER })],
    ['계약에 없는 오류 code', { status: 404, body: { code: 'ORDER_NOT_FOUND', message: BUYER, data: null } }],
  ])(
    '%s를 받으면 오류 화면과 돌아갈 링크가 보이고 토큰과 이메일 없이 console에 남으며 주문 취소가 없다',
    async (_, answer) => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      handleWith(GET_ORDER_HISTORY, async () => answer)
      await renderOrders()

      expect(historyRequests()).toHaveLength(1)
      expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
      expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
      expect(consoleError).toHaveBeenCalled()
      expect(loggedText(consoleError.mock.calls)).not.toMatch(/test-access-token|buyer@example\.com/)
      expect(cancelButtons()).toHaveLength(0)
    },
  )

  it('더 보기가 계약에 없는 응답을 받아도 오류 화면이 보인다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    answerHistoryOnce(page([historyEntryOf(30)], 30))
    answerHistoryOnce({ orders: [{ orderId: 'x' }], nextCursor: null })
    await renderOrders()

    await click(moreButton() as HTMLElement)

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
  })
})

describe('회원이 바뀜', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('자기 주문이 구분과 함께 보이고, 한 탭에서 회원이 바뀌면 앞 회원의 주문이 보이지 않는다', async () => {
    const others = [historyEntryOf(4), historyEntryOf(3), historyEntryOf(2)]
    const mine = [
      historyEntryOf(10, { productName: '레더 첼시 부츠', totalPrice: 139000 }),
      historyEntryOf(9, { historyStatus: 'REJECTED' }),
      historyEntryOf(8, { historyStatus: 'CANCELED' }),
      historyEntryOf(7, { itemCount: 2 }),
      historyEntryOf(6, { productName: '울 블렌드 크루넥 니트', itemCount: 2 }),
      historyEntryOf(5),
    ]
    handleWith(GET_ORDER_HISTORY, async () =>
      orderHistoryAnswer(page(useAuthStore.getState().user?.email === BUYER ? mine : others)),
    )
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
    expect(shownNames()).toEqual(['상품 4', '상품 3', '상품 2'])
    expect(historyQueries()).toEqual(['', ''])
  })

  it('앞 회원이 보낸 조회의 답이 회원이 바뀐 뒤에 와도 앞 회원의 주문이 보이지 않는다', async () => {
    let release!: () => void
    answerWith(
      GET_ORDER_HISTORY,
      () => new Promise((resolve) => (release = () => resolve(orderHistoryAnswer(page([historyEntryOf(10)]))))),
      orderHistoryAnswer(page([historyEntryOf(4)])),
    )
    await renderOrders()

    await act(async () => {
      signIn(OTHER_BUYER)
      await vi.advanceTimersByTimeAsync(0)
    })
    await act(async () => {
      release()
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(shownNames()).toEqual(['상품 4'])
  })
})

describe('화면을 다시 엶', () => {
  const FIRST_PAGE = Array.from({ length: 20 }, (_, index) => historyEntryOf(30 - index))
  const FIRST_NAMES = FIRST_PAGE.map(({ productName }) => productName)

  const REOPENINGS: [string, (opened: Rendered) => Promise<unknown>][] = [
    [
      '다른 화면에 갔다가 뒤로 가기로 돌아오면',
      async ({ router }) => {
        await navigate(router, '/')
        await navigate(router, -1)
      },
    ],
    [
      '뒤로 갔다가 앞으로 가기로 돌아오면',
      async ({ router }) => {
        await navigate(router, '/')
        await navigate(router, '/orders')
        await click(moreButton() as HTMLElement)
        expect(shownNames()).toHaveLength(21)
        await navigate(router, -1)
        await navigate(router, 1)
      },
    ],
    [
      '새로고침하면',
      async ({ unmount }) => {
        unmount()
        await renderOrders()
      },
    ],
  ]

  beforeEach(() => {
    vi.useFakeTimers()
  })

  it.each(REOPENINGS)('%s 로딩이 끝나고, 더 보기로 펼쳤던 목록도 처음 20개부터 다시 조회해 보인다', async (_, reopen) => {
    handleWith(GET_ORDER_HISTORY, async ({ url }) =>
      orderHistoryAnswer(url.includes('cursor=') ? page([historyEntryOf(10)]) : page(FIRST_PAGE, 11)),
    )
    const opened = await renderOrders()
    await click(moreButton() as HTMLElement)
    expect(shownNames()).toEqual([...FIRST_NAMES, '상품 10'])

    await reopen(opened)

    expect(screen.queryByRole('status', { name: '불러오는 중' })).toBeNull()
    expect(shownNames()).toEqual(FIRST_NAMES)
    expect(moreButton()).toBeTruthy()
    expect(historyQueries().at(-1)).toBe('')
  })

  it('그사이 구분이 바뀌었으면 다시 조회한 구분이 보인다', async () => {
    answerHistoryOnce(page([historyEntryOf(1, { historyStatus: 'PENDING' })]))
    answerHistoryOnce(page([historyEntryOf(1, { historyStatus: 'PAID' })]))
    const { router } = await renderOrders()
    expect(screen.getByText('확인 중')).toBeTruthy()

    await navigate(router, '/')
    await navigate(router, -1)

    expect(screen.queryByText('확인 중')).toBeNull()
    expect(screen.getByText('결제 완료')).toBeTruthy()
    expect(cancelButtons()).toHaveLength(1)
  })
})

describe('로그인을 이어 가지 못함', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  const expectLoadFailed = (router: Rendered['router']) => {
    expect(router.state.location.pathname).toBe('/orders')
    expect(screen.getByText('주문 내역을 불러오지 못했습니다.')).toBeTruthy()
    expect(reloadButton()).toBeTruthy()
    expect(cancelButtons()).toHaveLength(0)
  }

  it('재발급한 뒤 다시 보낸 조회도 로그인 필요 응답을 받으면 불러오지 못했다는 안내와 다시 불러오기가 보인다', async () => {
    answerAsMember()
    rejectHistory('UNAUTHORIZED')
    const { router } = await renderOrders()

    expectLoadFailed(router)
    await advance(60_000)
    expect(historyRequests()).toHaveLength(2)
  })

  it('로그인을 확인하지 못했으면 조회를 3번 다시 부르지 않고 불러오지 못했다는 안내와 다시 불러오기가 보인다', async () => {
    handleWith('/auth/reissue', async () => orderErrorAnswer('INTERNAL_ERROR'))
    rejectHistory('UNAUTHORIZED')
    const { router } = await renderOrders()
    await advance(9_000)

    expectLoadFailed(router)
    await advance(60_000)
    expect(historyRequests()).toHaveLength(1)
    expect(sentRequests().filter(({ url }) => url.endsWith('/auth/reissue'))).toHaveLength(4)
  })
})

describe('목록에서 취소', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    runOrderServer()
    cancelPlacedOrder(placePaidOrder(BUYER, [{ productId: 5, quantity: 2 }]).orderId)
    for (const productId of [1, 2, 3]) placePaidOrder(BUYER, [{ productId, quantity: 1 }])
  })

  it('결제 완료 주문을 취소하면 목록에 전부 취소로 보인다', async () => {
    const { router } = await renderOrders()
    const [latest] = cancelButtons()

    await click(latest)
    await click(screen.getByRole('button', { name: '취소하기' }))
    await navigate(router, -1)

    expect(screen.getAllByText('전부 취소')).toHaveLength(2)
    expect(screen.getAllByText('결제 완료')).toHaveLength(2)
  })
})

describe('주문 취소', () => {
  const CONFIRM_TEXT = '이 주문을 취소할까요? 남은 상품이 모두 취소됩니다.'
  const UNKNOWN_TEXT = '취소됐는지 확인하지 못했습니다. 주문 내역을 다시 확인해 주세요.'

  const confirmCancel = async (card: HTMLElement) => {
    await click(within(card).getByRole('button', { name: '주문 취소' }))
    await click(within(card).getByRole('button', { name: '취소하기' }))
  }

  const buttonIn = (card: HTMLElement, name: string) => within(card).getByRole('button', { name }) as HTMLButtonElement

  /** 마지막으로 띄운 toast에 단 버튼이다. */
  const toastActionOf = (show: typeof toast.warning) =>
    vi.mocked(show).mock.lastCall?.[1]?.action as { label: string; onClick: (event: unknown) => void }

  beforeEach(() => {
    vi.useFakeTimers()
    runOrderServer()
  })

  it('결제한 주문을 취소하면 그 주문의 취소 결과 화면에 승인 금액 전부의 환불 금액과 환불 상태, 두 링크가 보인다', async () => {
    const { orderId } = addPaidBoots()
    const { router } = await renderOrders()

    await confirmCancel(cardOf('레더 첼시 부츠'))

    expect(router.state.location.pathname).toBe(`/orders/${orderId}/cancel-result`)
    expect(screen.getByText('주문을 취소했습니다.')).toBeTruthy()
    expect(valueOf('환불 금액')).toBe('139,000원')
    expect(valueOf('환불 상태')).toBe('환불 진행 중')
    expect(linkTargets()).toEqual([
      ['주문 상세', `/orders/${orderId}`],
      ['주문 내역', '/orders'],
    ])
    expect(cancelRequests()).toHaveLength(1)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('취소 결과 화면에서 뒤로 가면 목록에 전부 취소가, 앞으로 가면 다시 조회한 취소 결과가 보이고 취소는 다시 보내지 않는다', async () => {
    addPaidBoots()
    const { router } = await renderOrders()
    await confirmCancel(cardOf('레더 첼시 부츠'))

    await navigate(router, -1)

    expect(router.state.location.pathname).toBe('/orders')
    const card = within(cardOf('레더 첼시 부츠'))
    expect(card.getByText('전부 취소')).toBeTruthy()
    expect(card.getByText('취소 환불 139,000원 · 환불 진행 중')).toBeTruthy()
    expect(card.queryByRole('button', { name: '주문 취소' })).toBeNull()

    await navigate(router, 1)

    expect(valueOf('취소 환불 금액')).toBe('139,000원')
    expect(screen.queryByText('주문을 취소했습니다.')).toBeNull()
    expect(linkTargets()).toHaveLength(2)
    expect(cancelRequests()).toHaveLength(1)
  })

  it.each([
    ['다른 화면으로 옮겨 있으면', ['/'], '/'],
    ['다른 화면에 갔다가 목록으로 돌아와 있으면', ['/', '/orders'], '/orders'],
  ])('응답을 기다리는 동안 %s 화면을 바꾸지 않고 알리며, 취소 결과 버튼은 다시 조회한 값을 보인다', async (_, moves, stay) => {
    const { orderId } = addPaidBoots()
    const release = holdCancelResponse()
    const { router } = await renderOrders()
    await confirmCancel(cardOf('레더 첼시 부츠'))
    for (const to of moves) await navigate(router, to)

    await release()

    expect(router.state.location.pathname).toBe(stay)
    expect(vi.mocked(toast.success).mock.calls.map(([message]) => message)).toEqual(['주문을 취소했습니다.'])
    const action = toastActionOf(toast.success)
    expect(action.label).toBe('취소 결과')

    await act(async () => {
      action.onClick({})
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(router.state.location.pathname).toBe(`/orders/${orderId}/cancel-result`)
    expect(router.state.location.state).toBeNull()
    expect(valueOf('취소 환불 금액')).toBe('139,000원')
    expect(cancelRequests()).toHaveLength(1)
  })

  it('응답을 기다리는 동안 목록에서 주문 내역을 다시 열어도 떠난 것이 아니므로 취소 결과 화면으로 간다', async () => {
    const { orderId } = addPaidBoots()
    const release = holdCancelResponse()
    const { router } = await renderOrders()
    await confirmCancel(cardOf('레더 첼시 부츠'))
    await navigate(router, '/orders')

    await release()

    expect(router.state.location.pathname).toBe(`/orders/${orderId}/cancel-result`)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('다시 보내는 동안 다시 조회한 목록에 전부 취소로 보여 취소 확인이 사라져도, 받아들여지면 취소 결과 화면으로 간다', async () => {
    const { orderId } = addPaidBoots()
    loseCancelAnswers(1)
    const { router } = await renderOrders()
    await confirmCancel(cardOf('레더 첼시 부츠'))

    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(within(cardOf('레더 첼시 부츠')).getByText('전부 취소')).toBeTruthy()
    expect(screen.queryByText(CONFIRM_TEXT)).toBeNull()
    expect(router.state.location.pathname).toBe('/orders')

    // 10초 동안 답이 없어 3초 뒤 다시 보낸다.
    await advance(13_000)

    expect(cancelRequests()).toHaveLength(2)
    expect(router.state.location.pathname).toBe(`/orders/${orderId}/cancel-result`)
    expect(valueOf('환불 금액')).toBe('139,000원')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it.each([
    ['다른 회원으로 바뀌면', () => signIn(OTHER_BUYER), '/orders'],
    ['로그아웃하면', () => signOut(), '/login'],
  ])('응답을 기다리는 동안 %s 취소가 받아들여져도 이동과 알림이 없다', async (_, switchMember, stay) => {
    addPaidBoots()
    const release = holdCancelResponse()
    const { router } = await renderOrders()
    await confirmCancel(cardOf('레더 첼시 부츠'))
    await act(async () => {
      switchMember()
      await vi.advanceTimersByTimeAsync(0)
    })

    await release()

    expect(router.state.location.pathname).toBe(stay)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('주문 취소를 누르면 확인이 열리고, 돌아가기는 요청 없이 닫으며, 취소하기를 눌러야 요청이 나간다', async () => {
    answerHistory(ALL_STATUSES)
    await renderOrders()
    const card = cardOf('결제 완료 상품')

    await click(buttonIn(card, '주문 취소'))
    expect(within(card).getByText(CONFIRM_TEXT)).toBeTruthy()
    expect(within(card).getByRole('group', { name: '주문 취소 확인' }).textContent).not.toMatch(/\d|원/)

    await click(buttonIn(card, '돌아가기'))
    expect(screen.queryByText(CONFIRM_TEXT)).toBeNull()
    expect(cancelRequests()).toHaveLength(0)

    await confirmCancel(cardOf('결제 완료 상품'))
    expect(cancelRequests()).toHaveLength(1)
    expect(canceledIds()).toEqual([14])
    expect(cancelKeys()).toEqual([expect.any(String)])
  })

  it('보내는 동안 그 페이지의 모든 취소가 눌리지 않고, 연달아 눌러도 요청은 한 번이며 결과 안내도 하나다', async () => {
    answerHistory(page([historyEntryOf(14, { productName: '주문 A' }), historyEntryOf(13, { productName: '주문 B' })]))
    loseCancel()
    await renderOrders()

    await click(buttonIn(cardOf('주문 A'), '주문 취소'))
    const confirmA = buttonIn(cardOf('주문 A'), '취소하기')
    await act(async () => {
      fireEvent.click(confirmA)
      fireEvent.click(confirmA)
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(cancelRequests()).toHaveLength(1)

    // 주문 A를 다시 보내는 중이다.
    await advance(3000)
    expect(cancelRequests()).toHaveLength(2)
    expect(buttonIn(cardOf('주문 A'), '취소하기').disabled).toBe(true)
    expect(buttonIn(cardOf('주문 A'), '돌아가기').disabled).toBe(true)
    expect(buttonIn(cardOf('주문 B'), '주문 취소').disabled).toBe(true)

    await click(buttonIn(cardOf('주문 A'), '취소하기'))
    await advance(6000)

    expect(cancelRequests()).toHaveLength(4)
    expect(toast.warning).toHaveBeenCalledTimes(1)
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(buttonIn(cardOf('주문 B'), '주문 취소').disabled).toBe(false)
  })

  it('결과를 모르면 안내하고 오류 화면으로 가지 않으며, 다시 조회가 실패해 다시 불러오기를 거친 뒤 다시 누르면 같은 취소 멱등 키로 보내 처음 취소의 결과를 받는다', async () => {
    const { orderId } = addPaidBoots()
    // 아직 결제 완료로 보이는 목록이다.
    const paidView = page([historyEntryOf(orderId, { productName: '레더 첼시 부츠', totalPrice: 139000 })])
    answerHistoryOnce(paidView)
    loseHistory()
    loseCancelAnswers(4)
    await renderOrders()

    await confirmCancel(cardOf('레더 첼시 부츠'))
    await advance(UNTIL_UNKNOWN)

    expect(cancelRequests()).toHaveLength(4)
    expect(vi.mocked(toast.warning).mock.lastCall?.[0]).toBe(UNKNOWN_TEXT)
    expect(toastActionOf(toast.warning).label).toBe('주문 내역')

    await advance(9000)
    expect(screen.getByText('주문 내역을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.queryByText('문제가 생겼습니다')).toBeNull()

    answerHistory(paidView)
    await click(reloadButton() as HTMLElement)
    await confirmCancel(cardOf('레더 첼시 부츠'))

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
  ])('취소가 %s로 거절되면 "%s"와 주문 내역 버튼이 보이고 목록을 다시 조회하며 오류 화면으로 가지 않는다', async (code, message) => {
    answerHistory(ALL_STATUSES)
    rejectCancel(code)
    const { router } = await renderOrders()
    const queried = historyRequests().length

    await confirmCancel(cardOf('결제 완료 상품'))

    expect(cancelRequests()).toHaveLength(1)
    expect(vi.mocked(toast.error).mock.lastCall?.[0]).toBe(message)
    expect(toastActionOf(toast.error).label).toBe('주문 내역')
    expect(historyRequests().length).toBeGreaterThan(queried)
    expect(router.state.location.pathname).toBe('/orders')
    expect(screen.queryByText('문제가 생겼습니다')).toBeNull()
    expect(screen.queryByText(CONFIRM_TEXT)).toBeNull()
  })

  it('취소 멱등 키가 충돌해 거절된 뒤 다시 누르면 새 취소 멱등 키로 보낸다', async () => {
    answerHistory(ALL_STATUSES)
    rejectCancel('CANCEL_IDEMPOTENCY_KEY_CONFLICT')
    await renderOrders()

    await confirmCancel(cardOf('결제 완료 상품'))
    await confirmCancel(cardOf('결제 완료 상품'))

    expect(cancelRequests()).toHaveLength(2)
    expect(new Set(cancelKeys()).size).toBe(2)
  })

  it.each<[string, Answer]>([
    ['10초 안에 응답이 없으면', NO_ANSWER],
    ['INTERNAL_ERROR를 받으면', orderErrorAnswer('INTERNAL_ERROR')],
  ])('취소가 %s 같은 취소 멱등 키로 3번 다시 보내고, 그래도 모르면 실패나 취소됨이 아니라 확인하지 못했다고 알린다', async (_, answer) => {
    answerHistory(page([historyEntryOf(14)]))
    handleWith(CANCEL_ORDER, async () => answer)
    await renderOrders()

    await confirmCancel(cardOf('상품 14'))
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
        await renderOrders()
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
    answerHistory(page([historyEntryOf(14)]))
    loseCancel()
    const opened = await renderOrders()
    await confirmCancel(cardOf('상품 14'))
    await advance(9000)
    expect(cancelRequests()).toHaveLength(4)

    await move(opened)
    expect(cancelRequests()).toHaveLength(4)
    await confirmCancel(cardOf('상품 14'))

    expect(cancelRequests()).toHaveLength(5)
    expect(new Set(cancelKeys()).size).toBe(1)
  })

  it('취소가 ORDER_NOT_CANCELLABLE로 거절되면 다시 조회한 주문의 구분이 보이고 주문 취소가 없다', async () => {
    answerHistoryOnce(page([historyEntryOf(14)]))
    answerHistory(page([historyEntryOf(14, { historyStatus: 'CANCELED', cancelRefund: { amount: 58000, status: 'PENDING' } })]))
    rejectCancel('ORDER_NOT_CANCELLABLE')
    await renderOrders()

    await confirmCancel(cardOf('상품 14'))

    expect(within(cardOf('상품 14')).getByText('전부 취소')).toBeTruthy()
    expect(cancelButtons()).toHaveLength(0)
  })

  it('재발급한 뒤 다시 보낸 취소도 로그인 필요 응답을 받으면 더 보내지 않고 결과를 모른다고 알리며 오류 화면으로 가지 않는다', async () => {
    answerHistory(ALL_STATUSES)
    answerAsMember()
    rejectCancel('UNAUTHORIZED')
    const { router } = await renderOrders()

    await confirmCancel(cardOf('결제 완료 상품'))

    expect(vi.mocked(toast.warning).mock.calls.map(([message]) => message)).toEqual([UNKNOWN_TEXT])
    expect(toastActionOf(toast.warning).label).toBe('주문 내역')
    expect(toast.error).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe('/orders')
    expect(screen.queryByText('문제가 생겼습니다')).toBeNull()
    await advance(60_000)
    expect(cancelRequests()).toHaveLength(2)
    expect(new Set(cancelKeys()).size).toBe(1)
  })

  it.each([
    ['다른 회원으로 바뀌면', () => signIn(OTHER_BUYER)],
    ['로그아웃하면', () => signOut()],
  ])('앞 회원이 보낸 취소의 결과를 모르게 된 뒤 %s 그 안내가 뜨지 않는다', async (_, switchMember) => {
    answerHistory(ALL_STATUSES)
    loseCancel()
    await renderOrders()

    await confirmCancel(cardOf('결제 완료 상품'))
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
    answerHistory(ALL_STATUSES)
    loseCancel()
    const { router } = await renderOrders()

    await confirmCancel(cardOf('결제 완료 상품'))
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
    expect(screen.getByText('결제 완료 상품')).toBeTruthy()
  })

  it('취소 확인을 연 채 새로고침하면 확인이 닫힌 채 주문 취소가 보인다', async () => {
    answerHistory(ALL_STATUSES)
    const first = await renderOrders()
    await click(buttonIn(cardOf('결제 완료 상품'), '주문 취소'))
    expect(screen.getByText(CONFIRM_TEXT)).toBeTruthy()

    first.unmount()
    await renderOrders()

    expect(screen.queryByText(CONFIRM_TEXT)).toBeNull()
    expect(cancelButtons()).toHaveLength(1)
    expect(cancelRequests()).toHaveLength(0)
  })
})
