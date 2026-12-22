import { v4 as uuidv4 } from 'uuid'
import {
  PaymentError,
  type Payment,
  type PaymentApproveRequest,
  type PaymentStart,
  type PaymentStartRequest,
} from '../api/payments'
import { subtractOrderedItems } from './cart'
import {
  type MockOrder,
  type MockPaymentAttempt,
  expireMockOrder,
  findMockOrder,
  findMockPaymentAttempt,
  isMockOrderPayable,
  mockOrderStatus,
  pendingAttemptOf,
  rejectMockPaymentAttempt,
  settleMockOrders,
} from './orders'

export const MOCK_CHECKOUT_CASES = [
  { id: 'SUCCEEDED', label: '완료' },
  { id: 'FAILED_WITH_REASON', label: '실패(사유 있음)' },
  { id: 'FAILED_WITHOUT_REASON', label: '실패(사유 없음)' },
  { id: 'REJECTED', label: '받아들이지 않음' },
  { id: 'PENDING', label: '확인 중' },
  { id: 'PG_UNAVAILABLE', label: '결제사 장애' },
  { id: 'RESPONSE_LOST', label: '응답 끊김' },
  { id: 'REQUEST_LOST', label: '승인 요청이 서버에 닿지 않음' },
  { id: 'LATE', label: '늦게 처리됨' },
  { id: 'AUTH_FAILED', label: '인증 실패' },
  { id: 'CLOSED', label: '닫기' },
  { id: 'ORDER_EXPIRED', label: '주문 만료' },
  { id: 'RESTARTED_ELSEWHERE', label: '다른 곳에서 결제를 다시 시작함' },
] as const

export type MockCheckoutCaseId = (typeof MOCK_CHECKOUT_CASES)[number]['id']

/** 인증 실패와 닫기는 승인 요청을 보내지 않아 결제 키가 없다. */
export type MockApprovalCaseId = Exclude<MockCheckoutCaseId, 'AUTH_FAILED' | 'CLOSED'>

/** 확인 중을 고를 때 함께 고르는 결과다. 확정되지 않음은 새로고침해 mock 상태가 사라질 때까지 확인 중으로 남는다. */
export const MOCK_PENDING_OUTCOMES = [
  { id: 'SUCCEEDED', label: '10초 뒤 완료' },
  { id: 'FAILED', label: '10초 뒤 실패' },
  { id: 'REJECTED', label: '10초 뒤 받아들이지 않음' },
  { id: 'UNSETTLED', label: '확정되지 않음' },
] as const

export type MockPendingOutcome = (typeof MOCK_PENDING_OUTCOMES)[number]['id']

type MockSettledOutcome = Exclude<MockPendingOutcome, 'UNSETTLED'>

export const MOCK_PENDING_MS = 10_000
export const MOCK_LATE_STEP_MS = 5_000
export const MOCK_FAILURE_REASON = '카드사에서 승인을 거절했습니다.'

const KEY_PREFIX = 'mock'

export function createMockPaymentKey(caseId: MockApprovalCaseId, pendingOutcome: MockPendingOutcome = 'SUCCEEDED'): string {
  return [KEY_PREFIX, caseId, pendingOutcome, uuidv4()].join('.')
}

interface ParsedKey {
  caseId: MockApprovalCaseId
  pendingOutcome: MockPendingOutcome
}

const parseKey = (paymentKey: string): ParsedKey | null => {
  const [prefix, caseId, pendingOutcome] = paymentKey.split('.')
  if (prefix !== KEY_PREFIX) return null
  const isCase = MOCK_CHECKOUT_CASES.some((c) => c.id === caseId) && caseId !== 'AUTH_FAILED' && caseId !== 'CLOSED'
  const isOutcome = MOCK_PENDING_OUTCOMES.some((o) => o.id === pendingOutcome)
  if (!isCase || !isOutcome) return null
  return { caseId: caseId as MockApprovalCaseId, pendingOutcome: pendingOutcome as MockPendingOutcome }
}

/** 회원마다 결제 멱등 키에 묶인 결제 번호 */
const attemptByIdempotencyKey = new Map<string, Map<string, string>>()

const boundAttemptsOf = (email: string): Map<string, string> => {
  let bound = attemptByIdempotencyKey.get(email)
  if (!bound) {
    bound = new Map()
    attemptByIdempotencyKey.set(email, bound)
  }
  return bound
}

/** 처음 한 번만 다르게 처리되는 경우(결제사 장애, 닿지 않음, 늦게 처리됨)를 이미 겪은 결제 키 */
const usedOnceKeys = new Set<string>()

