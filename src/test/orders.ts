import {
  type CreateOrderRequest,
  type CreatedOrder,
  type CreatedOrderStatus,
  type InProgressOrder,
  type OrderCancelResult,
  type OrderHistoryDetail,
  type OrderHistoryEntry,
  type OrderHistoryStatus,
  type OrderSource,
  type RefundSummary,
} from '../api/orders'
import type { PaymentApproveRequest, PaymentStart, PaymentStartRequest, PaymentStatus } from '../api/payments'
import { useAuthStore } from '../store/authStore'
import { NO_ANSWER, handleWith, sentRequests, type Answer, type Handler, type SentRequest } from './authServer'
import { orderLineOf } from './products'

export const CREATE_ORDER = { method: 'POST', path: '/orders' }
export const GET_ORDER_HISTORY = { method: 'GET', path: '/orders' }
export const GET_ORDER_DETAIL = /^\/orders\/\d+$/
export const IN_PROGRESS_ORDER = '/orders/in-progress'
export const ABANDON_ORDER = /^\/orders\/\d+\/abandon$/
export const CANCEL_ORDER = /^\/orders\/\d+\/cancel$/
export const START_PAYMENT = '/payments'
export const APPROVE_PAYMENT = /^\/payments\/[^/]+\/approve$/
export const GET_PAYMENT = /^\/payments\/[^/]+$/

const STATUS_OF_CODE: Record<string, number> = {
  INVALID_REQUEST: 400,
  CANCEL_ITEMS_INVALID: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  ORDER_NOT_FOUND: 404,
  PAYMENT_NOT_FOUND: 404,
  REFUND_NOT_FOUND: 404,
  PAYMENT_PG_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
}

/** 거부와 서버 오류다. 표에 없는 `code`는 409다. */
export const orderErrorAnswer = (code: string): Answer => ({
  status: STATUS_OF_CODE[code] ?? 409,
  body: { code, message: '요청 실패', data: null },
})
export const paymentErrorAnswer = orderErrorAnswer

const success = (status: number, data: unknown): Answer => ({ status, body: { code: 'SUCCESS', message: '성공', data } })

export const createdOrderAnswer = (order: unknown) => success(201, order)
/** 진행 중인 주문이 없으면 `null`을 준다. */
export const inProgressOrderAnswer = (order: unknown) => success(200, { order })
export const abandonedOrderAnswer = (order: unknown) => success(200, order)
export const orderHistoryAnswer = (page: unknown) => success(200, page)
export const orderDetailAnswer = (order: unknown) => success(200, order)
export const canceledOrderAnswer = (result: unknown) => success(200, result)
/** 결제 시작, 승인 요청, 결제 상태 조회의 성공 응답이다. */
export const paymentAnswer = (payment: unknown) => success(200, payment)

/** 요청에 실린 토큰은 회원마다 다르지 않아, 요청을 받은 때 로그인한 회원의 것으로 본다. */
const memberEmail = () => {
  const { user } = useAuthStore.getState()
  if (!user) throw new Error('로그인하지 않았는데 요청을 보냈습니다')
  return user.email
}

/** 이 기기의 시간대로 2026.11.18 10:05에 결제한 주문이다. */
export const historyEntryOf = (orderId: number, change: Partial<OrderHistoryEntry> = {}): OrderHistoryEntry => ({
  orderId,
  orderedAt: new Date(2026, 10, 18, 10, 5).toISOString(),
  totalPrice: 58000,
  productName: `상품 ${orderId}`,
  itemCount: 1,
  historyStatus: 'PAID',
  cancelRefund: null,
  rejectedRefund: null,
  ...change,
})

/** 주문 내역 목록 조회마다 `orders`가 전부인 목록으로 답한다. */
export const answerOrderHistory = (...orders: OrderHistoryEntry[]) =>
  handleWith(GET_ORDER_HISTORY, async () => orderHistoryAnswer({ orders, nextCursor: null }))

