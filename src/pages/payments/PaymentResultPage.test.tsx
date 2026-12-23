import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager, type QueryClient } from '@tanstack/react-query'
import { type InitialEntry, type RouteObject } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { type InProgressOrder } from '../../api/orders'
import { type Payment, type PaymentStart } from '../../api/payments'
import { createMockOrder, findMockOrder, resetMockOrders } from '../../mocks/orders'
import {
  MOCK_FAILURE_REASON,
  createMockPaymentKey,
  getMockPayment,
  startMockPayment,
  type MockApprovalCaseId,
  type MockPendingOutcome,
} from '../../mocks/payments'
import { changeMockProduct, resetMockProducts } from '../../mocks/products'
import { useAuthStore } from '../../store/authStore'
import { usePaymentApprovalStore, type ApprovalRecord } from '../../store/paymentApprovalStore'
import { routes } from '../../router'
import { alertText, fill, goBack, openApp, press, refresh, restoreFromCache, screenOf } from '../../test/app'
import { NO_ANSWER, answerWith, disconnect, handleWith, type Answer, type Handler } from '../../test/authServer'
import { historyOf } from '../../test/history'
import { answerAsMember, loginAnswer, signIn } from '../../test/member'
import {
  APPROVE_PAYMENT,
  GET_PAYMENT,
  IN_PROGRESS_ORDER,
  START_PAYMENT,
  answerMockOrders,
  answerMockPayments,
  approvals,
  approveInMock,
  approveRequests,
  createRequests,
  inProgressOrderAnswer,
  paymentAnswer,
  paymentErrorAnswer,
  paymentKeys,
  paymentRequests,
  queriedNumbers,
  startRequests,
} from '../../test/orders'
import { renderWithProviders } from '../../test/render'
import {
  authenticateInCheckout,
  checkout,
  checkouts,
  closeCheckout,
  leavePage,
  loadTossPayments,
  requestInCheckout,
  resetTossSdk,
} from '../../test/tossSdk'
import PaymentPage from './PaymentPage'
import PaymentResultPage from './PaymentResultPage'

vi.mock('@tosspayments/tosspayments-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tosspayments/tosspayments-sdk')>()),
  ...(await import('../../test/tossSdk')).fakeTossSdk,
}))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const STORAGE_KEY = 'paymentApprovalRecords'
const BUYER = 'buyer@example.com'
const PAYMENT = 'pay_1'
const RESULT_PATH = `/orders/7/payments/${PAYMENT}`
const KEY = 'mock.SUCCEEDED.SUCCEEDED.key-1'
const AMOUNT = 15000
const RESULT_WITH_KEY = `${RESULT_PATH}?paymentKey=${KEY}&amount=${AMOUNT}`
const ORDER: InProgressOrder = {
  orderId: 7,
  totalPrice: 15000,
  orderSource: 'DIRECT',
  items: [{ productId: 1, productName: '오버핏 코튼 티셔츠', unitPrice: 15000, quantity: 1 }],
}
const READY: Payment = { paymentNumber: PAYMENT, status: 'READY' }
const PENDING: Payment = { paymentNumber: PAYMENT, status: 'PENDING' }
const SUCCEEDED: Payment = { paymentNumber: PAYMENT, status: 'SUCCEEDED' }
const FAILED: Payment = { paymentNumber: PAYMENT, status: 'FAILED' }
const REJECTED: Payment = { paymentNumber: PAYMENT, status: 'REJECTED', refundAmount: 15000 }
const EXPIRED: Payment = { paymentNumber: PAYMENT, status: 'EXPIRED' }
const NEXT_START: PaymentStart = { paymentNumber: 'pay_2', status: 'READY', amount: 15000 }

const TEXT = {
  confirming: '결제 결과를 확인하고 있습니다.',
  pendingDetail: '확인이 끝나면 이 화면이 바뀝니다.',
  pgUnavailable: '결제사 장애로 결제하지 못했습니다.',
  pgUnavailableDetail: '이 요청으로는 결제되지 않았고 돈이 빠지지 않았습니다. 다시 보내거나 다시 결제해 주세요.',
  notProcessed: '결제 요청이 처리되지 않았습니다.',
  notProcessedDetail: '로그인이 끊겨 이 요청으로는 결제되지 않았습니다. 다시 보내거나 다시 결제해 주세요.',
  unconfirmed: '결제 결과를 아직 확인하지 못했습니다.',
  succeeded: '주문이 완료되었습니다.',
  failed: '결제에 실패했습니다.',
  failedWithoutReason: '결제에 실패했습니다. 다시 결제해 주세요.',
  rejected: '결제가 성립하지 않았습니다.',
  closed: '이 결제는 끝났습니다.',
  ready: '결제 대기 중입니다.',
  notFound: '결제를 찾을 수 없습니다.',
  notPayable: '이 주문은 더 결제할 수 없습니다. 상품을 다시 주문해 주세요.',
  invalid: '요청을 처리할 수 없습니다.',
  loadFailed: '결제 결과를 불러오지 못했습니다.',
  resendFailed: '지금은 결제 결과를 확인할 수 없습니다. 잠시 뒤 다시 눌러 주세요.',
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const recordOf = (paymentNumber = PAYMENT) => usePaymentApprovalStore.getState().getRecord(paymentNumber)
const markToSend = (paymentNumber = PAYMENT, orderId = 7) =>
  usePaymentApprovalStore.getState().markToSend(paymentNumber, orderId)

/** 다른 탭이 바꾼 것처럼 store를 거치지 않고 저장소를 바꾼다. */
function writeRecord(paymentNumber: string, record: ApprovalRecord | null) {
  const map = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, ApprovalRecord>
  if (record) map[paymentNumber] = record
  else delete map[paymentNumber]
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
}

const unknownRecord = (): Extract<ApprovalRecord, { requestId: string }> => ({
  state: 'UNKNOWN',
  requestId: 'earlier-request',
  writtenAt: Date.now(),
  paymentKey: KEY,
  amount: AMOUNT,
})

let setItemSpy: MockInstance<Storage['setItem']> | undefined

/** 조건에 맞는 값을 쓸 때 저장소 쓰기가 실패한다. */
function failWrites(when: (value: string) => boolean = () => true) {
  const setItem = Storage.prototype.setItem
  setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (when(value)) throw new DOMException('저장 공간이 부족합니다', 'QuotaExceededError')
    setItem.call(this, key, value)
  })
}

const restoreWrites = () => {
  setItemSpy?.mockRestore()
  setItemSpy = undefined
}

const answerInProgress = (order: InProgressOrder | null) =>
  handleWith(IN_PROGRESS_ORDER, async () => inProgressOrderAnswer(order))

/** 주문과 결제를 정해 둔 응답이 아니라 mock 그대로 돌린다. */
const runMocksAsIs = () => {
  answerMockOrders()
  answerMockPayments()
}

/** mock 그대로 주문을 만들고 결제를 시작해, 결제창을 열기 직전처럼 보낼 차례를 기록한다. */
let buyerSeq = 0

/** 회원마다 진행 중인 주문은 하나라 부를 때마다 새 회원으로 로그인해 주문한다. */
async function startRealPayment() {
  const buyer = `buyer-${++buyerSeq}@example.com`
  signIn(buyer)
  const { orderId } = await createMockOrder(
    buyer,
    { items: [{ productId: 1, quantity: 1 }], expectedAmount: 29000, orderSource: 'DIRECT' },
    'order-key',
  )
  const started = await startMockPayment(buyer, { orderId, provider: 'TOSSPAYMENTS' }, `key-${orderId}`)
  markToSend(started.paymentNumber, orderId)
  const resultPath = `/orders/${orderId}/payments/${started.paymentNumber}`
  const withKey = (caseId: MockApprovalCaseId, pendingOutcome?: MockPendingOutcome) => {
    const search = new URLSearchParams({
      paymentKey: createMockPaymentKey(caseId, pendingOutcome),
      amount: String(started.amount),
    })
    return `${resultPath}?${search}`
  }
  return { buyer, orderId, paymentNumber: started.paymentNumber, amount: started.amount, resultPath, withKey }
}

/** 이 주문에 마지막으로 시작한 결제 */
const latestPaymentOf = (buyer: string, orderId: number) => findMockOrder(buyer, orderId)!.attempts.at(-1)!.payment

const OTHER_SCREENS: RouteObject[] = [
  { path: '/orders/:orderId/payment', element: <PaymentPage /> },
  { path: '/orders', element: <p>주문 내역 화면</p> },
  { path: '/order-sheet', element: <p>주문서 화면</p> },
  { path: '/', element: <p>상품 목록 화면</p> },
]

/** 새로고침과 다른 탭은 `queryClient`를 생략해 새로 만든다. 방문 기록의 state를 실으려면 `{ pathname, state }`로 준다. */
function renderResult({
  route = RESULT_PATH,
  queryClient,
}: { route?: InitialEntry | InitialEntry[]; queryClient?: QueryClient } = {}) {
  return renderWithProviders(<PaymentResultPage />, {
    route,
    path: '/orders/:orderId/payments/:paymentNumber',
    routes: OTHER_SCREENS,
    queryClient,
  })
}

type Router = ReturnType<typeof renderResult>['router']

const go = (router: Router, to: string | number) =>
  act(async () => {
    if (typeof to === 'number') await router.navigate(to)
    else await router.navigate(to)
  })

const shown = (text: string) => screen.queryByText(text) !== null

