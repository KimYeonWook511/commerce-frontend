import { ANONYMOUS } from '@tosspayments/tosspayments-sdk'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { notifyManager, type QueryClient } from '@tanstack/react-query'
import { type InitialEntry, type RouteObject } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type InProgressOrder } from '../../api/orders'
import { type PaymentStart, type PaymentStartRequest } from '../../api/payments'
import { createMockOrder, getMockInProgressOrder, resetMockOrders } from '../../mocks/orders'
import { changeMockProduct, findMockProduct, resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { useAuthStore } from '../../store/authStore'
import { usePaymentApprovalStore } from '../../store/paymentApprovalStore'
import {
  advance,
  alertText,
  fill,
  goBack,
  openApp,
  press,
  refresh,
  restoreFromCache,
  returnFromPg as reopenApp,
  screenOf,
} from '../../test/app'
import { answerWith, disconnect, handleWith, type Answer } from '../../test/authServer'
import { historyOf } from '../../test/history'
import { answerAsMember, loginAnswer, memberIdOf, signIn, signOut } from '../../test/member'
import {
  GET_PAYMENT,
  IN_PROGRESS_ORDER,
  START_PAYMENT,
  answerMockOrders,
  answerMockPayments,
  approveRequests,
  createRequests,
  inProgressOrderAnswer,
  inProgressRequests,
  paymentAnswer,
  paymentErrorAnswer,
  paymentKeys,
  paymentRequests,
  startRequests,
} from '../../test/orders'
import { answerMockProducts } from '../../test/products'
import { renderWithProviders } from '../../test/render'
import {
  authenticateInCheckout,
  checkout,
  checkouts,
  closeCheckout,
  failInCheckout,
  leavePage,
  loadTossPayments,
  rejectInCheckout,
  renderPaymentWindow,
  requestInCheckout,
  requestPayment,
  resetTossSdk,
  setAmount,
  showWindow,
  widgets,
} from '../../test/tossSdk'
import OrderSheetPage from '../orders/OrderSheetPage'
import PaymentPage from './PaymentPage'
import PaymentResultPage from './PaymentResultPage'

vi.mock('@tosspayments/tosspayments-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tosspayments/tosspayments-sdk')>()),
  ...(await import('../../test/tossSdk')).fakeTossSdk,
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const PAYMENT = 'pay_1'
const PAYMENT_PATH = '/orders/7/payment'
const RESULT_PATH = `/orders/7/payments/${PAYMENT}`
const ORDER: InProgressOrder = {
  orderId: 7,
  totalPrice: 15000,
  orderSource: 'DIRECT',
  items: [{ productId: 1, productName: '오버핏 코튼 티셔츠', unitPrice: 15000, quantity: 1 }],
}
const OTHER_ORDER: InProgressOrder = { ...ORDER, orderId: 8 }
/** 60분 결제 기한이 지날 때까지 */
const PAST_DEADLINE = 3_601_000
const START: PaymentStart = { paymentNumber: PAYMENT, status: 'READY', amount: 15000 }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const answerInProgress = (order: unknown) =>
  handleWith(IN_PROGRESS_ORDER, async () => inProgressOrderAnswer(order))

/** 주문과 결제 시작을 정해 둔 응답이 아니라 mock 그대로 돌린다. */
const runMocksAsIs = () => {
  answerMockOrders()
  answerMockPayments()
}

/** 결제 시작에 실린 본문 */
const startBodies = () => startRequests().map(({ body }) => body as PaymentStartRequest)

const recordOf = (paymentNumber = PAYMENT) => usePaymentApprovalStore.getState().getRecord(paymentNumber)

/** 결제 시작에 실린 결제 멱등 키 */
const keyOfCall = (index: number) => paymentKeys()[index]

const OTHER_SCREENS: RouteObject[] = [
  { path: '/orders/:orderId/payments/:paymentNumber', element: <p>결제 결과 화면</p> },
  { path: '/order-sheet', element: <OrderSheetPage /> },
  { path: '/orders', element: <p>주문 내역 화면</p> },
  { path: '/products/:productId', element: <p>상품 상세 화면</p> },
  { path: '/', element: <p>상품 목록 화면</p> },
]

/** 새로고침과 다른 탭은 `queryClient`를 생략해 새로 만든다. */
function renderPaymentPage({
  route = PAYMENT_PATH,
  queryClient,
}: { route?: InitialEntry | InitialEntry[]; queryClient?: QueryClient } = {}) {
  return renderWithProviders(<PaymentPage />, {
    route,
    path: '/orders/:orderId/payment',
    routes: OTHER_SCREENS,
    queryClient,
  })
}

type Router = ReturnType<typeof renderPaymentPage>['router']

const go = (router: Router, to: string | number) =>
  act(async () => {
    if (typeof to === 'number') await router.navigate(to)
    else await router.navigate(to)
  })

const payButton = () => screen.queryByRole('button', { name: '결제하기' })

const clickPay = () =>
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: '결제하기' }))
  })

/** 결제 화면을 열어 결제창을 띄운다. */
async function openCheckout(options?: Parameters<typeof renderPaymentPage>[0]) {
  const rendered = renderPaymentPage(options)
  await advance(0)
  await clickPay()
  await advance(0)
  return rendered
}

/** 결제사가 `url`로 돌려보내 페이지가 새로 열린다. */
async function returnFromPg(rendered: ReturnType<typeof renderPaymentPage>, url: string) {
  await leavePage(rendered)
  const next = renderPaymentPage({ route: [...historyOf(rendered.router), url] })
  await advance(0)
  return next
}