/** 품목이 하나인 주문 상세다. */
export const historyDetailOf = (orderId: number, change: Partial<OrderHistoryDetail> = {}): OrderHistoryDetail => ({
  ...historyEntryOf(orderId),
  items: [
    {
      orderItemId: 1,
      productId: 1,
      productName: `상품 ${orderId}`,
      unitPrice: 58000,
      quantity: 1,
      cancelledQuantity: 0,
    },
  ],
  ...change,
})

/** 지금 로그인한 회원의 주문이 `orders`일 때의 주문 상세 조회에 답한다. 남의 주문은 없는 주문과 같다. */
export const answerOrderDetail = (...orders: OrderHistoryDetail[]) => {
  const owner = memberEmail()
  handleWith(GET_ORDER_DETAIL, async ({ url }) => {
    const order = memberEmail() === owner && orders.find(({ orderId }) => orderId === detailIdOf(url))
    return order ? orderDetailAnswer(order) : orderErrorAnswer('ORDER_NOT_FOUND')
  })
}

/** 주문을 만든 때부터 센 결제 기한 */
const PAYMENT_DEADLINE_MS = 3_600_000
const SETTLE_MS = 10_000
export const FAILURE_REASON = '카드사에서 승인을 거절했습니다.'

interface ServerPayment {
  paymentNumber: string
  status: PaymentStatus
  failureReason?: string
  refundAmount?: number
}

interface ServerCancelRefund extends RefundSummary {
  /** 요청으로 취소했을 때만 있다 */
  cancelIdempotencyKey?: string
}

interface ServerOrder {
  email: string
  /** 요청으로 만든 주문에만 있다 */
  idempotencyKey?: string
  createdAt: number
  canceled: boolean
  /** 취소로 연 환불. 연 순서 */
  cancelRefunds: ServerCancelRefund[]
  /** 진행 중인 주문으로 답할 내용 */
  content: InProgressOrder
  /** 시작한 순서 */
  payments: ServerPayment[]
}

/** 만든 순서 */
let orders: ServerOrder[] = []

/**
 * 결제 키로 고르는 승인 요청의 결과다. 결제사 장애는 처음 한 번만이고 다시 보내면 완료다.
 * `PENDING_THEN_…`은 확인 중이었다가 10초 뒤 확정되고, `PENDING`은 확정되지 않는다.
 */
export type PaymentOutcome =
  | 'SUCCEEDED'
  | 'FAILED'
  | 'FAILED_WITHOUT_REASON'
  | 'REJECTED'
  | 'PG_UNAVAILABLE'
  | 'PENDING'
  | 'PENDING_THEN_SUCCEEDED'
  | 'PENDING_THEN_REJECTED'

const outcomes = new Map<string, PaymentOutcome>()

/** 승인 요청에 실으면 `outcome`이 되는 결제 키 */
export const paymentKeyFor = (outcome: PaymentOutcome) => {
  const paymentKey = `pg-key-${outcomes.size + 1}`
  outcomes.set(paymentKey, outcome)
  return paymentKey
}

/** 확인 중인 결제가 있으면 결제 기한이 지나도 결제 전이다. */
const statusOf = ({ canceled, payments, createdAt }: ServerOrder): CreatedOrderStatus => {
  if (canceled) return 'CANCELED'
  if (payments.some(({ status }) => status === 'SUCCEEDED')) return 'PAID'
  const isPending = payments.some(({ status }) => status === 'PENDING')
  return !isPending && Date.now() >= createdAt + PAYMENT_DEADLINE_MS ? 'CANCELED' : 'INIT'
}

const closeReadyPayments = ({ payments }: ServerOrder) => {
  for (const payment of payments) if (payment.status === 'READY') payment.status = 'EXPIRED'
}