const resendButton = () => screen.queryByRole('button', { name: '다시 보내기' })
const repayButton = () => screen.queryByRole('button', { name: '다시 결제하기' })
const ordersLinks = () => screen.queryAllByRole('link', { name: '주문 내역' })
const productsLinks = () => screen.queryAllByRole('link', { name: '상품 목록' })

const click = (button: HTMLElement | null) =>
  act(() => {
    fireEvent.click(button!)
  })

/** 결제창에서 인증을 마쳐 결제사가 돌려보낸 주소로 페이지가 새로 열린다. */
async function payInCheckout(rendered: ReturnType<typeof renderResult>, caseId: MockApprovalCaseId = 'SUCCEEDED') {
  const url = await authenticateInCheckout(createMockPaymentKey(caseId))
  await leavePage(rendered)
  const next = renderResult({ route: [...historyOf(rendered.router), url] })
  await advance(0)
  return next
}

const searchOf = (router: Router) => new URLSearchParams(router.state.location.search)

beforeEach(() => {
  resetMockOrders()
  resetMockProducts()
  resetTossSdk()
  vi.useFakeTimers()
  localStorage.clear()
  answerInProgress(ORDER)
  handleWith(START_PAYMENT, async () => paymentAnswer(NEXT_START))
  signIn(BUYER)
  answerAsMember()
})

afterEach(() => {
  restoreWrites()
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

describe('승인 요청', () => {
  it('인증을 마치고 처음 열면 승인 요청이 한 번 나가고, 답을 받기 전에는 완료가 아닌 승인 확인 중과 주문 내역 링크를 보인다', async () => {
    markToSend()
    const answer = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => answer.promise)
    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    expect(approveRequests()).toHaveLength(1)
    expect(approvals()).toContainEqual([PAYMENT, { paymentKey: KEY, amount: AMOUNT }])
    expect(shown(TEXT.confirming)).toBe(true)
    expect(shown(TEXT.succeeded)).toBe(false)
    expect(ordersLinks()).toHaveLength(1)

    answer.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)

    expect(shown(TEXT.succeeded)).toBe(true)
    expect(ordersLinks()[0].getAttribute('href')).toBe('/orders')
    expect(productsLinks()[0].getAttribute('href')).toBe('/')
    expect(repayButton()).toBeNull()
    expect(approveRequests()).toHaveLength(1)
  })

  it('승인 요청 중에 떠났다 돌아온 화면은 승인 확인 중을 보이다가 첫 요청의 답으로 결과를 보인다', async () => {
    markToSend()
    const answer = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => answer.promise)
    const { router } = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    await go(router, '/orders')
    await go(router, -1)
    await advance(0)
    expect(shown(TEXT.confirming)).toBe(true)
    expect(resendButton()).toBeNull()
    expect(paymentRequests()).toHaveLength(0)

    answer.resolve(paymentAnswer({ ...FAILED, failureReason: '한도를 넘었습니다.' }))
    await advance(0)

    expect(shown('한도를 넘었습니다.')).toBe(true)
    expect(approveRequests()).toHaveLength(1)
  })

  it('결제 번호가 바뀌면 바뀐 결제의 기록대로 다시 판단한다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { router } = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expect(shown(TEXT.succeeded)).toBe(true)

    markToSend('pay_2')
    answerWith(APPROVE_PAYMENT, paymentAnswer({ paymentNumber: 'pay_2', status: 'FAILED' }))
    await go(router, `/orders/7/payments/pay_2?paymentKey=${KEY}&amount=${AMOUNT}`)
    await advance(0)
    expect(approvals().at(-1)).toEqual(['pay_2', { paymentKey: KEY, amount: AMOUNT }])
    expect(shown(TEXT.failedWithoutReason)).toBe(true)

    handleWith(GET_PAYMENT, async () => paymentAnswer({ paymentNumber: 'pay_3', status: 'READY' }))
    await go(router, `/orders/7/payments/pay_3?paymentKey=${KEY}&amount=${AMOUNT}`)
    await advance(0)
    expect(approveRequests()).toHaveLength(2)
    expect(queriedNumbers()).toContain('pay_3')
    expect(shown(TEXT.unconfirmed)).toBe(true)
  })

  it('결제 대기가 아닌 상태를 받으면 기록이 지워지고 주소에서 결제 키와 금액이 빠지며, 그 뒤 앞뒤로 오가거나 새로고침해도 승인 요청이 나가지 않는다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { router, unmount } = renderResult({ route: '/' })
    await go(router, `${RESULT_WITH_KEY}&from=checkout`)
    await advance(0)

    expect(shown(TEXT.succeeded)).toBe(true)
    expect(recordOf()).toBeNull()
    expect(router.state.location.pathname).toBe(RESULT_PATH)
    expect(searchOf(router).has('paymentKey')).toBe(false)
    expect(searchOf(router).has('amount')).toBe(false)
    expect(searchOf(router).get('from')).toBe('checkout')

    // 방문 기록 항목을 바꿔치기해 결제 키가 있던 항목으로 돌아가지 않는다.
    await go(router, -1)
    expect(router.state.location.pathname).toBe('/')
    await go(router, 1)
    await advance(0)
    expect(searchOf(router).has('paymentKey')).toBe(false)
    expect(shown(TEXT.succeeded)).toBe(true)

    // 브라우저의 방문 기록에 남은 결제 키 주소로 새로고침해도 보내지 않는다.
    unmount()
    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expect(shown(TEXT.succeeded)).toBe(true)
    expect(approveRequests()).toHaveLength(1)
  })

  it('응답이 오기 전에 화면을 떠났으면 늦게 온 응답이 지금 화면의 주소를 바꾸지 않고 기록에는 반영된다', async () => {
    markToSend()
    const answer = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => answer.promise)
    const { router } = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    await go(router, '/orders?page=2')
    answer.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)

    expect(router.state.location.pathname).toBe('/orders')
    expect(router.state.location.search).toBe('?page=2')
    expect(recordOf()).toBeNull()
  })
})

describe('승인 요청 기록', () => {
  it('새로고침하거나 같은 브라우저의 다른 탭에서 다시 열면 승인 요청이 나가지 않고 결제 상태를 조회해 보인다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const first = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    first.unmount()

    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(resendButton()).toBeTruthy()
  })

  it('기록이 없으면 결제 키가 있는 주소를 열어도 승인 요청이 나가지 않고 아직 확인하지 못함과 다시 보내기를 보인다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    expect(approveRequests()).toHaveLength(0)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(repayButton()).toBeTruthy()

    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    await click(resendButton())
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(approvals()).toContainEqual([PAYMENT, { paymentKey: KEY, amount: AMOUNT }])
    expect(shown(TEXT.succeeded)).toBe(true)
  })

  it('결과를 모름 쓰기에 실패하면 저절로 보내지 않고, 다시 보내기는 기록을 지운 채 한 번 나가며 저장이 회복된 뒤 다시 열어도 나가지 않고 결제사 장애도 보이지 않는다', async () => {
    markToSend()
    failWrites((value) => value.includes('"UNKNOWN"'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const first = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expect(approveRequests()).toHaveLength(0)
    expect(shown(TEXT.unconfirmed)).toBe(true)

    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    await click(resendButton())
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(recordOf()).toBeNull()
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(shown(TEXT.pgUnavailable)).toBe(false)

    restoreWrites()
    first.unmount()
    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(shown(TEXT.pgUnavailable)).toBe(false)
  })

  it('기록을 바꾸지도 지우지도 못하면 다시 보내기가 나가지 않고 잠시 뒤 다시 눌러 달라고 보인다', async () => {
    markToSend()
    failWrites()
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    await click(resendButton())
    await advance(0)
    expect(approveRequests()).toHaveLength(0)
    expect(screen.getByRole('alert').textContent).toBe(TEXT.resendFailed)
  })

  it('결제 키를 주소, 기록, 이 탭의 승인 요청 어디서도 찾지 못하면 다시 보내기가 보이지 않고 승인 요청이 나가지 않는다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderResult()
    await advance(0)
    expect(shown(TEXT.unconfirmed)).toBe(true)

    writeRecord(PAYMENT, null)
    await click(resendButton())
    await advance(0)

    expect(approveRequests()).toHaveLength(0)
    expect(resendButton()).toBeNull()
    expect(shown(TEXT.ready)).toBe(true)
  })

  it('앞 화면이 기록을 바꾼 뒤 다른 화면이 같은 주소를 열면 승인 요청이 나가지 않는다', async () => {
    markToSend()
    answerWith(APPROVE_PAYMENT, () => deferred<Answer>().promise)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    const other = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    expect(approveRequests()).toHaveLength(1)
    expect(within(other.container).getByText(TEXT.unconfirmed)).toBeTruthy()
  })
})