/** 서버에 닿기 전이나 서버가 처리한 뒤에 응답을 잃은 것이다. 서버가 `code`를 실어 거절한 것이 아니다. */
const responseLost = () => new Error('응답을 받지 못했습니다')

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const setPayment = (attempt: MockPaymentAttempt, payment: Payment) => {
  attempt.payment = payment
}

const withAmount = (attempt: MockPaymentAttempt): PaymentStart => ({ ...attempt.payment, amount: attempt.amount })

const startOn = (email: string, order: MockOrder, idempotencyKey: string): MockPaymentAttempt => {
  for (const attempt of order.attempts) {
    if (attempt.payment.status === 'READY') setPayment(attempt, { paymentNumber: attempt.payment.paymentNumber, status: 'EXPIRED' })
  }
  const attempt: MockPaymentAttempt = {
    orderId: order.orderId,
    amount: order.totalPrice,
    payment: { paymentNumber: `pay_${uuidv4()}`, status: 'READY' },
    refunds: [],
  }
  order.attempts.push(attempt)
  boundAttemptsOf(email).set(idempotencyKey, attempt.payment.paymentNumber)
  return attempt
}

/** 결제 시작을 받을 때의 순서로 따진다. 로그인 확인은 mock에서 하지 않는다. 남의 주문은 없는 주문과 같다. */
const judgeStart = (email: string, body: PaymentStartRequest, idempotencyKey: string): PaymentStart => {
  settleMockOrders()
  if (idempotencyKey.length < 1 || idempotencyKey.length > 64 || !isPositiveInteger(body.orderId) || !body.provider) {
    throw new PaymentError('INVALID_REQUEST')
  }
  if (body.provider !== 'TOSSPAYMENTS') throw new PaymentError('PAYMENT_PG_NOT_SUPPORTED')
  const order = findMockOrder(email, body.orderId)
  if (!order) throw new PaymentError('ORDER_NOT_FOUND')

  const boundNumber = boundAttemptsOf(email).get(idempotencyKey)
  const bound = boundNumber === undefined ? undefined : findMockPaymentAttempt(email, boundNumber)?.attempt
  if (bound) {
    if (bound.orderId !== order.orderId) throw new PaymentError('PAYMENT_IDEMPOTENCY_KEY_CONFLICT')
    return withAmount(bound)
  }

  if (mockOrderStatus(order) === 'PAID') throw new PaymentError('ORDER_ALREADY_PAID')
  if (pendingAttemptOf(order)) throw new PaymentError('PAYMENT_RESULT_PENDING')
  if (!isMockOrderPayable(order)) throw new PaymentError('ORDER_NOT_PAYABLE')
  return withAmount(startOn(email, order, idempotencyKey))
}

export async function startMockPayment(
  email: string,
  body: PaymentStartRequest,
  idempotencyKey: string,
): Promise<PaymentStart> {
  return judgeStart(email, body, idempotencyKey)
}

/** 결제사 승인이 드러났을 때다. 받아들일 수 없으면 승인 금액 전부를 돌려주는 받아들이지 않음이다. */
const revealApproval = (order: MockOrder, attempt: MockPaymentAttempt, acceptable: boolean) => {
  const { paymentNumber, status } = attempt.payment
  const canSucceed =
    acceptable &&
    status === 'PENDING' &&
    mockOrderStatus(order) === 'INIT' &&
    !order.attempts.some((a) => a !== attempt && a.payment.status === 'SUCCEEDED')
  if (!canSucceed) {
    rejectMockPaymentAttempt(attempt)
    return
  }
  setPayment(attempt, { paymentNumber, status: 'SUCCEEDED' })
  // 확인 중에 로그인한 회원이 바뀔 수 있어 주문의 회원으로 뺀다.
  if (order.orderSource === 'CART') subtractOrderedItems(order.memberEmail, order.items)
}

const settlePending = (order: MockOrder, attempt: MockPaymentAttempt, outcome: MockSettledOutcome) => {
  if (attempt.payment.status !== 'PENDING') return
  const { paymentNumber } = attempt.payment
  if (outcome === 'FAILED') setPayment(attempt, { paymentNumber, status: 'FAILED', failureReason: MOCK_FAILURE_REASON })
  else revealApproval(order, attempt, outcome === 'SUCCEEDED')
}