const addOrder = (email: string, items: CreateOrderRequest['items'], orderSource: OrderSource, idempotencyKey?: string) => {
  const lines = items.map(({ productId, quantity }) => orderLineOf(productId, quantity))
  const order: ServerOrder = {
    email,
    idempotencyKey,
    createdAt: Date.now(),
    canceled: false,
    cancelRefunds: [],
    content: {
      orderId: 101 + orders.length,
      totalPrice: lines.reduce((sum, { unitPrice, quantity }) => sum + unitPrice * quantity, 0),
      orderSource,
      items: lines,
    },
    payments: [],
  }
  orders.push(order)
  return order
}

/** 앞서 시작한 결제 대기는 중단이 된다. */
const addPayment = (order: ServerOrder): PaymentStart => {
  closeReadyPayments(order)
  const { orderId, totalPrice } = order.content
  const payment = { paymentNumber: `pay_${orderId}_${order.payments.length + 1}`, status: 'READY' as const }
  order.payments.push(payment)
  return { ...payment, amount: totalPrice }
}

const orderOf = (orderId: number) => {
  const order = orders.find(({ content }) => content.orderId === orderId)
  if (!order) throw new Error('가짜 서버에 없는 주문입니다')
  return order
}

const toCreatedOrder = (order: ServerOrder): CreatedOrder => {
  const { orderId, totalPrice } = order.content
  return { orderId, totalPrice, status: statusOf(order) }
}

/** 화면을 거치지 않고 회원의 주문을 만든다. */
export const placeOrder = (email: string, items: CreateOrderRequest['items'], orderSource: OrderSource = 'DIRECT') =>
  toCreatedOrder(addOrder(email, items, orderSource))

/** 화면을 거치지 않고 그 주문의 결제를 시작한다. */
export const startPaymentOf = (orderId: number) => addPayment(orderOf(orderId))

/** 화면을 거치지 않고 회원의 결제 완료인 주문을 만든다. */
export const placePaidOrder = (email: string, items: CreateOrderRequest['items']) => {
  const order = addOrder(email, items, 'DIRECT')
  addPayment(order)
  order.payments[0].status = 'SUCCEEDED'
  return toCreatedOrder(order)
}

/** 결제 완료인 주문이면 주문 금액의 환불을 연다. */
const cancelOrder = (order: ServerOrder, cancelIdempotencyKey?: string) => {
  if (statusOf(order) === 'PAID') {
    order.cancelRefunds.push({ amount: order.content.totalPrice, status: 'PENDING', cancelIdempotencyKey })
  }
  order.canceled = true
}

/** 화면을 거치지 않고 그 주문을 취소한다. */
export const cancelPlacedOrder = (orderId: number) => cancelOrder(orderOf(orderId))

/** 그 주문의 취소로 연 환불 */
export const cancelRefundsOf = (orderId: number): readonly RefundSummary[] => orderOf(orderId).cancelRefunds

/** 그 주문의 취소 환불을 완료로 바꾼다. */
export const completeCancelRefundOf = (orderId: number) => {
  for (const refund of orderOf(orderId).cancelRefunds) refund.status = 'SUCCEEDED'
}

/** 회원이 만든 모든 주문. 만든 순서 */
export const ordersOf = (email: string) => orders.filter((order) => order.email === email).map(toCreatedOrder)

export const orderStatusOf = (orderId: number) => statusOf(orderOf(orderId))

/** 그 주문에 마지막으로 시작한 결제 */
export const latestPaymentOf = (orderId: number) => orderOf(orderId).payments.at(-1)!

/** 회원의 진행 중인 주문 */
export const inProgressOrderOf = (email: string): InProgressOrder | null => {
  const order = orders.find((o) => o.email === email && statusOf(o) === 'INIT')
  if (!order) return null
  const pending = order.payments.find(({ status }) => status === 'PENDING')
  return { ...order.content, ...(pending && { pendingPaymentNumber: pending.paymentNumber }) }
}