describe('결과를 모름', () => {
  it('승인 요청이 응답을 못 받으면 다시 보내지 않고 조회해, 결제 대기면 아직 확인하지 못함을 보이다가 이어 조회한 상태로 바뀐다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, disconnect)
    const later = deferred<Answer>()
    answerWith(GET_PAYMENT, paymentAnswer(READY))
    answerWith(GET_PAYMENT, () => later.promise)
    const { router } = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    expect(paymentRequests()).toHaveLength(1)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(resendButton()).toBeTruthy()
    expect(repayButton()).toBeTruthy()
    expect(ordersLinks().length).toBeGreaterThan(0)
    expect(searchOf(router).get('paymentKey')).toBe(KEY)

    // 이어 조회하는 동안 앞 상태가 그대로다.
    await advance(3_000)
    expect(paymentRequests()).toHaveLength(2)
    expect(shown(TEXT.unconfirmed)).toBe(true)

    later.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)
    expect(shown(TEXT.succeeded)).toBe(true)
    expect(searchOf(router).has('paymentKey')).toBe(false)

    await advance(30_000)
    expect(paymentRequests()).toHaveLength(2)
    expect(approveRequests()).toHaveLength(1)
  })

  it('승인 요청이 10초를 넘기면 다시 보내지 않고 조회해 아직 확인하지 못함을 보이다가 바뀐 상태를 보이고, 그 전에 다시 열어도 승인 요청이 나가지 않는다', async () => {
    markToSend()
    answerWith(APPROVE_PAYMENT, NO_ANSWER)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const first = renderResult({ route: RESULT_WITH_KEY })
    await advance(9_999)
    expect(shown(TEXT.confirming)).toBe(true)
    expect(paymentRequests()).toHaveLength(0)
    await advance(1)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    first.unmount()

    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(resendButton()).toBeTruthy()
    expect(repayButton()).toBeTruthy()

    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    await advance(3_000)
    expect(shown(TEXT.succeeded)).toBe(true)
    expect(approveRequests()).toHaveLength(1)
  })

  it('INTERNAL_ERROR, 계약에 없는 응답, 어긋난 성공 응답을 받아도 결과를 모름으로 보고 기록과 주소의 결제 키를 그대로 둔다', async () => {
    const answers: Handler[] = [
      async () => paymentErrorAnswer('INTERNAL_ERROR'),
      async () => paymentErrorAnswer('ORDER_ALREADY_PAID'),
      async () => paymentAnswer(READY),
      async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'DONE' }),
      async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'REJECTED' }),
      async () => paymentAnswer({ ...SUCCEEDED, paymentNumber: 'pay_other' }),
    ]
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    for (const answer of answers) {
      localStorage.clear()
      signIn(BUYER)
      markToSend()
      answerWith(APPROVE_PAYMENT, answer)
      const { router, unmount } = renderResult({ route: RESULT_WITH_KEY })
      await advance(0)

      expect(shown(TEXT.unconfirmed)).toBe(true)
      expect(recordOf()?.state).toBe('UNKNOWN')
      expect(searchOf(router).get('paymentKey')).toBe(KEY)
      unmount()
    }
  })

  it('결제 상태 조회가 3초 간격으로 3번 다시 불러도 실패하면 아직 확인하지 못함을 보이고 이어 조회한다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, disconnect)
    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expect(shown(TEXT.confirming)).toBe(true)

    await advance(9_000)
    expect(paymentRequests()).toHaveLength(4)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(resendButton()).toBeTruthy()

    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
    await advance(3_000)
    expect(shown(TEXT.failedWithoutReason)).toBe(true)
  })

  it('다시 보내기는 같은 결제 키와 금액으로 나가고, 결제 키 없는 주소로 다시 열어도 기록의 결제 키로 다시 보내 완료를 본다', async () => {
    markToSend()
    answerWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const first = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    first.unmount()

    renderResult()
    await advance(0)
    expect(shown(TEXT.unconfirmed)).toBe(true)

    answerWith(APPROVE_PAYMENT, paymentAnswer(SUCCEEDED))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    await click(resendButton())
    await advance(0)
    expect(approveRequests()).toHaveLength(2)
    expect(approvals().at(-1)).toEqual([PAYMENT, { paymentKey: KEY, amount: AMOUNT }])
    expect(shown(TEXT.succeeded)).toBe(true)
  })

  it('다시 보내기를 연달아 눌러도 한 번 나가고, 응답 전에는 3초가 넘게 지나도 조회가 나가지 않는다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderResult()
    await advance(0)
    const calls = paymentRequests().length

    const answer = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => answer.promise)
    const button = resendButton()
    await act(() => {
      fireEvent.click(button!)
      fireEvent.click(button!)
    })
    await advance(5_000)

    expect(approveRequests()).toHaveLength(1)
    expect(shown(TEXT.confirming)).toBe(true)
    expect(resendButton()).toBeNull()
    expect(paymentRequests()).toHaveLength(calls)

    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    answer.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)
    expect(shown(TEXT.succeeded)).toBe(true)
  })

  it.each([
    ['결제사 장애', 'PAYMENT_PG_UNAVAILABLE'],
    ['로그인이 필요하다는 응답', 'UNAUTHORIZED'],
  ])('결과를 모르는 채 다시 보낸 승인 요청이 %s을 받으면 결제되지 않았다고 보이지 않고 아직 확인하지 못함을 보인다', async (_, code) => {
    markToSend()
    answerWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    answerWith(APPROVE_PAYMENT, paymentErrorAnswer(code))
    await click(resendButton())
    await advance(0)

    expect(approveRequests()).toHaveLength(2)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(shown(TEXT.pgUnavailable)).toBe(false)
    expect(shown(TEXT.notProcessed)).toBe(false)
    expect(recordOf()?.state).toBe('UNKNOWN')
  })

  it('결과를 모르게 된 승인 요청마다 30초 동안 조회하고 멈추며, 다시 보내기로 다시 결과를 모르게 되면 새로 센다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderResult({ route: RESULT_WITH_KEY })
    await advance(30_000)
    const calls = paymentRequests().length
    expect(calls).toBeGreaterThan(5)

    await advance(30_000)
    expect(paymentRequests()).toHaveLength(calls)
    expect(shown(TEXT.unconfirmed)).toBe(true)

    await click(resendButton())
    await advance(0)
    await advance(3_000)
    expect(paymentRequests().length).toBeGreaterThan(calls + 1)
  })

  it('오프라인에서 다시 보내기를 누르면 곧바로 결과를 모를 때의 화면이 되고, 떠난 뒤 연결이 돌아와도 더 나가지 않는다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { router } = renderResult()
    await advance(0)

    onlineManager.setOnline(false)
    handleWith(APPROVE_PAYMENT, disconnect)
    await click(resendButton())
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(shown(TEXT.unconfirmed)).toBe(true)

    await go(router, '/orders')
    onlineManager.setOnline(true)
    await advance(60_000)
    expect(approveRequests()).toHaveLength(1)
  })
})