beforeEach(() => {
  resetMockOrders()
  resetMockProducts()
  vi.useFakeTimers()
  localStorage.clear()
  resetTossSdk()
  vi.mocked(toast.success).mockReset()
  answerInProgress(ORDER)
  handleWith(START_PAYMENT, async () => paymentAnswer(START))
  signIn(BUYER)
  answerAsMember()
  answerMockProducts(1)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('결제창 열기', () => {
  it('결제하기를 누르면 결제 시작을 보내고 결제창이 열리며 보낼 차례가 주문 번호와 함께 기록된다', async () => {
    renderPaymentPage()
    await advance(0)
    expect(screen.getByText('주문 번호 7')).toBeTruthy()
    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()

    await clickPay()
    await advance(0)

    expect(startRequests()).toHaveLength(1)
    expect(startBodies()).toEqual([{ orderId: 7, provider: 'TOSSPAYMENTS' }])
    expect(keyOfCall(0)).toEqual(expect.any(String))
    expect(checkout()).toBeTruthy()
    expect(recordOf()).toMatchObject({ state: 'TO_SEND', orderId: 7 })
    expect(approveRequests()).toHaveLength(0)
  })

  it('결제창과 승인 요청에 쓸 금액은 화면의 주문 금액이 아니라 결제 시작 응답의 결제 금액이다', async () => {
    handleWith(START_PAYMENT, async () => paymentAnswer({ ...START, amount: 12000 }))
    const rendered = await openCheckout()

    expect(within(checkout()!).getByText('12,000원')).toBeTruthy()
    expect(within(checkout()!).queryByText('15,000원')).toBeNull()

    const { router } = await returnFromPg(rendered, await authenticateInCheckout('pg-key-1'))
    const params = new URLSearchParams(router.state.location.search)
    expect(params.get('amount')).toBe('12000')
  })

  it('결제창에서 인증을 마치면 결제 키와 결제창 금액을 실어 그 결제의 결제 결과 화면으로 간다', async () => {
    const { router } = await returnFromPg(await openCheckout(), await authenticateInCheckout('pg-key-1'))

    expect(router.state.location.pathname).toBe(RESULT_PATH)
    const params = new URLSearchParams(router.state.location.search)
    expect(params.get('paymentKey')).toBe('pg-key-1')
    expect(params.get('amount')).toBe('15000')
    expect(screen.getByText('결제 결과 화면')).toBeTruthy()
    expect(recordOf()?.state).toBe('TO_SEND')

    // 결제 결과 화면으로 갈 때는 방문 기록 항목을 더해 뒤로 가기로 결제 화면에 돌아온다.
    await go(router, -1)
    expect(router.state.location.pathname).toBe(PAYMENT_PATH)
  })

  it('결제 시작 응답이 READY가 아니면 결제창을 열지 않고 그 결제의 결제 결과 화면으로 간다', async () => {
    handleWith(START_PAYMENT, async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'PENDING', amount: 15000 }))
    const { router } = await openCheckout()

    expect(checkout()).toBeNull()
    expect(router.state.location.pathname).toBe(RESULT_PATH)
    expect(router.state.location.search).toBe('')
    expect(recordOf()).toBeNull()
  })

  it('결제 방식은 늘 TOSSPAYMENTS다', async () => {
    await openCheckout()
    expect(startBodies().map(({ provider }) => provider)).toEqual(['TOSSPAYMENTS'])
  })
})

describe('연달아 누름', () => {
  it('결제하기를 연달아 누르거나 결제 시작을 기다리는 동안 눌러도 결제 시작은 한 번 나간다', async () => {
    const pending = deferred<Answer>()
    handleWith(START_PAYMENT, () => pending.promise)
    renderPaymentPage()
    await advance(0)

    await act(() => {
      const button = screen.getByRole('button', { name: '결제하기' })
      fireEvent.click(button)
      fireEvent.click(button)
    })
    await advance(0)
    fireEvent.click(screen.getByRole('button', { name: '결제하기' }))
    await advance(0)
    expect(startRequests()).toHaveLength(1)

    pending.resolve(paymentAnswer(START))
    await advance(0)
    expect(checkouts()).toHaveLength(1)
    expect(startRequests()).toHaveLength(1)

    // 결제창이 떠 있는 동안에도 막혀 있다.
    fireEvent.click(screen.getByRole('button', { name: '결제하기' }))
    await advance(0)
    expect(screen.getByRole('button', { name: '결제하기' })).toHaveProperty('disabled', true)
    expect(checkouts()).toHaveLength(1)
    expect(startRequests()).toHaveLength(1)
  })

  it('결제 시작을 저절로 다시 보내는 동안 눌러도 더 나가지 않는다', async () => {
    answerWith(START_PAYMENT, disconnect)
    handleWith(START_PAYMENT, async () => paymentAnswer(START))
    renderPaymentPage()
    await advance(0)

    await clickPay()
    await advance(0)
    expect(startRequests()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '결제하기' }))
    await advance(0)
    expect(startRequests()).toHaveLength(1)

    await advance(3_000)
    expect(startRequests()).toHaveLength(2)
    expect(checkout()).toBeTruthy()
  })
})