/** 같은 주문 멱등 키면 처음 주문을 돌려준다. 상품과 금액은 판정하지 않는다. */
export const createInServer: Handler = async ({ body, headers }) => {
  const email = memberEmail()
  const idempotencyKey = headers['idempotency-key'] as string
  const bound = orders.find((order) => order.email === email && order.idempotencyKey === idempotencyKey)
  if (bound) return createdOrderAnswer(toCreatedOrder(bound))
  if (inProgressOrderOf(email)) return orderErrorAnswer('ORDER_IN_PROGRESS')
  const { items, orderSource } = body as CreateOrderRequest
  return createdOrderAnswer(toCreatedOrder(addOrder(email, items, orderSource, idempotencyKey)))
}

export const abandonInServer: Handler = async (request) => {
  const orderId = abandonedIdOf(request)
  cancelPlacedOrder(orderId)
  return abandonedOrderAnswer({ orderId, status: 'CANCELED' })
}

export const startInServer: Handler = async ({ body }) => {
  const order = orderOf((body as PaymentStartRequest).orderId)
  if (statusOf(order) === 'CANCELED') return paymentErrorAnswer('ORDER_NOT_PAYABLE')
  return paymentAnswer(addPayment(order))
}

/** 남의 결제는 없는 결제와 같다. */
const answerPayment = (url: string, answer: (payment: ServerPayment, order: ServerOrder) => Answer): Answer => {
  const email = memberEmail()
  for (const order of orders.filter((o) => o.email === email)) {
    const payment = order.payments.find(({ paymentNumber }) => paymentNumber === paymentNumberOf(url))
    if (!payment) continue
    if (statusOf(order) === 'CANCELED') closeReadyPayments(order)
    return answer(payment, order)
  }
  return paymentErrorAnswer('PAYMENT_NOT_FOUND')
}

/** 받아들이지 않음이면 `refundAmount`를 돌려준다. */
const settle = (payment: ServerPayment, outcome: Exclude<PaymentOutcome, 'PG_UNAVAILABLE'>, refundAmount: number) => {
  switch (outcome) {
    case 'FAILED':
      return Object.assign(payment, { status: 'FAILED', failureReason: FAILURE_REASON })
    case 'FAILED_WITHOUT_REASON':
      return Object.assign(payment, { status: 'FAILED' })
    case 'REJECTED':
      return Object.assign(payment, { status: 'REJECTED', refundAmount })
    case 'PENDING_THEN_SUCCEEDED':
      setTimeout(() => settle(payment, 'SUCCEEDED', refundAmount), SETTLE_MS)
      return Object.assign(payment, { status: 'PENDING' })
    case 'PENDING_THEN_REJECTED':
      setTimeout(() => settle(payment, 'REJECTED', refundAmount), SETTLE_MS)
      return Object.assign(payment, { status: 'PENDING' })
    default:
      return Object.assign(payment, { status: outcome })
  }
}

/** 결제 대기면 결제 키로 고른 결과로 끝내고, 이미 결과가 있으면 그 결과로 답한다. */
export const approveInServer: Handler = async ({ url, body }) =>
  answerPayment(url, (payment, order) => {
    if (payment.status === 'EXPIRED') {
      return paymentErrorAnswer(statusOf(order) === 'CANCELED' ? 'ORDER_NOT_PAYABLE' : 'PAYMENT_ATTEMPT_CLOSED')
    }
    if (payment.status !== 'READY') return paymentAnswer(payment)
    const { paymentKey } = body as PaymentApproveRequest
    const outcome = outcomes.get(paymentKey)
    if (!outcome) throw new Error('결과를 고르지 않은 결제 키입니다')
    if (outcome === 'PG_UNAVAILABLE') {
      outcomes.set(paymentKey, 'SUCCEEDED')
      return paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE')
    }
    return paymentAnswer(settle(payment, outcome, order.content.totalPrice))
  })

/** 확인 중이거나 완료됐거나 받아들여지지 않은 결제가 없는 주문은 주문 내역에 보이지 않는다. */
const historyStatusOf = ({ canceled, payments }: ServerOrder): OrderHistoryStatus | null => {
  const has = (status: PaymentStatus) => payments.some((payment) => payment.status === status)
  if (has('PENDING')) return 'PENDING'
  if (has('SUCCEEDED')) return canceled ? 'CANCELED' : 'PAID'
  return has('REJECTED') ? 'REJECTED' : null
}