describe('결제사 장애', () => {
  it('결제사 장애를 받으면 돈이 빠지지 않았다는 안내와 다시 보내기, 다시 결제하는 부분을 보이고 저절로 다시 보내지 않으며, 다시 보내 완료를 본다', async () => {
    runMocksAsIs()
    const { withKey } = await startRealPayment()
    renderResult({ route: withKey('PG_UNAVAILABLE') })
    await advance(0)

    expect(shown(TEXT.pgUnavailable)).toBe(true)
    expect(shown(TEXT.pgUnavailableDetail)).toBe(true)
    expect(resendButton()).toBeTruthy()
    expect(repayButton()).toBeTruthy()
    expect(ordersLinks().length).toBeGreaterThan(0)

    const queried = paymentRequests().length
    await advance(60_000)
    expect(approveRequests()).toHaveLength(1)
    expect(paymentRequests()).toHaveLength(queried)
    expect(shown(TEXT.pgUnavailable)).toBe(true)

    await click(resendButton())
    await advance(0)
    expect(approveRequests()).toHaveLength(2)
    expect(shown(TEXT.succeeded)).toBe(true)
  })

  it('결제사 장애를 받은 화면을 새로고침하거나 다른 탭에서 열어도 승인 요청이 나가지 않고 결제사 장애를 보인다', async () => {
    runMocksAsIs()
    const { withKey, resultPath } = await startRealPayment()
    const route = withKey('PG_UNAVAILABLE')
    const first = renderResult({ route })
    await advance(0)
    expect(shown(TEXT.pgUnavailable)).toBe(true)
    first.unmount()

    const reloaded = renderResult({ route })
    await advance(0)
    expect(shown(TEXT.pgUnavailable)).toBe(true)
    reloaded.unmount()

    renderResult({ route: resultPath })
    await advance(60_000)
    expect(shown(TEXT.pgUnavailable)).toBe(true)
    expect(resendButton()).toBeTruthy()
    expect(approveRequests()).toHaveLength(1)
  })

  it('결제사 장애를 받은 화면에서 다시 결제하면 주소가 바뀌지 않은 채 결제창이 열리고, 인증을 마치면 새 결제의 결과 화면에서 완료를 본다', async () => {
    runMocksAsIs()
    const { buyer, withKey, orderId, paymentNumber } = await startRealPayment()
    const rendered = renderResult({ route: withKey('PG_UNAVAILABLE') })
    let { router } = rendered
    await advance(0)
    const before = router.state.location

    await click(repayButton())
    await advance(0)
    expect(startRequests().map(({ body }) => body)).toEqual([{ orderId, provider: 'TOSSPAYMENTS' }])
    expect(paymentKeys()[0]).toEqual(expect.any(String))
    expect(checkout()).toBeTruthy()
    expect(router.state.location.pathname).toBe(before.pathname)
    expect(router.state.location.search).toBe(before.search)

    router = (await payInCheckout(rendered)).router
    const next = latestPaymentOf(buyer, orderId)
    expect(next.paymentNumber).not.toBe(paymentNumber)
    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payments/${next.paymentNumber}`)
    expect(shown(TEXT.succeeded)).toBe(true)
  })

  it('서버가 결제사 장애를 돌려줬지만 그 응답을 받지 못한 화면을 다시 열면 승인 요청이 나가지 않고 아직 확인하지 못함과 다시 보내기, 다시 결제하는 부분을 보인다', async () => {
    runMocksAsIs()
    const { buyer, withKey, paymentNumber } = await startRealPayment()
    answerWith(APPROVE_PAYMENT, async (request) => {
      await approveInMock(request)
      return disconnect(request)
    })
    const route = withKey('PG_UNAVAILABLE')
    const first = renderResult({ route })
    await advance(0)
    first.unmount()

    renderResult({ route })
    await advance(60_000)
    expect(approveRequests()).toHaveLength(1)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(shown(TEXT.pgUnavailable)).toBe(false)
    expect(resendButton()).toBeTruthy()
    expect(repayButton()).toBeTruthy()
    expect((await getMockPayment(buyer, paymentNumber)).status).toBe('READY')
  })

  it('다른 탭에서 다시 보내 결과를 모르게 되면 앞 탭으로 돌아올 때 아직 확인하지 못함으로 바뀌고, 가리지 않은 채 앞 탭에서 눌러도 기록을 다시 읽는다', async () => {
    markToSend()
    answerWith(APPROVE_PAYMENT, paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const front = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    const inFront = within(front.container)
    expect(inFront.getByText(TEXT.pgUnavailable)).toBeTruthy()

    const other = renderResult()
    await advance(0)
    const inOther = within(other.container)
    answerWith(APPROVE_PAYMENT, disconnect)
    await click(inOther.getByRole('button', { name: '다시 보내기' }))
    await advance(0)
    expect(inOther.getByText(TEXT.unconfirmed)).toBeTruthy()
    expect(inFront.getByText(TEXT.pgUnavailable)).toBeTruthy()

    // 앞 탭이 가려진 적 없이 버튼을 누르면 기록을 다시 읽어, 직전 기록이 결과를 모름이므로 결제사 장애로 바꾸지 않는다.
    answerWith(APPROVE_PAYMENT, paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    await click(inFront.getByRole('button', { name: '다시 보내기' }))
    await advance(0)
    expect(inFront.getByText(TEXT.unconfirmed)).toBeTruthy()
    expect(recordOf()?.state).toBe('UNKNOWN')
  })

  it('다른 탭이 기록을 결과를 모름으로 바꾸면 탭으로 돌아올 때 결제사 장애 안내가 아직 확인하지 못함으로 바뀐다', async () => {
    markToSend()
    answerWith(APPROVE_PAYMENT, paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expect(shown(TEXT.pgUnavailable)).toBe(true)

    writeRecord(PAYMENT, unknownRecord())
    await act(() => {
      focusManager.setFocused(false)
    })
    await act(() => {
      focusManager.setFocused(true)
    })
    await advance(0)

    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(shown(TEXT.pgUnavailable)).toBe(false)
  })
})

describe('처리되지 않음', () => {
  const REISSUE = '/auth/reissue'
  const REISSUE_REJECTED = { status: 401, body: { code: 'REFRESH_TOKEN_REJECTED', message: '실패', data: null } }

  const expireAccessToken = () => useAuthStore.setState({ accessTokenExpiresAt: 0 })

  const expectNotProcessed = () => {
    expect(shown(TEXT.notProcessed)).toBe(true)
    expect(shown(TEXT.notProcessedDetail)).toBe(true)
    expect(resendButton()).toBeTruthy()
    expect(repayButton()).toBeTruthy()
    expect(ordersLinks().length).toBeGreaterThan(0)
  }

  it('승인 요청이 로그인이 필요하다는 응답을 받으면 재발급이 돼도 다시 보내지 않고 처리되지 않았다고 보이며, 새로고침해도 같고, 다시 보내 완료를 본다', async () => {
    markToSend()
    answerWith(APPROVE_PAYMENT, paymentErrorAnswer('UNAUTHORIZED'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const first = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)
    expectNotProcessed()
    await advance(60_000)
    expectNotProcessed()
    first.unmount()

    renderResult({ route: RESULT_WITH_KEY })
    await advance(60_000)
    expectNotProcessed()
    expect(approveRequests()).toHaveLength(1)

    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    await click(resendButton())
    await advance(0)
    expect(approvals()).toEqual([
      [PAYMENT, { paymentKey: KEY, amount: AMOUNT }],
      [PAYMENT, { paymentKey: KEY, amount: AMOUNT }],
    ])
    expect(shown(TEXT.succeeded)).toBe(true)
  })

  it('다시 보낸 승인 요청이 결제사 장애를 받으면 결제사 장애를 보인다', async () => {
    writeRecord(PAYMENT, { ...unknownRecord(), state: 'NOT_PROCESSED' })
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderResult()
    await advance(0)
    expectNotProcessed()

    answerWith(APPROVE_PAYMENT, paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    await click(resendButton())
    await advance(0)

    expect(shown(TEXT.pgUnavailable)).toBe(true)
    expect(recordOf()?.state).toBe('PG_UNAVAILABLE')
  })

  it('재발급이 거부돼 보내지 못하면 로그인 화면으로 가고, 같은 회원으로 로그인해 돌아와도 승인 요청이 저절로 나가지 않으며 처리되지 않았다고 보인다', async () => {
    markToSend()
    expireAccessToken()
    answerWith(REISSUE, REISSUE_REJECTED, REISSUE_REJECTED, REISSUE_REJECTED)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const app = await openApp(RESULT_WITH_KEY)
    await advance(2_000)
    expect(screenOf(app).pathname).toBe('/login')

    answerWith('/auth/login', loginAnswer(BUYER))
    fill({ 이메일: BUYER, 비밀번호: 'password' })
    await press(screen.getByRole('button', { name: '로그인' }))
    expect(screenOf(app).pathname).toBe(RESULT_PATH)
    expect(searchOf(app.router).get('paymentKey')).toBe(KEY)
    expectNotProcessed()

    await refresh(app)
    expectNotProcessed()
    expect(approveRequests()).toHaveLength(0)
  })

  it('재발급의 답을 기다리는 동안 확인하는 중과 주문 내역 링크를, 끝내 받지 못하면 아직 확인하지 못함과 다시 보내기를 보이고, 다음 조회가 결제 대기를 받으면 처리되지 않았다고 바뀐다', async () => {
    markToSend()
    expireAccessToken()
    handleWith(REISSUE, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderResult({ route: RESULT_WITH_KEY })
    await advance(8_999)
    expect(shown(TEXT.confirming)).toBe(true)
    expect(ordersLinks()).toHaveLength(1)

    // 승인 요청 뒤의 조회도 재발급을 9초 동안 다시 보내 본다.
    await advance(9_001)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(resendButton()).toBeTruthy()
    expect(shown(TEXT.notProcessed)).toBe(false)

    answerAsMember()
    await advance(3_000)
    expectNotProcessed()
    expect(approveRequests()).toHaveLength(0)
  })

  it('재발급의 답을 받지 못한 화면을 새로고침해 조회가 결제 대기를 받으면 처리되지 않았다고 보인다', async () => {
    markToSend()
    expireAccessToken()
    handleWith(REISSUE, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const first = renderResult({ route: RESULT_WITH_KEY })
    await advance(18_000)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    first.unmount()

    answerAsMember()
    renderResult({ route: RESULT_WITH_KEY })
    // 앞 화면의 진행 중인 주문 조회가 시작한 재발급이 아직 돌고 있어, 3초 뒤 다시 보낸 재발급의 답을 함께 받는다.
    await advance(3_000)
    expectNotProcessed()
    expect(approveRequests()).toHaveLength(0)
  })
})

describe('결과별 화면', () => {
  it('확인 중일 때 조회 하나가 로그인을 확인하지 못해 실패해도 확인 중을 보인 채 이어 조회해 확정된 결과로 바뀐다', async () => {
    answerWith(GET_PAYMENT, paymentAnswer(PENDING), paymentErrorAnswer('UNAUTHORIZED'), paymentErrorAnswer('UNAUTHORIZED'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    renderResult()
    await advance(3_000)
    expect(paymentRequests()).toHaveLength(3)
    expect(shown(TEXT.pendingDetail)).toBe(true)

    await advance(3_000)
    expect(shown(TEXT.succeeded)).toBe(true)
  })

  it('조회가 결제를 찾을 수 없다고 하면 결과를 모르거나 처리되지 않은 기록이 남아 있어도 다시 보내기와 다시 결제하기 없이 찾을 수 없다고 보인다', async () => {
    handleWith(GET_PAYMENT, async () => paymentErrorAnswer('PAYMENT_NOT_FOUND'))
    for (const state of ['UNKNOWN', 'PG_UNAVAILABLE', 'NOT_PROCESSED'] as const) {
      writeRecord(PAYMENT, { ...unknownRecord(), state })
      const { unmount } = renderResult({ route: RESULT_WITH_KEY })
      await advance(0)
      expect(shown(TEXT.notFound)).toBe(true)
      expect(ordersLinks().length).toBeGreaterThan(0)
      expect(resendButton()).toBeNull()
      expect(repayButton()).toBeNull()
      unmount()
    }
  })

  it('확인 중이면 주문 내역 링크를 보이고, 조회가 실패해도 확인 중을 보인 채 이어 조회하다 아무것도 하지 않아도 확정된 결과로 바뀐다', async () => {
    answerWith(GET_PAYMENT, paymentAnswer(PENDING))
    answerWith(GET_PAYMENT, disconnect)
    answerWith(GET_PAYMENT, paymentAnswer(PENDING))
    handleWith(GET_PAYMENT, async () => paymentAnswer(REJECTED))
    renderResult()
    await advance(0)
    expect(shown(TEXT.pendingDetail)).toBe(true)
    expect(ordersLinks().length).toBeGreaterThan(0)
    expect(repayButton()).toBeNull()

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(2)
    expect(shown(TEXT.pendingDetail)).toBe(true)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(3)
    expect(shown(TEXT.pendingDetail)).toBe(true)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(4)
    expect(shown(TEXT.rejected)).toBe(true)

    await advance(30_000)
    expect(paymentRequests()).toHaveLength(4)
  })

  it('확인 중인 화면을 떠나면 조회를 멈춘다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(PENDING))
    const { router } = renderResult()
    await advance(0)
    await go(router, '/orders')
    const calls = paymentRequests().length

    await advance(30_000)
    expect(paymentRequests()).toHaveLength(calls)
  })

  it('확인 중이던 결제는 아무것도 하지 않아도 10초 뒤 확정된 결과로 바뀐다', async () => {
    runMocksAsIs()
    const { withKey } = await startRealPayment()
    renderResult({ route: withKey('PENDING', 'REJECTED') })
    await advance(0)
    expect(shown(TEXT.pendingDetail)).toBe(true)

    await advance(13_000)
    expect(shown(TEXT.rejected)).toBe(true)
    expect(shown('돌려드릴 금액 29,000원')).toBe(true)
  })

  it('결제가 확정되지 않으면 1시간이 넘게 지나도 확인 중과 주문 내역 링크를 보이고 3초 간격으로 조회를 이어 간다', async () => {
    runMocksAsIs()
    const { paymentNumber, withKey } = await startRealPayment()
    renderResult({ route: withKey('PENDING', 'UNSETTLED') })
    await advance(0)
    expect(shown(TEXT.pendingDetail)).toBe(true)

    await advance(60 * 60 * 1000 + 60_000)
    expect(shown(TEXT.pendingDetail)).toBe(true)
    expect(ordersLinks().length).toBeGreaterThan(0)
    expect(repayButton()).toBeNull()
    const calls = paymentRequests().length
    expect(calls).toBeGreaterThan(1_200)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(calls + 1)
    expect(queriedNumbers().at(-1)).toBe(paymentNumber)
    expect(shown(TEXT.pendingDetail)).toBe(true)
    expect(approveRequests()).toHaveLength(1)
  })

  it('받아들이지 않음은 실패와 구분되는 안내와 돌려줄 금액, 다시 결제하는 부분과 주문 내역 링크를 보인다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(REJECTED))
    renderResult()
    await advance(0)

    expect(shown(TEXT.rejected)).toBe(true)
    expect(shown('돌려드릴 금액 15,000원')).toBe(true)
    expect(shown(TEXT.failed)).toBe(false)
    expect(shown(TEXT.failedWithoutReason)).toBe(false)
    expect(screen.getByRole('heading', { name: '다시 결제' })).toBeTruthy()
    expect(shown('주문 번호 7')).toBe(true)
    expect(shown('오버핏 코튼 티셔츠')).toBe(true)
    expect(repayButton()).toBeTruthy()
    expect(ordersLinks().length).toBeGreaterThan(0)
  })

  it('실패면 거절 사유를, 사유가 없으면 정해진 안내를 보이고, 중단이나 끝난 결제라는 거절이면 끝난 결제를 보이며 모두 다시 결제할 수 있다', async () => {
    const cases: { setUp: () => void; text: string }[] = [
      { setUp: () => handleWith(GET_PAYMENT, async () => paymentAnswer({ ...FAILED, failureReason: '한도를 넘었습니다.' })), text: '한도를 넘었습니다.' },
      { setUp: () => handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED)), text: TEXT.failedWithoutReason },
      { setUp: () => handleWith(GET_PAYMENT, async () => paymentAnswer(EXPIRED)), text: TEXT.closed },
      {
        setUp: () => {
          markToSend()
          answerWith(APPROVE_PAYMENT, paymentErrorAnswer('PAYMENT_ATTEMPT_CLOSED'))
          handleWith(GET_PAYMENT, async () => paymentAnswer(EXPIRED))
        },
        text: TEXT.closed,
      },
    ]
    for (const { setUp, text } of cases) {
      localStorage.clear()
      signIn(BUYER)
      setUp()
      const { unmount } = renderResult({ route: RESULT_WITH_KEY })
      await advance(0)
      expect(shown(text)).toBe(true)
      expect(repayButton()).toBeTruthy()
      expect(ordersLinks().length).toBeGreaterThan(0)
      unmount()
    }
  })

  it('결과를 모르는 결제가 아니고 기록이 결제사 장애도 아닌 결제 대기는 결제 대기와 주문 내역을 보이고 다시 결제하기와 승인 요청이 없다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    for (const route of [RESULT_PATH, `${RESULT_PATH}?paymentKey=${KEY}`, `${RESULT_PATH}?amount=${AMOUNT}`]) {
      markToSend()
      const { unmount } = renderResult({ route })
      await advance(0)
      expect(shown(TEXT.ready)).toBe(true)
      expect(ordersLinks().length).toBeGreaterThan(0)
      expect(repayButton()).toBeNull()
      expect(resendButton()).toBeNull()
      unmount()
    }
    expect(approveRequests()).toHaveLength(0)
  })

  it('없는 결제 번호와 승인 요청의 결제를 찾을 수 없다는 거절은 안내와 주문 내역을 보이고 다시 부르지 않는다', async () => {
    handleWith(GET_PAYMENT, async () => paymentErrorAnswer('PAYMENT_NOT_FOUND'))
    const first = renderResult()
    await advance(30_000)
    expect(shown(TEXT.notFound)).toBe(true)
    expect(ordersLinks().length).toBeGreaterThan(0)
    expect(paymentRequests()).toHaveLength(1)
    first.unmount()

    markToSend()
    answerWith(APPROVE_PAYMENT, paymentErrorAnswer('PAYMENT_NOT_FOUND'))
    renderResult({ route: RESULT_WITH_KEY })
    await advance(30_000)
    expect(shown(TEXT.notFound)).toBe(true)
    expect(approveRequests()).toHaveLength(1)
  })

  it('승인 요청이 더 결제할 수 없는 주문이라는 거절을 받으면 안내와 상품 목록 링크를 보이고 다시 결제하기가 없다', async () => {
    runMocksAsIs()
    const { withKey } = await startRealPayment()
    const { router } = renderResult({ route: withKey('ORDER_EXPIRED') })
    await advance(0)

    expect(shown(TEXT.notPayable)).toBe(true)
    expect(productsLinks()[0].getAttribute('href')).toBe('/')
    expect(repayButton()).toBeNull()
    expect(searchOf(router).has('paymentKey')).toBe(false)
  })

  it('다시 결제할 수 있는 결과 화면에서 진행 중인 주문 조회에 그 주문이 없으면 결과와 안내, 주문 내역과 상품 목록 링크를 보이고 다시 결제하기가 없다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
    for (const inProgress of [null, { ...ORDER, orderId: 8 }]) {
      answerInProgress(inProgress)
      const { unmount } = renderResult()
      await advance(0)
      expect(shown(TEXT.failedWithoutReason)).toBe(true)
      expect(shown('다시 결제할 수 있는 주문이 없습니다.')).toBe(true)
      expect(ordersLinks().length).toBeGreaterThan(0)
      expect(productsLinks().length).toBeGreaterThan(0)
      expect(repayButton()).toBeNull()
      unmount()
    }
  })

  it('승인 요청이 INVALID_REQUEST를 받으면 요청을 처리할 수 없음을 보이고 주소에서 결제 키가 빠져, 새로고침하면 조회한 상태대로 보인다', async () => {
    markToSend()
    answerWith(APPROVE_PAYMENT, paymentErrorAnswer('INVALID_REQUEST'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const first = renderResult({ route: RESULT_WITH_KEY })
    await advance(0)

    expect(shown(TEXT.invalid)).toBe(true)
    expect(ordersLinks().length).toBeGreaterThan(0)
    expect(first.router.state.location.search).toBe('')
    first.unmount()

    renderResult()
    await advance(0)
    expect(shown(TEXT.ready)).toBe(true)
    expect(approveRequests()).toHaveLength(1)
  })

  it('결과를 모르는 결제가 아닌 화면의 첫 조회가 응답을 못 받거나 서버 오류를 받아 3번 다시 불러도 실패하면 불러오지 못했다고 보인다', async () => {
    for (const respond of [disconnect, async () => paymentErrorAnswer('INTERNAL_ERROR')]) {
      const before = paymentRequests().length
      handleWith(GET_PAYMENT, respond)
      const { unmount } = renderResult()
      await advance(0)
      expect(shown(TEXT.confirming)).toBe(true)

      await advance(9_000)
      expect(paymentRequests()).toHaveLength(before + 4)
      expect(shown(TEXT.loadFailed)).toBe(true)
      expect(ordersLinks().length).toBeGreaterThan(0)
      expect(repayButton()).toBeNull()
      unmount()
    }
  })

  it.each([
    ['결제사 장애', 'PG_UNAVAILABLE'],
    ['처리되지 않음', 'NOT_PROCESSED'],
  ] as const)('기록이 %s인 결제를 다시 열었을 때 조회가 실패하면 아직 확인하지 못함과 다시 보내기를 보인다', async (_, state) => {
    writeRecord(PAYMENT, { ...unknownRecord(), state })
    handleWith(GET_PAYMENT, disconnect)
    renderResult()
    await advance(9_000)

    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(resendButton()).toBeTruthy()
  })

  it('다시 결제하는 부분의 주문 조회가 실패하면 결과와 주문을 불러오지 못했다는 안내를 보이고 다시 결제하기가 없다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
    handleWith(IN_PROGRESS_ORDER, disconnect)
    renderResult()
    await advance(9_000)

    expect(shown(TEXT.failedWithoutReason)).toBe(true)
    expect(shown('주문을 불러오지 못했습니다.')).toBe(true)
    expect(repayButton()).toBeNull()
  })
})

describe('다시 결제', () => {
  it('다시 결제하기를 연달아 눌러도 결제 시작은 한 번 나가고 주소가 바뀌지 않은 채 결제창이 열린다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
    const { router } = renderResult()
    await advance(0)

    const button = repayButton()
    await act(() => {
      fireEvent.click(button!)
      fireEvent.click(button!)
    })
    await advance(0)

    expect(startRequests()).toHaveLength(1)
    expect(startRequests()[0].body).toEqual({ orderId: 7, provider: 'TOSSPAYMENTS' })
    expect(paymentKeys()[0]).toEqual(expect.any(String))
    expect(checkout()).toBeTruthy()
    expect(recordOf('pay_2')?.state).toBe('TO_SEND')
    expect(router.state.location.pathname).toBe(RESULT_PATH)
  })

  it('결제 시작이 거부되면 결제 화면과 같은 안내를 결과와 나눠 보인다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
    const cases = [
      { code: 'ORDER_ALREADY_PAID', text: '이미 결제된 주문입니다.', keepsButton: false },
      { code: 'PAYMENT_RESULT_PENDING', text: '결제 결과를 확인하고 있습니다.', keepsButton: true },
      { code: 'ORDER_NOT_PAYABLE', text: TEXT.notPayable, keepsButton: false },
    ]
    for (const { code, text, keepsButton } of cases) {
      answerWith(START_PAYMENT, paymentErrorAnswer(code))
      const { unmount } = renderResult()
      await advance(0)
      await click(repayButton())
      await advance(0)

      const repay = screen.getByRole('region', { name: '다시 결제' })
      expect(within(repay).getByRole('alert').textContent).toContain(text)
      expect(repayButton() !== null).toBe(keepsButton)
      expect(checkout()).toBeNull()
      unmount()
    }
  })

  it.each([
    ['계약에 없는 code', async () => paymentErrorAnswer('SOMETHING_NEW')],
    ['다른 요청에만 있는 code', async () => paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE')],
    ['결제 번호가 없는 성공 응답', async () => paymentAnswer({ ...NEXT_START, paymentNumber: '' })],
    ['결제 금액이 양수가 아닌 성공 응답', async () => paymentAnswer({ ...NEXT_START, amount: 0 })],
    ['계약의 상태값이 아닌 성공 응답', async () => paymentAnswer({ ...NEXT_START, status: 'DONE' })],
  ])('다시 결제하는 결제 시작이 %s를 받으면 결제창을 열지 않고 같은 키로 3번 다시 보낸 뒤 결과와 나눠 안내하고, 다시 누른 것도 같은 키다', async (_, respond) => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
    handleWith(START_PAYMENT, respond)
    renderResult()
    await advance(0)
    await click(repayButton())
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

    expect(checkout()).toBeNull()
    expect(shown(TEXT.failedWithoutReason)).toBe(true)
    const repay = screen.getByRole('region', { name: '다시 결제' })
    const alert = within(repay).getByRole('alert')
    expect(alert.textContent).toContain('결제를 시작했는지 확인하지 못했습니다.')
    expect(within(alert).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')

    handleWith(START_PAYMENT, async () => paymentAnswer(NEXT_START))
    await click(repayButton())
    await advance(0)
    expect(startRequests()).toHaveLength(5)
    expect(new Set(paymentKeys()).size).toBe(1)
    expect(checkout()).toBeTruthy()
  })

  it('아직 확인하지 못함에서 다시 결제해 결제창이 떠 있는 동안 앞 결제가 중단으로 조회돼 화면과 주소가 바뀌어도 결제창과 보낼 차례 기록이 그대로다', async () => {
    runMocksAsIs()
    const { buyer, withKey, paymentNumber, orderId } = await startRealPayment()
    const rendered = renderResult({ route: withKey('REQUEST_LOST') })
    let { router } = rendered
    await advance(0)
    expect(shown(TEXT.unconfirmed)).toBe(true)

    await click(repayButton())
    await advance(0)
    expect(checkout()).toBeTruthy()
    const next = latestPaymentOf(buyer, orderId)

    await advance(3_000)
    expect(shown(TEXT.closed)).toBe(true)
    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payments/${paymentNumber}`)
    expect(searchOf(router).has('paymentKey')).toBe(false)
    expect(checkout()).toBeTruthy()
    expect(recordOf(next.paymentNumber)?.state).toBe('TO_SEND')

    router = (await payInCheckout(rendered)).router
    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payments/${next.paymentNumber}`)
    expect(shown(TEXT.succeeded)).toBe(true)
  })

  it('받아들이지 않음인 결제 결과 화면과 그 주문의 결제 화면에서 다시 결제해 완료를 본다', async () => {
    runMocksAsIs()
    const fromResult = await startRealPayment()
    const first = renderResult({ route: fromResult.withKey('REJECTED') })
    await advance(0)
    expect(shown(TEXT.rejected)).toBe(true)
    await click(repayButton())
    await advance(0)
    const paid = await payInCheckout(first)
    expect(shown(TEXT.succeeded)).toBe(true)
    paid.unmount()

    const fromPaymentPage = await startRealPayment()
    const rendered = renderResult({ route: fromPaymentPage.withKey('REJECTED') })
    let { router } = rendered
    await advance(0)
    expect(shown(TEXT.rejected)).toBe(true)
    await go(router, `/orders/${fromPaymentPage.orderId}/payment`)
    await advance(0)
    await click(screen.getByRole('button', { name: '결제하기' }))
    await advance(0)
    router = (await payInCheckout(rendered)).router
    expect(router.state.location.pathname).toMatch(new RegExp(`^/orders/${fromPaymentPage.orderId}/payments/`))
    expect(shown(TEXT.succeeded)).toBe(true)
  })
})

describe('결제 결과 화면을 다시 엶', () => {
  it('결과를 받은 뒤 뒤로 가기·앞으로 가기·새로고침으로 들어오면 로딩이 끝나고 할 수 있는 동작이 보이며 승인 요청이 다시 나가지 않는다', async () => {
    runMocksAsIs()
    const { buyer, orderId } = await startRealPayment()
    localStorage.clear()
    signIn(buyer)
    const opened = renderResult({ route: `/orders/${orderId}/payment` })
    await advance(0)
    await click(screen.getByRole('button', { name: '결제하기' }))
    await advance(0)
    const { router, unmount } = await payInCheckout(opened, 'FAILED_WITH_REASON')
    expect(shown(MOCK_FAILURE_REASON)).toBe(true)

    await go(router, -1)
    await advance(0)
    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payment`)
    expect(screen.getByRole('button', { name: '결제하기' })).toBeTruthy()

    await go(router, 1)
    await advance(0)
    expect(shown(MOCK_FAILURE_REASON)).toBe(true)
    expect(repayButton()).toBeTruthy()

    unmount()
    const latest = latestPaymentOf(buyer, orderId)
    renderResult({ route: `/orders/${orderId}/payments/${latest.paymentNumber}` })
    await advance(0)
    expect(shown(MOCK_FAILURE_REASON)).toBe(true)
    expect(approveRequests()).toHaveLength(1)
  })

  it('다시 결제하는 결제창이 떠 있을 때 뒤로 가기를 누르면 그 화면을 떠나고, 앞으로 가기로 돌아오면 결제창 없이 결과와 다시 결제하기가 보인다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
    const { router } = renderResult({ route: '/orders' })
    await go(router, RESULT_PATH)
    await advance(0)
    await click(repayButton())
    await advance(0)
    expect(checkout()).toBeTruthy()

    await go(router, -1)
    expect(router.state.location.pathname).toBe('/orders')
    expect(recordOf('pay_2')).toBeNull()

    await go(router, 1)
    await advance(0)
    expect(shown(TEXT.failedWithoutReason)).toBe(true)
    expect(repayButton()).toBeTruthy()
    expect(checkout()).toBeNull()
    expect(approveRequests()).toHaveLength(0)
  })
})