/** 결제사 승인 요청을 보내고 받은 답대로 시도를 바꾼다. */
const askPg = (order: MockOrder, attempt: MockPaymentAttempt, { caseId, pendingOutcome }: ParsedKey) => {
  const { paymentNumber } = attempt.payment
  setPayment(attempt, { paymentNumber, status: 'PENDING' })
  switch (caseId) {
    case 'FAILED_WITH_REASON':
      setPayment(attempt, { paymentNumber, status: 'FAILED', failureReason: MOCK_FAILURE_REASON })
      return
    case 'FAILED_WITHOUT_REASON':
      setPayment(attempt, { paymentNumber, status: 'FAILED' })
      return
    case 'REJECTED':
      revealApproval(order, attempt, false)
      return
    case 'PENDING':
      if (pendingOutcome !== 'UNSETTLED') setTimeout(() => settlePending(order, attempt, pendingOutcome), MOCK_PENDING_MS)
      return
    case 'LATE':
      setTimeout(() => settlePending(order, attempt, 'SUCCEEDED'), MOCK_LATE_STEP_MS)
      return
    default:
      revealApproval(order, attempt, true)
  }
}

/** 승인 요청을 받을 때의 순서로 따진다. 로그인 확인은 mock에서 하지 않는다. 남의 결제는 없는 결제와 같다. */
const judgeApproval = (email: string, paymentNumber: string, body: PaymentApproveRequest, key: ParsedKey): Payment => {
  settleMockOrders()
  const { paymentKey, amount } = body
  if (typeof paymentKey !== 'string' || paymentKey.length < 1 || paymentKey.length > 200 || !isPositiveInteger(amount)) {
    throw new PaymentError('INVALID_REQUEST')
  }
  const found = findMockPaymentAttempt(email, paymentNumber)
  if (!found) throw new PaymentError('PAYMENT_NOT_FOUND')
  const { order, attempt } = found

  if (key.caseId === 'ORDER_EXPIRED') expireMockOrder(order)
  if (key.caseId === 'RESTARTED_ELSEWHERE' && attempt.payment.status === 'READY') startElsewhere(email, order)

  // 결제할 수 없게 된 주문의 결제 대기 시도는 이미 중단이 되어 있다.
  const { status } = attempt.payment
  if (status !== 'READY' && status !== 'EXPIRED') return attempt.payment
  if (!isMockOrderPayable(order)) throw new PaymentError('ORDER_NOT_PAYABLE')
  if (status === 'EXPIRED') throw new PaymentError('PAYMENT_ATTEMPT_CLOSED')
  if (amount !== order.totalPrice) {
    setPayment(attempt, { paymentNumber, status: 'FAILED' })
    return attempt.payment
  }
  if (key.caseId === 'PG_UNAVAILABLE' && !usedOnceKeys.has(paymentKey)) {
    usedOnceKeys.add(paymentKey)
    throw new PaymentError('PAYMENT_PG_UNAVAILABLE')
  }
  askPg(order, attempt, key)
  return attempt.payment
}

/** 다른 탭이나 기기에서 같은 주문에 새 결제 시작을 보낸 것이다. 거부되면 아무것도 바뀌지 않는다. */
const startElsewhere = (email: string, order: MockOrder) => {
  try {
    judgeStart(email, { orderId: order.orderId, provider: 'TOSSPAYMENTS' }, uuidv4())
  } catch (error) {
    if (!(error instanceof PaymentError)) throw error
  }
}

/** 결제 키에 담긴 경우대로 처리한다. 응답을 잃는 경우는 `PaymentError`가 아닌 오류를 던진다. */
export async function approveMockPayment(email: string, paymentNumber: string, body: PaymentApproveRequest): Promise<Payment> {
  const key: ParsedKey = parseKey(body.paymentKey) ?? { caseId: 'FAILED_WITHOUT_REASON', pendingOutcome: 'SUCCEEDED' }
  const firstTime = !usedOnceKeys.has(body.paymentKey)

  if (key.caseId === 'REQUEST_LOST' && firstTime) {
    usedOnceKeys.add(body.paymentKey)
    throw responseLost()
  }
  if (key.caseId === 'LATE' && firstTime) {
    usedOnceKeys.add(body.paymentKey)
    setTimeout(() => {
      try {
        judgeApproval(email, paymentNumber, body, key)
      } catch (error) {
        if (!(error instanceof PaymentError)) throw error
      }
    }, MOCK_LATE_STEP_MS)
    throw responseLost()
  }

  // 늦게 처리됨의 결제 키로 다시 보낸 요청은 늦지 않고 곧바로 완료로 처리된다.
  const payment = judgeApproval(email, paymentNumber, body, key.caseId === 'LATE' ? { ...key, caseId: 'SUCCEEDED' } : key)
  if (key.caseId === 'RESPONSE_LOST') throw responseLost()
  return { ...payment }
}

export async function getMockPayment(email: string, paymentNumber: string): Promise<Payment> {
  settleMockOrders()
  const found = findMockPaymentAttempt(email, paymentNumber)
  if (!found) throw new PaymentError('PAYMENT_NOT_FOUND')
  return { ...found.attempt.payment }
}