/** 불성립 환불은 모두 환불 진행 중이다. */
const toHistoryEntry = (order: ServerOrder): OrderHistoryEntry | null => {
  const historyStatus = historyStatusOf(order)
  if (!historyStatus) return null
  const { orderId, totalPrice, items } = order.content
  const [cancelRefund] = order.cancelRefunds
  const rejectedAmount = order.payments.reduce((sum, payment) => sum + (payment.refundAmount ?? 0), 0)
  return {
    orderId,
    orderedAt: new Date(order.createdAt).toISOString(),
    totalPrice,
    productName: items[0].productName,
    itemCount: items.length,
    historyStatus,
    cancelRefund: cancelRefund ? { amount: cancelRefund.amount, status: cancelRefund.status } : null,
    rejectedRefund: rejectedAmount > 0 ? { amount: rejectedAmount, status: 'PENDING' } : null,
  }
}

const toHistoryDetail = (order: ServerOrder): OrderHistoryDetail | null => {
  const entry = toHistoryEntry(order)
  return (
    entry && {
      ...entry,
      items: order.content.items.map((item, index) => ({
        ...item,
        orderItemId: index + 1,
        cancelledQuantity: entry.historyStatus === 'CANCELED' ? item.quantity : 0,
      })),
    }
  )
}

/** 늦게 만든 주문부터 한 번에 모두 준다. */
const historyInServer: Handler = async () => {
  const email = memberEmail()
  const entries = orders.filter((order) => order.email === email).map(toHistoryEntry)
  return orderHistoryAnswer({ orders: entries.filter((entry) => entry !== null).reverse(), nextCursor: null })
}

/** 남의 주문과 주문 내역에 보이지 않는 주문은 없는 주문과 같다. */
export const detailInServer: Handler = async ({ url }) => {
  const email = memberEmail()
  const order = orders.find((o) => o.email === email && o.content.orderId === detailIdOf(url))
  const detail = order ? toHistoryDetail(order) : null
  return detail ? orderDetailAnswer(detail) : orderErrorAnswer('ORDER_NOT_FOUND')
}

/** 같은 취소 멱등 키면 새로 취소하지 않고 처음 취소의 환불 금액과 지금 환불 상태를 돌려준다. */
export const cancelInServer: Handler = async ({ url, headers }) => {
  const email = memberEmail()
  const cancelIdempotencyKey = headers['idempotency-key'] as string
  const order = orders.find((o) => o.email === email && o.content.orderId === canceledIdOf(url))
  if (!order) return orderErrorAnswer('ORDER_NOT_FOUND')
  const findRefund = () => order.cancelRefunds.find((refund) => refund.cancelIdempotencyKey === cancelIdempotencyKey)
  if (!findRefund()) {
    if (historyStatusOf(order) !== 'PAID') return orderErrorAnswer('ORDER_NOT_CANCELLABLE')
    cancelOrder(order, cancelIdempotencyKey)
  }
  const { amount, status } = findRefund()!
  const result: OrderCancelResult = {
    orderId: order.content.orderId,
    status: 'CANCELED',
    refundStatus: status,
    refundedAmount: amount,
    remainingAmount: 0,
  }
  return canceledOrderAnswer(result)
}

/** 서버는 취소를 처리했지만 앞의 `count`번은 답이 오지 않는다. */
export const loseCancelAnswers = (count: number) => {
  let lost = 0
  handleWith(CANCEL_ORDER, async (request) => {
    const answer = await cancelInServer(request)
    return lost++ < count ? NO_ANSWER : answer
  })
}