describe('승인 요청의 결과별 화면', () => {
  it('승인 요청의 결과마다 맞는 화면이 보인다', async () => {
    runMocksAsIs()
    const cases: { caseId: MockApprovalCaseId; text: string }[] = [
      { caseId: 'SUCCEEDED', text: TEXT.succeeded },
      { caseId: 'FAILED_WITH_REASON', text: MOCK_FAILURE_REASON },
      { caseId: 'FAILED_WITHOUT_REASON', text: TEXT.failedWithoutReason },
      { caseId: 'REJECTED', text: TEXT.rejected },
      { caseId: 'PENDING', text: TEXT.pendingDetail },
      { caseId: 'PG_UNAVAILABLE', text: TEXT.pgUnavailable },
      { caseId: 'RESPONSE_LOST', text: TEXT.succeeded },
      { caseId: 'REQUEST_LOST', text: TEXT.unconfirmed },
      { caseId: 'LATE', text: TEXT.unconfirmed },
      { caseId: 'ORDER_EXPIRED', text: TEXT.notPayable },
      { caseId: 'RESTARTED_ELSEWHERE', text: TEXT.closed },
    ]
    for (const { caseId, text } of cases) {
      const { withKey } = await startRealPayment()
      const { unmount } = renderResult({ route: withKey(caseId) })
      await advance(0)
      expect(shown(text), caseId).toBe(true)
      unmount()
    }
  })

  it('승인 요청이 늦게 처리되면 아직 확인하지 못함을 보이다가 확인 중, 완료로 바뀐다', async () => {
    runMocksAsIs()
    const { withKey } = await startRealPayment()
    renderResult({ route: withKey('LATE') })
    await advance(0)
    expect(shown(TEXT.unconfirmed)).toBe(true)

    await advance(6_000)
    expect(shown(TEXT.pendingDetail)).toBe(true)

    await advance(6_000)
    expect(shown(TEXT.succeeded)).toBe(true)
  })
})