describe('결제 멱등 키', () => {
  it('응답을 못 받으면 같은 키로 3초 간격으로 3번 다시 보내고, 그 뒤 다시 누른 것도 같은 키다', async () => {
    handleWith(START_PAYMENT, disconnect)
    renderPaymentPage()
    await advance(0)

    await clickPay()
    await advance(0)
    expect(startRequests()).toHaveLength(1)
    await advance(2_999)
    expect(startRequests()).toHaveLength(1)
    await advance(1)
    expect(startRequests()).toHaveLength(2)
    await advance(6_000)
    expect(startRequests()).toHaveLength(4)
    await advance(30_000)
    expect(startRequests()).toHaveLength(4)

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('결제를 시작했는지 확인하지 못했습니다.')
    expect(within(alert).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')

    handleWith(START_PAYMENT, async () => paymentAnswer(START))
    await clickPay()
    await advance(0)
    expect(startRequests()).toHaveLength(5)
    expect(new Set([0, 1, 2, 3, 4].map(keyOfCall)).size).toBe(1)
    expect(checkout()).toBeTruthy()
  })

  it('INTERNAL_ERROR를 받아 다시 보내는 결제 시작도 같은 키다', async () => {
    handleWith(START_PAYMENT, async () => paymentErrorAnswer('INTERNAL_ERROR'))
    renderPaymentPage()
    await advance(0)

    await clickPay()
    await advance(9_000)
    expect(startRequests()).toHaveLength(4)
    expect(screen.getByRole('alert').textContent).toContain('결제를 시작했는지 확인하지 못했습니다.')

    await clickPay()
    await advance(0)
    expect(startRequests()).toHaveLength(5)
    expect(new Set([0, 1, 2, 3, 4].map(keyOfCall)).size).toBe(1)
  })

  it('성공을 받은 뒤 다시 누른 결제 시작은 새 키다', async () => {
    await openCheckout()
    await closeCheckout()
    await clickPay()
    await advance(0)

    expect(startRequests()).toHaveLength(2)
    expect(keyOfCall(1)).not.toBe(keyOfCall(0))
  })

  it('응답을 못 받은 채 다른 주문의 결제 화면으로 옮겨 누르면 새 키다', async () => {
    handleWith(START_PAYMENT, disconnect)
    const { router } = renderPaymentPage()
    await advance(0)
    await clickPay()
    await advance(9_000)
    expect(startRequests()).toHaveLength(4)

    answerInProgress(OTHER_ORDER)
    await go(router, '/orders/8/payment')
    await advance(0)
    await clickPay()
    await advance(0)

    expect(startRequests()).toHaveLength(5)
    expect(startBodies()[4].orderId).toBe(8)
    expect(keyOfCall(4)).not.toBe(keyOfCall(0))
  })

  it('응답을 못 받은 채 새로고침한 뒤 누르면 새 키다', async () => {
    handleWith(START_PAYMENT, disconnect)
    const { unmount } = renderPaymentPage()
    await advance(0)
    await clickPay()
    await advance(9_000)

    unmount()
    renderPaymentPage()
    await advance(0)
    await clickPay()
    await advance(0)

    expect(startRequests()).toHaveLength(5)
    expect(keyOfCall(4)).not.toBe(keyOfCall(0))
  })
})

describe('결제 시작을 기다리는 동안 화면을 떠남', () => {
  it('늦게 온 응답으로 결제창이 열리지 않고 보낼 차례도 기록되지 않는다', async () => {
    const pending = deferred<Answer>()
    handleWith(START_PAYMENT, () => pending.promise)
    const { router } = renderPaymentPage()
    await advance(0)
    await clickPay()
    await advance(0)

    await go(router, '/')
    pending.resolve(paymentAnswer(START))
    await advance(0)

    expect(router.state.location.pathname).toBe('/')
    expect(checkout()).toBeNull()
    expect(recordOf()).toBeNull()
  })

  it('재발급을 기다리는 동안 떠나면 결제 시작이 나가지 않는다', async () => {
    const { router } = renderPaymentPage()
    await advance(0)
    useAuthStore.setState({ accessTokenExpiresAt: 0 })
    const reissued = deferred<Answer>()
    handleWith('/auth/reissue', () => reissued.promise)
    await clickPay()
    await advance(0)

    await go(router, '/')
    reissued.resolve(loginAnswer(BUYER))
    await advance(30_000)

    expect(startRequests()).toHaveLength(0)
    expect(recordOf()).toBeNull()
  })

  it('남은 결제 시작 재시도가 더 나가지 않는다', async () => {
    handleWith(START_PAYMENT, disconnect)
    const { router } = renderPaymentPage()
    await advance(0)
    await clickPay()
    await advance(0)
    expect(startRequests()).toHaveLength(1)

    await go(router, '/')
    await advance(30_000)

    expect(startRequests()).toHaveLength(1)
  })
})

describe('주소와 로그인', () => {
  function renderWithGuard(route: string) {
    return renderWithProviders(<p>쓰지 않는 화면</p>, {
      route,
      path: '/unused',
      routes: [
        {
          element: <PrivateRoute />,
          children: [
            { path: '/orders/:orderId/payment', element: <PaymentPage /> },
            { path: '/orders/:orderId/payments/:paymentNumber', element: <PaymentResultPage /> },
          ],
        },
        { path: '/login', element: <p>로그인 화면</p> },
      ],
    })
  }

  it('로그인한 회원은 /orders/:orderId/payment로 결제 화면을 연다', async () => {
    renderWithGuard(PAYMENT_PATH)
    await advance(0)
    expect(payButton()).toBeTruthy()
  })

  it('로그인하지 않고 두 주소를 열면 로그인 화면으로 가고 요청이 나가지 않는다', async () => {
    signOut()
    for (const route of [PAYMENT_PATH, `${RESULT_PATH}?paymentKey=mock.SUCCEEDED.SUCCEEDED.k&amount=15000`]) {
      const { router, unmount } = renderWithGuard(route)
      await advance(10_000)
      expect(router.state.location.pathname).toBe('/login')
      expect(screen.getByText('로그인 화면')).toBeTruthy()
      unmount()
    }
    expect(inProgressRequests()).toHaveLength(0)
    expect(startRequests()).toHaveLength(0)
    expect(approveRequests()).toHaveLength(0)
    expect(paymentRequests()).toHaveLength(0)
  })
})

describe('결제 시작의 거부', () => {
  it('이미 결제된 주문이면 안내와 주문 내역 링크를 보이고 다시 결제하게 하지 않는다', async () => {
    handleWith(START_PAYMENT, async () => paymentErrorAnswer('ORDER_ALREADY_PAID'))
    await openCheckout()

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('이미 결제된 주문입니다.')
    expect(within(alert).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')
    expect(payButton()).toBeNull()
    expect(checkout()).toBeNull()
  })

  it('결제 결과를 확인 중이면 결제창을 열지 않고, 다시 누르면 새 키로 결제 시작을 보낸다', async () => {
    answerWith(START_PAYMENT, paymentErrorAnswer('PAYMENT_RESULT_PENDING'))
    handleWith(START_PAYMENT, async () => paymentAnswer(START))
    await openCheckout()

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('결제 결과를 확인하고 있습니다.')
    expect(within(alert).getByRole('link', { name: '주문 내역' })).toBeTruthy()
    expect(checkout()).toBeNull()
    await advance(10_000)
    expect(startRequests()).toHaveLength(1)

    await clickPay()
    await advance(0)
    expect(startRequests()).toHaveLength(2)
    expect(keyOfCall(1)).not.toBe(keyOfCall(0))
    expect(checkout()).toBeTruthy()
  })

  it('결제 멱등 키가 다른 주문에 묶였다는 거부를 받으면 새 키로 한 번 다시 보낸다', async () => {
    answerWith(START_PAYMENT, paymentErrorAnswer('PAYMENT_IDEMPOTENCY_KEY_CONFLICT'))
    handleWith(START_PAYMENT, async () => paymentAnswer(START))
    await openCheckout()

    expect(startRequests()).toHaveLength(2)
    expect(keyOfCall(1)).not.toBe(keyOfCall(0))
    expect(checkout()).toBeTruthy()
  })

  it.each(['PAYMENT_IDEMPOTENCY_KEY_CONFLICT', 'PAYMENT_PG_NOT_SUPPORTED'])(
    '%s를 다시 받으면 더 보내지 않고 요청을 처리할 수 없다고 보인다',
    async (code) => {
      handleWith(START_PAYMENT, async () => paymentErrorAnswer(code))
      await openCheckout()
      await advance(10_000)

      expect(startRequests()).toHaveLength(2)
      expect(keyOfCall(1)).not.toBe(keyOfCall(0))
      expect(startBodies()[1].provider).toBe('TOSSPAYMENTS')
      expect(screen.getByRole('alert').textContent).toContain('요청을 처리할 수 없습니다.')
      expect(checkout()).toBeNull()
    },
  )

  it('INVALID_REQUEST를 받으면 요청을 처리할 수 없다고 보이고 저절로 다시 보내지 않는다', async () => {
    handleWith(START_PAYMENT, async () => paymentErrorAnswer('INVALID_REQUEST'))
    await openCheckout()
    await advance(30_000)

    expect(startRequests()).toHaveLength(1)
    expect(screen.getByRole('alert').textContent).toContain('요청을 처리할 수 없습니다.')
    expect(checkout()).toBeNull()
  })

  it('결제할 수 없는 주문이면 다시 주문해 달라는 안내와 상품 목록 링크를 보이고 결제하기가 없다', async () => {
    handleWith(START_PAYMENT, async () => paymentErrorAnswer('ORDER_NOT_PAYABLE'))
    await openCheckout()

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('이 주문은 더 결제할 수 없습니다. 상품을 다시 주문해 주세요.')
    expect(within(alert).getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
  })

  it('주문을 찾을 수 없다는 거부를 받으면 안내와 주문 내역 링크를 보인다', async () => {
    handleWith(START_PAYMENT, async () => paymentErrorAnswer('ORDER_NOT_FOUND'))
    await openCheckout()

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('주문을 찾을 수 없습니다.')
    expect(within(alert).getByRole('link', { name: '주문 내역' })).toBeTruthy()
    expect(payButton()).toBeNull()
  })
})

describe('결제 시작의 결과를 모름', () => {
  it.each([
    ['계약에 없는 code', async () => paymentErrorAnswer('SOMETHING_NEW')],
    ['다른 요청에만 있는 code', async () => paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE')],
    ['결제 번호가 없는 성공 응답', async () => paymentAnswer({ ...START, paymentNumber: '' })],
    ['결제 금액이 양수가 아닌 성공 응답', async () => paymentAnswer({ ...START, amount: 0 })],
    ['계약의 상태값이 아닌 성공 응답', async () => paymentAnswer({ ...START, status: 'DONE' })],
  ])('%s를 받으면 결제창을 열지 않고 같은 키로 3초 간격으로 3번 다시 보낸 뒤 안내하고, 다시 누른 것도 같은 키다', async (_, respond) => {
    handleWith(START_PAYMENT, respond)
    await openCheckout()
    expect(startRequests()).toHaveLength(1)
    await advance(2_999)
    expect(startRequests()).toHaveLength(1)
    await advance(1)
    expect(startRequests()).toHaveLength(2)
    await advance(6_000)
    expect(startRequests()).toHaveLength(4)
    await advance(30_000)
    expect(startRequests()).toHaveLength(4)

    expect(checkout()).toBeNull()
    expect(recordOf()).toBeNull()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('결제를 시작했는지 확인하지 못했습니다.')
    expect(within(alert).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')

    handleWith(START_PAYMENT, async () => paymentAnswer(START))
    await clickPay()
    await advance(0)
    expect(startRequests()).toHaveLength(5)
    expect(new Set([0, 1, 2, 3, 4].map(keyOfCall)).size).toBe(1)
    expect(checkout()).toBeTruthy()
  })
})

describe('결제 시작의 로그인이 이어지지 않음', () => {
  it('재발급 뒤 다시 보낸 결제 시작도 로그인이 필요하다는 응답을 받으면 저절로 더 보내지 않고 결제를 시작했는지 확인하지 못했다고 보이며, 다시 누른 것도 같은 키다', async () => {
    answerWith(START_PAYMENT, paymentErrorAnswer('UNAUTHORIZED'), paymentErrorAnswer('UNAUTHORIZED'))
    await openCheckout()
    await advance(30_000)

    expect(startRequests()).toHaveLength(2)
    expect(checkout()).toBeNull()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('결제를 시작했는지 확인하지 못했습니다.')
    expect(within(alert).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')

    await clickPay()
    await advance(0)
    expect(startRequests()).toHaveLength(3)
    expect(new Set(paymentKeys()).size).toBe(1)
    expect(checkout()).toBeTruthy()
  })

  it('재발급이 거부되면 로그인 화면으로 간다', async () => {
    const app = await openApp(PAYMENT_PATH)
    const rejected = { status: 401, body: { code: 'REFRESH_TOKEN_REJECTED', message: '실패', data: null } }
    answerWith('/auth/reissue', rejected, rejected, rejected)
    answerWith(START_PAYMENT, paymentErrorAnswer('UNAUTHORIZED'))
    await clickPay()
    await advance(2_000)

    expect(screenOf(app).pathname).toBe('/login')
    expect(startRequests()).toHaveLength(1)
  })
})

describe('결제창에서 돌아옴', () => {
  it('결제창을 닫으면 안내 없이 열기 전 화면이고 승인 요청이 나가지 않으며 보낼 차례가 지워진다', async () => {
    await openCheckout()
    expect(recordOf()?.state).toBe('TO_SEND')

    await closeCheckout()
    await advance(30_000)

    expect(checkout()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(payButton()).toBeTruthy()
    expect(recordOf()).toBeNull()
    expect(approveRequests()).toHaveLength(0)
  })

  it('인증에 실패하면 안내와 함께 열기 전 화면이고 승인 요청이 나가지 않으며 보낼 차례가 지워진다', async () => {
    await openCheckout()

    vi.spyOn(console, 'error').mockImplementation(() => {})
    await failInCheckout('PAY_PROCESS_ABORTED')
    await advance(30_000)

    expect(checkout()).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('결제하지 못했습니다. 다시 결제해 주세요.')
    expect(payButton()).toBeTruthy()
    expect(recordOf()).toBeNull()
    expect(approveRequests()).toHaveLength(0)
  })

  it.each([
    ['닫기', closeCheckout],
    ['인증 실패', () => failInCheckout('PAY_PROCESS_ABORTED')],
  ])('%s로 돌아온 뒤 다시 결제하면 주문 생성 없이 같은 주문의 결제 시작만 나간다', async (_, end) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openCheckout()
    await end()

    await clickPay()
    await advance(0)

    expect(startBodies().map(({ orderId }) => orderId)).toEqual([7, 7])
    expect(checkout()).toBeTruthy()
    expect(createRequests()).toHaveLength(0)
  })

  it('결제창이 떠 있을 때 뒤로 가기를 누르면 그 화면을 떠나고 승인 요청이 나가지 않는다', async () => {
    const { router } = renderPaymentPage({ route: '/products/1' })
    await go(router, PAYMENT_PATH)
    await advance(0)
    await clickPay()
    await advance(0)
    expect(checkout()).toBeTruthy()

    await go(router, -1)
    await advance(60_000)

    expect(router.state.location.pathname).toBe('/products/1')
    expect(checkout()).toBeNull()
    expect(recordOf()).toBeNull()
    expect(approveRequests()).toHaveLength(0)
  })
})

describe('결제 화면을 다시 엶', () => {
  it('확인 중인 결제가 있는 주문의 결제 화면은 그 결제의 결제 결과 화면으로 바뀌고, 뒤로 가기는 결제 화면 앞으로 간다', async () => {
    answerInProgress({ ...ORDER, pendingPaymentNumber: 'pay_9' })
    const { router } = renderPaymentPage({ route: '/products/1' })
    await go(router, PAYMENT_PATH)
    await advance(0)

    expect(router.state.location.pathname).toBe('/orders/7/payments/pay_9')
    expect(screen.getByText('결제 결과 화면')).toBeTruthy()
    expect(startRequests()).toHaveLength(0)

    await go(router, -1)
    expect(router.state.location.pathname).toBe('/products/1')
  })

  it('앞서 본 결과가 cache에 있어도 이 화면을 연 뒤의 조회를 기다려 판단한다', async () => {
    const { router } = renderPaymentPage()
    await advance(0)
    expect(payButton()).toBeTruthy()

    const later = deferred<InProgressOrder | null>()
    handleWith(IN_PROGRESS_ORDER, async () => inProgressOrderAnswer(await later.promise))
    await go(router, '/')
    await go(router, PAYMENT_PATH)
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    expect(payButton()).toBeNull()

    later.resolve({ ...ORDER, pendingPaymentNumber: 'pay_9' })
    await advance(0)
    expect(router.state.location.pathname).toBe('/orders/7/payments/pay_9')
  })

  it('결제창을 띄운 때, 결과 화면으로 간 뒤, 결제창을 닫은 뒤에 뒤로 가기·앞으로 가기·새로고침으로 들어오면 로딩이 끝나고 결제하기가 보인다', async () => {
    const first = renderPaymentPage({ route: '/products/1' })
    let { router } = first
    await go(router, PAYMENT_PATH)
    await advance(0)

    // 결제창을 띄운 채 떠났다가 앞으로 가기로 돌아온다.
    await clickPay()
    await advance(0)
    await go(router, -1)
    await go(router, 1)
    expect(router.state.location.pathname).toBe(PAYMENT_PATH)
    await advance(0)
    expect(payButton()).toBeTruthy()
    expect(checkout()).toBeNull()

    // 인증을 마쳐 결과 화면으로 간 뒤 뒤로 가기로 돌아오고, 한 번 더 누르면 결제 화면 밖으로 나간다.
    await clickPay()
    await advance(0)
    const returned = await returnFromPg(first, await authenticateInCheckout('pg-key-1'))
    router = returned.router
    expect(router.state.location.pathname).toBe(RESULT_PATH)
    await go(router, -1)
    await advance(0)
    expect(router.state.location.pathname).toBe(PAYMENT_PATH)
    expect(payButton()).toBeTruthy()
    await go(router, -1)
    expect(router.state.location.pathname).toBe('/products/1')

    // 결제창을 닫은 뒤 새로고침한다.
    await go(router, PAYMENT_PATH)
    await advance(0)
    await clickPay()
    await advance(0)
    await closeCheckout()
    returned.unmount()
    renderPaymentPage()
    await advance(0)
    expect(payButton()).toBeTruthy()
    expect(checkout()).toBeNull()
  })
})

describe('결제할 주문', () => {
  it('진행 중인 주문 조회에 그 주문이 없으면 결제할 수 있는 주문이 없다는 안내와 주문 내역 링크를 보인다', async () => {
    for (const inProgress of [null, OTHER_ORDER]) {
      answerInProgress(inProgress)
      const { unmount } = renderPaymentPage()
      await advance(0)

      expect(screen.getByText('결제할 수 있는 주문이 없습니다.')).toBeTruthy()
      expect(screen.getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')
      expect(payButton()).toBeNull()
      unmount()
    }
  })

  it('진행 중인 주문 조회가 3초 간격으로 3번 다시 불러도 실패하면 불러오지 못했다고 보이고 주문 내역 링크가 있고 결제하기가 없다', async () => {
    handleWith(IN_PROGRESS_ORDER, disconnect)
    renderPaymentPage()
    await advance(0)
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()

    await advance(8_999)
    expect(inProgressRequests()).toHaveLength(3)
    expect(screen.queryByText('주문을 불러오지 못했습니다.')).toBeNull()
    await advance(1)

    expect(inProgressRequests()).toHaveLength(4)
    expect(screen.getByText('주문을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')
    expect(payButton()).toBeNull()
  })
})

describe('계약과 다른 진행 중인 주문', () => {
  it.each([
    ['주문 금액이 0', { ...ORDER, totalPrice: 0 }],
    ['계약에 없는 주문 경로', { ...ORDER, orderSource: 'GIFT' }],
    ['품목이 없음', { ...ORDER, items: [] }],
  ])('%s이면 다시 부르지 않고 불러오지 못했다고 보이며 받은 값과 결제하기가 없다', async (_, order) => {
    answerInProgress(order)
    renderPaymentPage()
    await advance(60_000)

    expect(inProgressRequests()).toHaveLength(1)
    expect(screen.getByText('주문을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.queryByText('주문 번호 7')).toBeNull()
    expect(payButton()).toBeNull()
    expect(startRequests()).toHaveLength(0)
  })
})

describe('조회하다 로그인이 이어지지 않음', () => {
  const REISSUE = '/auth/reissue'
  const REJECTED = { status: 401, body: { code: 'REFRESH_TOKEN_REJECTED', message: '실패', data: null } }

  beforeEach(() => {
    useAuthStore.setState({ accessTokenExpiresAt: Date.now() })
  })

  it('재발급이 거부되면 로그인 화면으로 가고, 같은 회원으로 로그인하면 그 주문의 결제 화면으로 돌아온다', async () => {
    answerWith(REISSUE, REJECTED, REJECTED, REJECTED)
    const app = await openApp(PAYMENT_PATH)
    await advance(2_000)
    expect(screenOf(app).pathname).toBe('/login')
    expect(inProgressRequests()).toHaveLength(0)

    answerWith('/auth/login', loginAnswer(BUYER))
    fill({ 이메일: BUYER, 비밀번호: 'password' })
    await press(screen.getByRole('button', { name: '로그인' }))

    expect(screenOf(app).pathname).toBe(PAYMENT_PATH)
    expect(screen.getByText('주문 번호 7')).toBeTruthy()
    expect(payButton()).toBeTruthy()
  })

  it('재발급의 답을 받지 못하면 로그인 화면으로 가지 않고 주문을 불러오지 못했다고 보인다', async () => {
    handleWith(REISSUE, disconnect)
    const app = await openApp(PAYMENT_PATH)
    await advance(60_000)

    expect(screenOf(app).pathname).toBe(PAYMENT_PATH)
    expect(screen.getByText('주문을 불러오지 못했습니다.')).toBeTruthy()
    expect(payButton()).toBeNull()
    expect(inProgressRequests()).toHaveLength(0)
  })
})

/** mock 그대로 이 회원의 주문을 만든다. 오버핏 코튼 티셔츠는 29,000원이다. */
const createRealOrder = async (orderSource: InProgressOrder['orderSource'] = 'DIRECT') => {
  runMocksAsIs()
  const { orderId, totalPrice } = await createMockOrder(
    BUYER,
    { items: [{ productId: 1, quantity: 2 }], expectedAmount: 58000, orderSource },
    'order-key',
  )
  return { orderId, totalPrice, paymentPath: `/orders/${orderId}/payment` }
}

const clickLink = (name: string) =>
  act(() => {
    fireEvent.click(screen.getByRole('link', { name }))
  })

describe('주문 금액', () => {
  it('주문 뒤 상품 가격이 바뀌어도 결제 화면을 새로고침하면 진행 중인 주문의 주문 금액이 보이고, 결제창 금액도 같으며 주문 생성은 나가지 않는다', async () => {
    const { paymentPath } = await createRealOrder()
    changeMockProduct(1, { price: 30000 })
    const first = renderPaymentPage({ route: paymentPath })
    await advance(0)
    first.unmount()

    renderPaymentPage({ route: paymentPath })
    await advance(0)
    expect(screen.getAllByText('58,000원')).toHaveLength(2)
    expect(screen.queryByText('60,000원')).toBeNull()

    await clickPay()
    await advance(0)
    expect(within(checkout()!).getByText('58,000원')).toBeTruthy()
    expect(createRequests()).toHaveLength(0)
  })
})

describe('다시 주문하기', () => {
  it('결제 기한이 지난 뒤 결제하기를 누르면 더 결제할 수 없다는 안내와 상품 목록 링크 옆에 다시 주문하기가 보인다', async () => {
    const { paymentPath } = await createRealOrder()
    renderPaymentPage({ route: paymentPath })
    await advance(0)

    await advance(PAST_DEADLINE)
    await clickPay()
    await advance(0)

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('이 주문은 더 결제할 수 없습니다. 상품을 다시 주문해 주세요.')
    expect(within(alert).getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(within(alert).getByRole('link', { name: '다시 주문하기' }).getAttribute('href')).toBe('/order-sheet')
    expect(checkout()).toBeNull()
    expect(payButton()).toBeNull()
  })

  it('다시 주문하기를 누르면 그 주문의 상품·수량·주문 경로로 채운 주문서가 열리고, 결제하기는 앞 주문의 주문 경로로 주문한다', async () => {
    const { paymentPath, orderId } = await createRealOrder('CART')
    const { router } = renderPaymentPage({ route: paymentPath })
    await advance(0)
    await advance(PAST_DEADLINE)
    await clickPay()
    await advance(0)

    await clickLink('다시 주문하기')
    await advance(0)
    expect(router.state.location.pathname).toBe('/order-sheet')
    expect(router.state.location.state).toEqual({
      items: [{ productId: 1, quantity: 2 }],
      orderSource: 'CART',
      memberId: memberIdOf(BUYER),
    })
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()

    await clickPay()
    await advance(0)
    expect(createRequests().map(({ body }) => body)).toEqual([
      { items: [{ productId: 1, quantity: 2 }], expectedAmount: 58000, orderSource: 'CART' },
    ])
    const created = await getMockInProgressOrder(BUYER)
    expect(created?.orderId).not.toBe(orderId)
    expect(findMockProduct(1)?.stockQuantity).toBe(48)
  })

  it('다시 주문하기는 결제할 수 없는 주문이라는 거부에만 보인다', async () => {
    for (const code of ['ORDER_ALREADY_PAID', 'ORDER_NOT_FOUND', 'PAYMENT_RESULT_PENDING', 'INVALID_REQUEST']) {
      answerWith(START_PAYMENT, paymentErrorAnswer(code))
      const { unmount } = await openCheckout()
      expect(screen.getByRole('alert')).toBeTruthy()
      expect(screen.queryByRole('link', { name: '다시 주문하기' })).toBeNull()
      unmount()
    }
  })
})

describe('결제창에 넘기는 값', () => {
  it('결제 번호, 결제 시작 응답의 결제 금액, 상품 이름, 돌아올 주소뿐이고 회원 정보가 없다', async () => {
    handleWith(START_PAYMENT, async () => paymentAnswer({ ...START, amount: 12000 }))
    await openCheckout()
    await requestInCheckout()

    expect(loadTossPayments.mock.calls).toEqual([['test_gck_dummy']])
    expect(widgets.mock.calls).toEqual([[{ customerKey: ANONYMOUS }]])
    expect(setAmount.mock.calls).toEqual([[{ currency: 'KRW', value: 12000 }]])
    expect(renderPaymentWindow.mock.calls).toEqual([
      [{ orderName: '오버핏 코튼 티셔츠', variantKey: { paymentMethod: 'DEFAULT', agreement: 'AGREEMENT' } }],
    ])
    expect(requestPayment.mock.calls).toEqual([
      [
        {
          orderId: PAYMENT,
          orderName: '오버핏 코튼 티셔츠',
          successUrl: `${window.location.origin}${RESULT_PATH}`,
          failUrl: `${window.location.origin}${PAYMENT_PATH}`,
        },
      ],
    ])
  })

  it('상품이 여럿이고 이름이 길어도 결제창을 그릴 때와 결제를 요청할 때의 상품 이름이 같고 100자를 넘지 않는다', async () => {
    const [item] = ORDER.items
    answerInProgress({
      ...ORDER,
      totalPrice: 30000,
      items: [
        { ...item, productName: '가'.repeat(120) },
        { ...item, productId: 2 },
      ],
    })
    await openCheckout()
    const { orderName } = await requestInCheckout()

    expect(orderName).toHaveLength(100)
    expect(renderPaymentWindow.mock.lastCall?.[0].orderName).toBe(orderName)
  })
})

describe('결제창을 열지 못함', () => {
  const OPEN_FAILED = '결제창을 열지 못했습니다. 다시 결제해 주세요.'

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it.each([
    ['불러오지 못하면', () => loadTossPayments.mockRejectedValueOnce(new Error('불러오기 실패'))],
    ['그리지 못하면', () => renderPaymentWindow.mockRejectedValueOnce(new Error('그리기 실패'))],
  ])('%s 안내가 보이고 보낼 차례가 지워지며, 다시 누르면 새로 연다', async (_, fail) => {
    fail()
    await openCheckout()

    expect(alertText()).toBe(OPEN_FAILED)
    expect(checkout()).toBeNull()
    expect(recordOf()).toBeNull()

    await clickPay()
    await advance(0)
    expect(checkouts()).toHaveLength(1)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(recordOf()?.state).toBe('TO_SEND')
  })

  it('여는 동안 결제하기가 막히고, 10초 안에 열리지 않으면 안내가 보이며 늦게 뜬 결제창은 남지 않는다', async () => {
    let show!: () => void
    renderPaymentWindow.mockImplementationOnce(
      (params) => new Promise((resolve) => (show = () => resolve(showWindow(params)))),
    )
    await openCheckout()
    await advance(9_999)
    expect(payButton()).toHaveProperty('disabled', true)
    expect(screen.queryByRole('alert')).toBeNull()

    await advance(1)
    expect(alertText()).toBe(OPEN_FAILED)
    expect(payButton()).toHaveProperty('disabled', false)
    expect(recordOf()).toBeNull()

    show()
    await advance(0)
    expect(checkout()).toBeNull()
  })

  it('여는 중에 화면을 떠나면 늦게 뜬 결제창도 보낼 차례도 남지 않는다', async () => {
    let show!: () => void
    renderPaymentWindow.mockImplementationOnce(
      (params) => new Promise((resolve) => (show = () => resolve(showWindow(params)))),
    )
    const { router } = await openCheckout()
    expect(recordOf()?.state).toBe('TO_SEND')

    await go(router, '/')
    expect(recordOf()).toBeNull()
    show()
    await advance(0)
    expect(checkout()).toBeNull()
  })

  it('클라이언트 키가 비어 있으면 결제 시작을 보내지 않고 결제를 열 수 없다고 보인다', async () => {
    vi.stubEnv('VITE_TOSSPAYMENTS_CLIENT_KEY', '')
    await openCheckout()

    expect(alertText()).toBe('지금은 결제를 열 수 없습니다.')
    expect(startRequests()).toHaveLength(0)
    expect(loadTossPayments).not.toHaveBeenCalled()
    expect(payButton()).toHaveProperty('disabled', false)
  })
})

describe('페이지가 넘어가지 않은 채 결제창이 오류로 끝남', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it.each([
    'NEED_AGREEMENT_WITH_REQUIRED_TERMS',
    'NEED_CARD_PAYMENT_DETAIL',
    'NOT_SELECTED_PAYMENT_METHOD',
    'INVALID_METHOD_TRANSACTION',
  ])('결제창 안에서 고칠 수 있는 %s면 결제창과 보낼 차례가 남고 안내가 없다', async (code) => {
    await openCheckout()
    await failInCheckout(code)

    expect(checkout()).toBeTruthy()
    expect(recordOf()?.state).toBe('TO_SEND')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([
    ['USER_CANCEL', undefined],
    ['REJECT_CARD_COMPANY', '카드사가 결제를 거절했습니다. 다른 카드나 결제수단으로 다시 결제해 주세요.'],
    ['SOMETHING_NEW', '결제하지 못했습니다. 다시 결제해 주세요.'],
  ])('%s면 결제창과 보낼 차례가 없어지고 웹이 정한 이유만 보인다', async (code, reason) => {
    const { router } = await openCheckout()
    await failInCheckout(code)

    expect(checkout()).toBeNull()
    expect(recordOf()).toBeNull()
    expect(alertText()).toBe(reason)
    expect(router.state.location.pathname).toBe(PAYMENT_PATH)
    expect(payButton()).toHaveProperty('disabled', false)
  })
})

describe('결제사가 실패로 돌려보냄', () => {
  const MESSAGE = '주소에 실린 문구'
  const FAILED_PATH = `${PAYMENT_PATH}?code=PAY_PROCESS_ABORTED&message=${encodeURIComponent(MESSAGE)}&orderId=${PAYMENT}`
  const REASON = '결제하지 못했습니다. 다시 결제해 주세요.'

  it.each([
    ['PAY_PROCESS_CANCELED', undefined],
    ['USER_CANCEL', undefined],
    ['REJECT_CARD_COMPANY', '카드사가 결제를 거절했습니다. 다른 카드나 결제수단으로 다시 결제해 주세요.'],
    ['PAY_PROCESS_ABORTED', REASON],
  ])('%s면 그 주문의 결제 화면이 열리고 웹이 정한 이유만 보이며, 새로고침해도 결제하기가 남아 있다', async (code, reason) => {
    const opened = await openApp('/orders', PAYMENT_PATH)
    await clickPay()
    await advance(0)
    expect(recordOf()?.state).toBe('TO_SEND')

    const app = await reopenApp(opened, await rejectInCheckout(code, MESSAGE))

    expect(screenOf(app)).toMatchObject({ pathname: PAYMENT_PATH, search: '' })
    expect(alertText()).toBe(reason)
    expect(screen.queryByText(MESSAGE)).toBeNull()
    expect(payButton()).toBeTruthy()
    expect(checkout()).toBeNull()
    expect(recordOf()).toBeNull()

    await refresh(app)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(payButton()).toBeTruthy()
    expect(approveRequests()).toHaveLength(0)
  })

  it('이 주문의 보낼 차례만 지우고 이미 보낸 승인 요청과 다른 주문의 기록은 남긴다', async () => {
    const store = usePaymentApprovalStore.getState()
    store.markToSend('pay_1', 7)
    store.markToSend('pay_other', 8)
    store.markUnknown('pay_sent', { paymentKey: 'k', amount: 15000 })
    store.markPgUnavailable('pay_down', store.markUnknown('pay_down', { paymentKey: 'k', amount: 15000 }).requestId)
    store.markNotProcessed('pay_lost', store.markUnknown('pay_lost', { paymentKey: 'k', amount: 15000 }).requestId)

    await openApp(FAILED_PATH)

    const states = ['pay_1', 'pay_other', 'pay_sent', 'pay_down', 'pay_lost'].map((number) => recordOf(number)?.state)
    expect(states).toEqual([undefined, 'TO_SEND', 'UNKNOWN', 'PG_UNAVAILABLE', 'NOT_PROCESSED'])
  })

  it('구매자가 그만둬 결제사가 주문 번호를 붙이지 않아도 이 주문의 보낼 차례를 지운다', async () => {
    usePaymentApprovalStore.getState().markToSend('pay_1', 7)
    await openApp(`${PAYMENT_PATH}?code=PAY_PROCESS_CANCELED&message=x`)

    expect(recordOf()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('실패 코드 없이 열면 보낼 차례를 건드리지 않는다', async () => {
    usePaymentApprovalStore.getState().markToSend('pay_1', 7)
    await openApp(PAYMENT_PATH)

    expect(recordOf()?.state).toBe('TO_SEND')
  })

  it('주소에서 결제사가 붙인 값만 빼고 방문 기록을 늘리지 않는다', async () => {
    const app = await openApp('/orders', `${FAILED_PATH}&from=checkout`)
    expect(screenOf(app)).toMatchObject({ pathname: PAYMENT_PATH, search: '?from=checkout' })

    await goBack(app)
    expect(screenOf(app).pathname).toBe('/orders')
  })

  it('안내는 결제하기를 누르면 사라지고, 결제창을 닫아도 다시 보이지 않는다', async () => {
    await openApp(FAILED_PATH)
    expect(alertText()).toBe(REASON)

    await clickPay()
    await advance(0)
    expect(checkout()).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()

    await closeCheckout()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('주문을 불러오는 중이거나 불러오지 못했을 때도 안내가 함께 보인다', async () => {
    handleWith(IN_PROGRESS_ORDER, disconnect)
    await openApp(FAILED_PATH)
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    expect(alertText()).toBe(REASON)

    await advance(9_000)
    expect(screen.getByText('주문을 불러오지 못했습니다.')).toBeTruthy()
    expect(alertText()).toBe(REASON)
  })

  it('결제할 주문이 없을 때도 안내가 함께 보인다', async () => {
    answerInProgress(null)
    await openApp(FAILED_PATH)

    expect(screen.getByText('결제할 수 있는 주문이 없습니다.')).toBeTruthy()
    expect(alertText()).toBe(REASON)
  })
})

describe('브라우저가 되살린 결제 화면', () => {
  it('결제창과 보낼 차례가 없어지고 주문을 다시 조회해 결제하기를 보인다', async () => {
    await openApp(PAYMENT_PATH)
    await clickPay()
    await advance(0)
    expect(checkout()).toBeTruthy()
    const queried = inProgressRequests().length

    await restoreFromCache(true)

    expect(checkout()).toBeNull()
    expect(recordOf()).toBeNull()
    expect(inProgressRequests()).toHaveLength(queried + 1)
    expect(payButton()).toHaveProperty('disabled', false)
    expect(startRequests()).toHaveLength(1)
  })

  it('그사이 결제 결과를 확인하게 됐으면 그 결제의 결제 결과 화면으로 간다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'PENDING' }))
    const app = await openApp(PAYMENT_PATH)
    await clickPay()
    await advance(0)

    answerInProgress({ ...ORDER, pendingPaymentNumber: PAYMENT })
    await restoreFromCache(true)

    expect(screenOf(app).pathname).toBe(RESULT_PATH)
  })

  it('처음 연 것이면 결제창을 그대로 둔다', async () => {
    await openApp(PAYMENT_PATH)
    await clickPay()
    await advance(0)

    await restoreFromCache(false)

    expect(checkout()).toBeTruthy()
    expect(recordOf()?.state).toBe('TO_SEND')
  })
})