/** 주문과 결제 요청에 가짜 서버가 답하게 한다. 앞서 만든 주문과 결제는 없어진다. */
export const runOrderServer = () => {
  orders = []
  outcomes.clear()
  handleWith(CREATE_ORDER, createInServer)
  handleWith(GET_ORDER_HISTORY, historyInServer)
  handleWith(GET_ORDER_DETAIL, detailInServer)
  handleWith(CANCEL_ORDER, cancelInServer)
  handleWith(IN_PROGRESS_ORDER, async () => inProgressOrderAnswer(inProgressOrderOf(memberEmail())))
  handleWith(ABANDON_ORDER, abandonInServer)
  handleWith(START_PAYMENT, startInServer)
  handleWith(APPROVE_PAYMENT, approveInServer)
  handleWith(GET_PAYMENT, async ({ url }) => answerPayment(url, (payment) => paymentAnswer(payment)))
}

const requestsTo = (method: string, path: RegExp) =>
  sentRequests().filter((request) => request.method === method && path.test(request.url))

/** 보낸 주문 생성 */
export const createRequests = () => requestsTo('POST', /\/orders$/)
/** 보낸 주문 생성에 실린 주문 멱등 키 */
export const orderKeys = () => createRequests().map(({ headers }) => headers['idempotency-key'])
/** 보낸 주문 내역 목록 조회 */
export const historyRequests = () => requestsTo('GET', /\/orders(\?.*)?$/)
const queryOf = (url: string) => url.split('?')[1] ?? ''
/** 보낸 주문 내역 목록 조회마다 주소의 `?` 뒤. 없으면 빈 문자열이다 */
export const historyQueries = () => historyRequests().map(({ url }) => queryOf(url))
/** 보낸 주문 상세 조회 */
export const detailRequests = () => requestsTo('GET', /\/orders\/\d+$/)
const detailIdOf = (url: string) => Number(/\/orders\/(\d+)$/.exec(url)?.[1])
/** 보낸 주문 상세 조회의 주문 번호 */
export const detailIds = () => detailRequests().map(({ url }) => detailIdOf(url))
/** 보낸 진행 중인 주문 조회 */
export const inProgressRequests = () => requestsTo('GET', /\/orders\/in-progress$/)
/** 보낸 기존 주문 포기 */
export const abandonRequests = () => requestsTo('POST', /\/orders\/\d+\/abandon$/)

/** 보낸 기존 주문 포기의 주문 번호 */
export const abandonedIdOf = ({ url }: SentRequest) => Number(/\/orders\/(\d+)\/abandon$/.exec(url)?.[1])

/** 보낸 취소 */
export const cancelRequests = () => requestsTo('POST', /\/orders\/\d+\/cancel$/)
const canceledIdOf = (url: string) => Number(/\/orders\/(\d+)\/cancel$/.exec(url)?.[1])
/** 보낸 취소의 주문 번호 */
export const canceledIds = () => cancelRequests().map(({ url }) => canceledIdOf(url))
/** 보낸 취소에 실린 취소 멱등 키 */
export const cancelKeys = () => cancelRequests().map(({ headers }) => headers['idempotency-key'])

/** 보낸 결제 시작 */
export const startRequests = () => requestsTo('POST', /\/payments$/)
/** 보낸 결제 시작에 실린 결제 멱등 키 */
export const paymentKeys = () => startRequests().map(({ headers }) => headers['idempotency-key'])
/** 보낸 승인 요청 */
export const approveRequests = () => requestsTo('POST', /\/payments\/[^/]+\/approve$/)
/** 보낸 결제 상태 조회 */
export const paymentRequests = () => requestsTo('GET', /\/payments\/[^/]+$/)

/** 승인 요청과 결제 상태 조회의 주소에 실린 결제 번호 */
export const paymentNumberOf = (url: string) =>
  decodeURIComponent(/\/payments\/([^/]+)(?:\/approve)?$/.exec(url)?.[1] ?? '')

/** 보낸 승인 요청마다 결제 번호와 본문 */
export const approvals = () => approveRequests().map(({ url, body }) => [paymentNumberOf(url), body])
/** 보낸 결제 상태 조회의 결제 번호 */
export const queriedNumbers = () => paymentRequests().map(({ url }) => paymentNumberOf(url))