/** 결제사가 돌려보낼 때 붙이는 값이 모두 든 주소다. */
const RETURNED = `${RESULT_PATH}?paymentType=NORMAL&orderId=${PAYMENT}&paymentKey=${KEY}&amount=${AMOUNT}`

const reorderLink = () => screen.queryByRole('link', { name: '다시 주문하기' })

describe('결제할 수 없게 된 주문', () => {
  it('승인 요청이 결제할 수 없는 주문이라고 거절되면 상품 목록 링크로 안내하고 다시 주문하기가 없으며, 새로고침해도 같다', async () => {
    runMocksAsIs()
    const { withKey } = await startRealPayment()
    const first = renderResult({ route: withKey('ORDER_EXPIRED') })
    await advance(0)

    expect(shown(TEXT.notPayable)).toBe(true)
    expect(productsLinks()[0].getAttribute('href')).toBe('/')
    expect(repayButton()).toBeNull()
    expect(reorderLink()).toBeNull()
    const { pathname, search } = first.router.state.location
    expect(search).toBe('')
    first.unmount()

    renderResult({ route: { pathname, search } })
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(shown(TEXT.closed)).toBe(true)
    expect(shown('다시 결제할 수 있는 주문이 없습니다.')).toBe(true)
    expect(productsLinks().length).toBeGreaterThan(0)
    expect(repayButton()).toBeNull()
    expect(reorderLink()).toBeNull()
  })

  it('다시 결제하는 부분이 결제할 수 없는 주문이라는 거부를 받아도 상품 목록 링크만 보이고 다시 주문하기가 없다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
    answerWith(START_PAYMENT, paymentErrorAnswer('ORDER_NOT_PAYABLE'))
    renderResult()
    await advance(0)
    await click(repayButton())
    await advance(0)

    const repay = screen.getByRole('region', { name: '다시 결제' })
    const alert = within(repay).getByRole('alert')
    expect(alert.textContent).toContain(TEXT.notPayable)
    expect(within(alert).getAllByRole('link').map((link) => link.textContent)).toEqual(['상품 목록'])
    expect(reorderLink()).toBeNull()
    expect(repayButton()).toBeNull()
  })
})

describe('결제창에서 돌아와 페이지가 새로 열림', () => {
  const forgetToken = () => useAuthStore.setState({ accessToken: null, accessTokenExpiresAt: null })

  it('access token 없이 열려도 로그인 화면으로 가지 않고, 재발급이 끝난 뒤 승인 요청이 한 번만 나가며 답이 오기 전에는 완료가 보이지 않는다', async () => {
    markToSend()
    forgetToken()
    const reissued = deferred<Answer>()
    const approved = deferred<Answer>()
    handleWith('/auth/reissue', () => reissued.promise)
    handleWith(APPROVE_PAYMENT, () => approved.promise)
    const app = await openApp(RETURNED)
    await advance(1_000)

    expect(approveRequests()).toHaveLength(0)
    expect(shown(TEXT.confirming)).toBe(true)
    expect(screenOf(app).pathname).toBe(RESULT_PATH)

    reissued.resolve(loginAnswer(BUYER))
    await advance(0)
    expect(approvals()).toEqual([[PAYMENT, { paymentKey: KEY, amount: AMOUNT }]])
    expect(approveRequests()[0].headers.authorization).toBe('Bearer test-access-token')
    expect(shown(TEXT.confirming)).toBe(true)
    expect(shown(TEXT.succeeded)).toBe(false)

    approved.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)
    expect(shown(TEXT.succeeded)).toBe(true)
    expect(screenOf(app)).toMatchObject({ pathname: RESULT_PATH, search: '' })
    expect(approveRequests()).toHaveLength(1)
  })

  it('결과가 정해지면 결제사가 붙인 값이 모두 주소에서 빠지고 방문 기록이 늘지 않으며, 새로고침해도 승인 요청이 다시 나가지 않는다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const app = await openApp('/orders/7/payment', `${RETURNED}&from=checkout`)
    expect(screenOf(app)).toMatchObject({ pathname: RESULT_PATH, search: '?from=checkout' })

    await refresh(app)
    expect(shown(TEXT.succeeded)).toBe(true)
    expect(approveRequests()).toHaveLength(1)
  })

  it('결과가 정해지기 전에는 주소를 그대로 두고, 뒤로 가기·앞으로 가기·새로고침을 해도 승인 요청이 다시 나가지 않고 로딩이 끝난다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const app = await openApp('/orders/7/payment', RETURNED)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(`${screenOf(app).pathname}${screenOf(app).search}`).toBe(RETURNED)

    await goBack(app)
    expect(screen.getByRole('button', { name: '결제하기' })).toBeTruthy()
    await go(app.router, 1)
    await advance(0)
    expect(shown(TEXT.unconfirmed)).toBe(true)

    await refresh(app)
    expect(shown(TEXT.unconfirmed)).toBe(true)
    expect(resendButton()).toBeTruthy()
    expect(approveRequests()).toHaveLength(1)
  })

  it('주소의 금액이나 결제 키를 고쳐 열어도 그대로 싣기만 하고 서버의 응답대로 보인다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(FAILED))
    await openApp(`${RESULT_PATH}?paymentKey=forged&amount=1&orderId=pay_forged&paymentType=NORMAL`)

    expect(approvals()).toEqual([[PAYMENT, { paymentKey: 'forged', amount: 1 }]])
    expect(shown(TEXT.failedWithoutReason)).toBe(true)
    expect(shown(TEXT.succeeded)).toBe(false)
  })

  it('주소에 결제 키가 없으면 승인 요청이 나가지 않고 조회한 상태를 보인다', async () => {
    markToSend()
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    await openApp(`${RESULT_PATH}?amount=${AMOUNT}&orderId=${PAYMENT}`)
    await advance(30_000)

    expect(approveRequests()).toHaveLength(0)
    expect(shown(TEXT.ready)).toBe(true)
  })
})

describe('다시 결제하는 결제창', () => {
  beforeEach(() => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
  })

  it('새 결제의 결제 결과 화면과 그 주문의 결제 화면의 주소를 넘긴다', async () => {
    renderResult()
    await advance(0)
    await click(repayButton())
    await advance(0)

    expect(await requestInCheckout()).toMatchObject({
      orderId: 'pay_2',
      successUrl: `${window.location.origin}/orders/7/payments/pay_2`,
      failUrl: `${window.location.origin}/orders/7/payment`,
    })
  })

  it('닫으면 안내 없이 결과와 다시 결제하기가 남고 보낼 차례가 지워지며 다시 열 수 있다', async () => {
    renderResult()
    await advance(0)
    await click(repayButton())
    await advance(0)
    await closeCheckout()

    expect(shown(TEXT.failedWithoutReason)).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(recordOf('pay_2')).toBeNull()

    await click(repayButton())
    await advance(0)
    expect(checkouts()).toHaveLength(1)
  })

  it('클라이언트 키가 비어 있으면 결제 시작을 보내지 않고 결제를 열 수 없다고 보인다', async () => {
    vi.stubEnv('VITE_TOSSPAYMENTS_CLIENT_KEY', '')
    renderResult()
    await advance(0)
    await click(repayButton())
    await advance(0)

    expect(alertText()).toBe('지금은 결제를 열 수 없습니다.')
    expect(startRequests()).toHaveLength(0)
    expect(loadTossPayments).not.toHaveBeenCalled()
  })

  it('브라우저가 화면을 되살리면 결제창과 보낼 차례가 없어지고 결제와 주문을 다시 조회해 보인다', async () => {
    const app = await openApp(RESULT_PATH)
    await click(repayButton())
    await advance(0)
    expect(checkout()).toBeTruthy()
    expect(recordOf('pay_2')?.state).toBe('TO_SEND')
    const payments = paymentRequests().length

    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    await restoreFromCache(true)

    expect(checkout()).toBeNull()
    expect(recordOf('pay_2')).toBeNull()
    expect(paymentRequests()).toHaveLength(payments + 1)
    expect(shown(TEXT.succeeded)).toBe(true)
    expect(screenOf(app).pathname).toBe(RESULT_PATH)
    expect(approveRequests()).toHaveLength(0)
  })
})

describe('진행 중인 주문의 주문 금액', () => {
  it('주문 뒤 상품 가격이 바뀌어도 결제 결과 화면에서 다시 결제하면 진행 중인 주문의 주문 금액이 보이고, 결제창 금액도 같으며 주문 생성은 나가지 않는다', async () => {
    runMocksAsIs()
    const { withKey } = await startRealPayment()
    changeMockProduct(1, { price: 30000 })
    renderResult({ route: withKey('FAILED_WITHOUT_REASON') })
    await advance(0)
    expect(shown(TEXT.failedWithoutReason)).toBe(true)

    const repay = screen.getByRole('region', { name: '다시 결제' })
    expect(within(repay).getAllByText('29,000원')).toHaveLength(2)
    expect(within(repay).queryByText('30,000원')).toBeNull()

    await click(repayButton())
    await advance(0)
    expect(within(checkout()!).getByText('29,000원')).toBeTruthy()
    expect(createRequests()).toHaveLength(0)
  })
})

describe('회원이 바뀜', () => {
  it('한 탭에서 새로고침 없이 회원이 바뀌면 앞 회원의 결제 결과 화면 주소를 열어도 결제를 찾을 수 없다는 화면이 보인다', async () => {
    runMocksAsIs()
    const { resultPath, withKey } = await startRealPayment()
    const { router } = renderResult({ route: withKey('SUCCEEDED') })
    await advance(0)
    expect(shown(TEXT.succeeded)).toBe(true)

    await go(router, '/')
    signIn('next-buyer@example.com')
    await go(router, resultPath)
    await advance(0)

    expect(shown(TEXT.notFound)).toBe(true)
    expect(shown(TEXT.succeeded)).toBe(false)
    expect(ordersLinks().length).toBeGreaterThan(0)
  })
})

describe('결제 상태 조회의 계약에 없는 응답', () => {
  const OUTSIDE_CONTRACT: [string, Handler][] = [
    ['계약에 없는 오류 code', async () => paymentErrorAnswer('SOMETHING_NEW')],
    ['다른 요청에만 있는 오류 code', async () => paymentErrorAnswer('ORDER_ALREADY_PAID')],
    ['계약에 없는 상태값', async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'DONE' })],
    ['돌려줄 금액이 없는 받아들이지 않음', async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'REJECTED' })],
    ['결제 번호가 다른 응답', async () => paymentAnswer({ ...SUCCEEDED, paymentNumber: 'pay_other' })],
  ]

  let consoleError: MockInstance<typeof console.error>

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    consoleError.mockRestore()
  })

  /** 그리다 던진 오류를 받는 앱의 오류 화면까지 함께 그린다. */
  const renderInApp = (route = RESULT_PATH) =>
    renderWithProviders(<p>쓰지 않는 화면</p>, { route, path: '/unused', routes })

  const errorShown = () => shown('문제가 생겼습니다')

  const refocus = async () => {
    await act(() => {
      focusManager.setFocused(false)
    })
    await act(() => {
      focusManager.setFocused(true)
    })
    await advance(0)
  }

  it.each(OUTSIDE_CONTRACT)(
    '결제 상태도 승인 요청의 답도 보이지 못한 화면의 조회 응답이 %s이면 다시 부르지 않고 오류 화면과 홈 링크를 보이며 console에 남긴다',
    async (_, respond) => {
      handleWith(GET_PAYMENT, respond)
      renderInApp()
      await advance(60_000)

      expect(errorShown()).toBe(true)
      expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
      expect(consoleError).toHaveBeenCalled()
      expect(paymentRequests()).toHaveLength(1)
      expect(approveRequests()).toHaveLength(0)
    },
  )

  it('승인 요청과 조회가 계약에 없는 응답을 받아 console에 남긴 것에 결제 키, 토큰, 이메일이 없다', async () => {
    markToSend()
    const outside = { code: 'SOMETHING_NEW', message: `${KEY} ${BUYER}`, data: { paymentKey: KEY, email: BUYER } }
    handleWith(APPROVE_PAYMENT, async () => ({ status: 400, body: outside }))
    answerWith(GET_PAYMENT, { status: 400, body: outside })
    handleWith(GET_PAYMENT, async () => paymentAnswer({ paymentNumber: PAYMENT, status: KEY, email: BUYER }))
    renderInApp(RESULT_WITH_KEY)
    await advance(60_000)

    const logged = consoleError.mock.calls
      .flat()
      .map((value) => (value instanceof Error ? `${value.stack} ${JSON.stringify({ ...value })}` : String(value)))
      .join('\n')
    expect(logged).not.toBe('')
    for (const secret of [KEY, BUYER, 'test-access-token']) expect(logged).not.toContain(secret)
    expect(shown(TEXT.unconfirmed)).toBe(true)
  })

  it.each(OUTSIDE_CONTRACT)(
    '확인 중을 보이던 화면의 다음 조회 응답이 %s이면 확인 중을 그대로 보이고 console에 남기며, 다음 조회가 완료면 완료로 바뀐다',
    async (_, respond) => {
      answerWith(GET_PAYMENT, paymentAnswer(PENDING))
      answerWith(GET_PAYMENT, respond)
      handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
      renderInApp()
      await advance(0)
      expect(shown(TEXT.pendingDetail)).toBe(true)

      await advance(3_000)
      expect(paymentRequests()).toHaveLength(2)
      expect(shown(TEXT.pendingDetail)).toBe(true)
      expect(errorShown()).toBe(false)
      expect(consoleError).toHaveBeenCalled()

      await advance(3_000)
      expect(paymentRequests()).toHaveLength(3)
      expect(shown(TEXT.succeeded)).toBe(true)
    },
  )

  it.each(OUTSIDE_CONTRACT)(
    '완료나 결제 대기를 보이던 화면의 다시 조회한 응답이 %s이면 그 상태를 그대로 보이고 console에 남긴다',
    async (_, respond) => {
      for (const [payment, text] of [
        [SUCCEEDED, TEXT.succeeded],
        [READY, TEXT.ready],
      ] as const) {
        consoleError.mockClear()
        const before = paymentRequests().length
        answerWith(GET_PAYMENT, paymentAnswer(payment))
        handleWith(GET_PAYMENT, respond)
        const { unmount } = renderInApp()
        await advance(0)
        expect(shown(text)).toBe(true)

        await refocus()
        expect(paymentRequests()).toHaveLength(before + 2)
        expect(shown(text)).toBe(true)
        expect(errorShown()).toBe(false)
        expect(consoleError).toHaveBeenCalled()
        unmount()
      }
    },
  )

  it.each(OUTSIDE_CONTRACT)(
    '승인 요청의 결과를 모르는 화면의 조회 응답이 %s이면 아직 확인하지 못함과 다시 보내기를 보이고 이어 조회해, 다음 조회가 완료면 완료로 바뀐다',
    async (_, respond) => {
      markToSend()
      handleWith(APPROVE_PAYMENT, disconnect)
      answerWith(GET_PAYMENT, respond)
      answerWith(GET_PAYMENT, paymentAnswer(READY))
      handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
      const { router } = renderInApp(RESULT_WITH_KEY)
      await advance(0)

      expect(errorShown()).toBe(false)
      expect(shown(TEXT.unconfirmed)).toBe(true)
      expect(resendButton()).toBeTruthy()
      expect(consoleError).toHaveBeenCalled()
      expect(recordOf()?.state).toBe('UNKNOWN')
      expect(searchOf(router).get('paymentKey')).toBe(KEY)

      await advance(3_000)
      expect(shown(TEXT.unconfirmed)).toBe(true)

      await advance(3_000)
      expect(shown(TEXT.succeeded)).toBe(true)
      expect(approveRequests()).toHaveLength(1)
    },
  )

  it.each(OUTSIDE_CONTRACT)(
    '승인 요청 기록이 결제사 장애인 화면의 조회 응답이 %s이면 아직 확인하지 못함과 다시 보내기를 보이고, 다음 조회가 완료면 완료로 바뀐다',
    async (_, respond) => {
      writeRecord(PAYMENT, { ...unknownRecord(), state: 'PG_UNAVAILABLE' })
      answerWith(GET_PAYMENT, respond)
      handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
      renderInApp()
      await advance(0)

      expect(errorShown()).toBe(false)
      expect(shown(TEXT.unconfirmed)).toBe(true)
      expect(resendButton()).toBeTruthy()
      expect(consoleError).toHaveBeenCalled()
      expect(recordOf()?.state).toBe('PG_UNAVAILABLE')

      await refocus()
      expect(shown(TEXT.succeeded)).toBe(true)
      expect(approveRequests()).toHaveLength(0)
    },
  )

  it.each(OUTSIDE_CONTRACT)(
    '아직 확인하지 못함을 보이던 화면은 조회 응답이 %s이면, 다른 탭이 기록을 지운 뒤 돌아와도 오류 화면으로 바뀌지 않고 다시 조회한 완료를 보인다',
    async (_, respond) => {
      writeRecord(PAYMENT, unknownRecord())
      const refetch = deferred<Answer>()
      answerWith(GET_PAYMENT, respond)
      answerWith(GET_PAYMENT, () => refetch.promise)
      renderInApp()
      await advance(0)
      expect(shown(TEXT.unconfirmed)).toBe(true)

      writeRecord(PAYMENT, null)
      await refocus()
      expect(paymentRequests()).toHaveLength(2)
      expect(errorShown()).toBe(false)

      await act(async () => refetch.resolve(paymentAnswer(SUCCEEDED)))
      expect(errorShown()).toBe(false)
      expect(shown(TEXT.succeeded)).toBe(true)
    },
  )

  it.each([
    ['더 결제할 수 없는 주문', 'ORDER_NOT_PAYABLE', TEXT.notPayable],
    ['끝난 결제', 'PAYMENT_ATTEMPT_CLOSED', TEXT.closed],
  ])(
    '승인 요청이 %s라는 거절을 받은 뒤 결제 상태 조회가 계약에 없는 응답을 받아도 그 안내가 그대로다',
    async (_, code, text) => {
      for (const [, respond] of OUTSIDE_CONTRACT) {
        localStorage.clear()
        signIn(BUYER)
        consoleError.mockClear()
        const before = paymentRequests().length
        markToSend()
        answerWith(APPROVE_PAYMENT, paymentErrorAnswer(code))
        handleWith(GET_PAYMENT, respond)
        const { unmount } = renderInApp(RESULT_WITH_KEY)
        await advance(0)

        expect(paymentRequests().length).toBeGreaterThan(before)
        expect(shown(text)).toBe(true)
        expect(errorShown()).toBe(false)
        expect(consoleError).toHaveBeenCalled()
        unmount()
      }
    },
  )
})
