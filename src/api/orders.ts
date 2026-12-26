import type { RequestAsMemberOptions } from './client'
import { MalformedResponseError } from './errors'
import { requestData } from './memberRequest'

export interface OrderItem {
  productId: number
  quantity: number
}

export const ORDER_SOURCES = ['CART', 'DIRECT'] as const

export type OrderSource = (typeof ORDER_SOURCES)[number]

export interface CreateOrderRequest {
  items: OrderItem[]
  /** 본 금액(원). 주문서에 보이는 합계다 */
  expectedAmount: number
  orderSource: OrderSource
}

/** 주문 생성이 돌려주는 주문 상태다. 주문 내역의 구분은 `OrderHistoryStatus`다. */
export const CREATED_ORDER_STATUSES = ['INIT', 'PAID', 'CANCELED'] as const

export type CreatedOrderStatus = (typeof CREATED_ORDER_STATUSES)[number]

export interface CreatedOrder {
  orderId: number
  /** 주문 금액(원) */
  totalPrice: number
  status: CreatedOrderStatus
}

export interface AbandonedOrder {
  orderId: number
  status: 'CANCELED'
}

export interface InProgressOrderItem {
  productId: number
  productName: string
  /** 단가(원) */
  unitPrice: number
  quantity: number
}

export interface InProgressOrder {
  orderId: number
  /** 주문 금액(원) */
  totalPrice: number
  orderSource: OrderSource
  /** 결제를 확인 중일 때만 있다 */
  pendingPaymentNumber?: string
  items: InProgressOrderItem[]
}

export const ORDER_HISTORY_STATUSES = ['PENDING', 'PAID', 'CANCELED', 'REJECTED'] as const

/** 주문 내역 구분이다. 확인 중, 결제 완료, 전부 취소, 결제 불성립 순이다. */
export type OrderHistoryStatus = (typeof ORDER_HISTORY_STATUSES)[number]

export const REFUND_STATUSES = ['PENDING', 'SUCCEEDED'] as const

/** 환불 진행 중이거나 환불 완료다. */
export type RefundStatus = (typeof REFUND_STATUSES)[number]

export interface RefundSummary {
  /** 금액(원) */
  amount: number
  status: RefundStatus
}

export interface OrderHistoryEntry {
  orderId: number
  /** 시간대가 붙은 시각 */
  orderedAt: string
  /** 주문 금액(원) */
  totalPrice: number
  /** 첫 품목의 상품 이름 */
  productName: string
  itemCount: number
  historyStatus: OrderHistoryStatus
  /** 취소 환불. 없으면 null */
  cancelRefund: RefundSummary | null
  /** 불성립 환불. 없으면 null */
  rejectedRefund: RefundSummary | null
}

export interface OrderHistoryPage {
  orders: OrderHistoryEntry[]
  /** 다음 조회에 실을 이어 볼 위치. 더 없으면 null */
  nextCursor: number | null
}

export interface OrderHistoryItem {
  orderItemId: number
  productId: number
  productName: string
  /** 단가(원) */
  unitPrice: number
  quantity: number
  cancelledQuantity: number
}

export interface OrderHistoryDetail extends OrderHistoryEntry {
  items: OrderHistoryItem[]
}

export const ORDER_CANCEL_STATUSES = ['PAID', 'CANCELED'] as const

export interface OrderCancelResult {
  orderId: number
  status: (typeof ORDER_CANCEL_STATUSES)[number]
  refundStatus: RefundStatus
  /** 환불 금액(원) */
  refundedAmount: number
  /** 더 취소할 수 있는 금액(원) */
  remainingAmount: number
}

/** 로그인 필요 응답은 `memberRequest.ts`가 `LoginError`로 바꾸므로 여기 없다. */
export const ORDER_ERROR_CODES = {
  create: [
    'INVALID_REQUEST',
    'ORDER_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_IN_PROGRESS',
    'ORDER_PRODUCT_NOT_ORDERABLE',
    'ORDER_OUT_OF_STOCK',
    'ORDER_AMOUNT_CHANGED',
    'INTERNAL_ERROR',
  ],
  inProgress: ['INTERNAL_ERROR'],
  abandon: ['INVALID_REQUEST', 'ORDER_NOT_FOUND', 'ORDER_ALREADY_PAID', 'PAYMENT_RESULT_PENDING', 'INTERNAL_ERROR'],
  history: ['INVALID_REQUEST', 'INTERNAL_ERROR'],
  detail: ['INVALID_REQUEST', 'ORDER_NOT_FOUND', 'INTERNAL_ERROR'],
  cancel: [
    'FORBIDDEN',
    'INVALID_REQUEST',
    'ORDER_NOT_FOUND',
    'CANCEL_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_NOT_CANCELLABLE',
    'CANCEL_ITEMS_INVALID',
    'CANCEL_QUANTITY_EXCEEDED',
    'REFUND_NOT_FOUND',
    'REFUND_NOT_RETRYABLE',
    'INTERNAL_ERROR',
  ],
} as const

export type OrderRequestKind = keyof typeof ORDER_ERROR_CODES

export type OrderErrorCode<R extends OrderRequestKind> = (typeof ORDER_ERROR_CODES)[R][number]

/** 서버가 `code`를 실어 거절한 응답이다. 응답을 못 받은 것은 이 오류가 아니다. 메시지는 console에 남아 `code`를 넣지 않는다. */
export class OrderError extends Error {
  readonly code: string

  constructor(code: string, message = '주문 요청이 거절됐습니다') {
    super(message)
    this.name = 'OrderError'
    this.code = code
  }
}

type SendOptions = Pick<RequestAsMemberOptions, 'isWanted'>

const toOrderError = (code: string) => new OrderError(code)

export const createOrder = async (
  memberId: number,
  body: CreateOrderRequest,
  idempotencyKey: string,
  { isWanted }: SendOptions = {},
): Promise<CreatedOrder> => {
  const data = await requestData(
    memberId,
    { method: 'post', url: '/orders', data: body, headers: { 'Idempotency-Key': idempotencyKey } },
    { successStatus: 201, toError: toOrderError, resend: true, isWanted },
  )
  const order = parseCreatedOrder(data)
  if (!order) throw new MalformedResponseError()
  return order
}

/** 진행 중인 주문이 없으면 `null`이다. */
export const getInProgressOrder = async (memberId: number): Promise<InProgressOrder | null> => {
  const data = await requestData(
    memberId,
    { url: '/orders/in-progress' },
    { successStatus: 200, toError: toOrderError, resend: true },
  )
  const parsed = isRecord(data) ? parseInProgressOrder(data.order) : null
  if (!parsed) throw new MalformedResponseError()
  return parsed.order
}

export const abandonOrder = async (
  memberId: number,
  orderId: number,
  { isWanted }: SendOptions = {},
): Promise<AbandonedOrder> => {
  const data = await requestData(
    memberId,
    { method: 'post', url: `/orders/${orderId}/abandon` },
    { successStatus: 200, toError: toOrderError, resend: true, isWanted },
  )
  const order = parseAbandonedOrder(data, orderId)
  if (!order) throw new MalformedResponseError()
  return order
}

/** `cursor`는 앞 응답의 `nextCursor`고, 처음 조회면 `null`이다. */
export const getOrderHistory = async (memberId: number, cursor: number | null): Promise<OrderHistoryPage> => {
  const data = await requestData(
    memberId,
    { url: '/orders', ...(cursor !== null && { params: { cursor } }) },
    { successStatus: 200, toError: toOrderError, resend: true },
  )
  const page = parseOrderHistoryPage(data)
  if (!page) throw new MalformedResponseError()
  return page
}

/** 정확히 나타낼 수 없는 큰 주문 번호는 반올림돼 다른 주문을 조회할 수 있어 보내지 않는다. */
export const getOrderDetail = async (memberId: number, orderId: number): Promise<OrderHistoryDetail> => {
  if (!isPositiveInteger(orderId)) throw new OrderError('INVALID_REQUEST')
  const data = await requestData(
    memberId,
    { url: `/orders/${orderId}` },
    { successStatus: 200, toError: toOrderError, resend: true },
  )
  const order = parseOrderHistoryDetail(data, orderId)
  if (!order) throw new MalformedResponseError()
  return order
}

/** 남은 수량 전부를 취소한다. 결과를 모르는 앞 취소가 있으면 그 취소 멱등 키를 준다. */
export const cancelOrder = async (
  memberId: number,
  orderId: number,
  cancelIdempotencyKey: string,
  { isWanted }: SendOptions = {},
): Promise<OrderCancelResult> => {
  const data = await requestData(
    memberId,
    {
      method: 'post',
      url: `/orders/${orderId}/cancel`,
      headers: { 'Idempotency-Key': cancelIdempotencyKey },
    },
    { successStatus: 200, toError: toOrderError, resend: true, isWanted },
  )
  const result = parseOrderCancelResult(data, orderId)
  if (!result) throw new MalformedResponseError()
  return result
}

export type OrderFailure<R extends OrderRequestKind> =
  | { kind: 'retryable' }
  | { kind: 'rejected'; code: Exclude<OrderErrorCode<R>, 'INTERNAL_ERROR'> }
  | { kind: 'other' }

/**
 * 응답을 못 받았거나 `INTERNAL_ERROR`면 다시 보낼 수 있다(`retryable`). `code`가 빈 오류 응답도 응답을 못 받은 것으로 본다.
 * 그 요청의 계약 오류 목록에 없는 `code`는 다른 요청에 있어도 그 밖(`other`)이다.
 */
export const classifyOrderError = <R extends OrderRequestKind>(request: R, error: unknown): OrderFailure<R> => {
  if (!(error instanceof OrderError) || error.code === '') return { kind: 'retryable' }
  const { code } = error
  if (!isOrderErrorCode(request, code)) return { kind: 'other' }
  return code === 'INTERNAL_ERROR'
    ? { kind: 'retryable' }
    : { kind: 'rejected', code: code as Exclude<OrderErrorCode<R>, 'INTERNAL_ERROR'> }
}

export type CancelFailure =
  | { kind: 'retryable'; outsideContract: boolean }
  | Extract<OrderFailure<'cancel'>, { kind: 'rejected' }>

/**
 * 취소는 서버가 처리했을 수 있으므로 그 밖(계약에 없는 `code`, 모양이 어긋난 응답)도 결과를 모르는 것으로 보고
 * 다시 보낼 수 있음과 같이 다룬다. `outsideContract`는 계약 밖 응답이었는지다.
 */
export const toCancelFailure = (failure: OrderFailure<'cancel'>): CancelFailure => {
  if (failure.kind === 'rejected') return failure
  return { kind: 'retryable', outsideContract: failure.kind === 'other' }
}

const isOrderErrorCode = <R extends OrderRequestKind>(request: R, code: string): code is OrderErrorCode<R> =>
  (ORDER_ERROR_CODES[request] as readonly string[]).includes(code)

/** 주문 생성의 성공 응답이다. 모양이 어긋나면 `null`이고 그 요청은 그 밖이다. */
export const parseCreatedOrder = (data: unknown): CreatedOrder | null => {
  if (!isRecord(data) || !isPositiveInteger(data.orderId) || !isPositiveInteger(data.totalPrice)) return null
  const { status } = data
  if (!(CREATED_ORDER_STATUSES as readonly unknown[]).includes(status)) return null
  return { orderId: data.orderId, totalPrice: data.totalPrice, status: status as CreatedOrderStatus }
}

/**
 * 진행 중인 주문 조회의 성공 응답에 실린 주문(`order`)이다. 진행 중인 주문이 없으면 `{ order: null }`이고,
 * 모양이 어긋나면 `null`이며 그 요청은 그 밖이다.
 */
export const parseInProgressOrder = (order: unknown): { order: InProgressOrder | null } | null => {
  if (order === null) return { order: null }
  if (!isRecord(order) || !isPositiveInteger(order.orderId) || !isPositiveInteger(order.totalPrice)) return null
  const { orderSource, pendingPaymentNumber, items } = order
  if (!(ORDER_SOURCES as readonly unknown[]).includes(orderSource)) return null
  if (pendingPaymentNumber !== undefined && (typeof pendingPaymentNumber !== 'string' || pendingPaymentNumber === '')) {
    return null
  }
  if (!Array.isArray(items) || items.length === 0) return null
  const parsedItems = items.map(toInProgressOrderItem)
  if (parsedItems.some((item) => item === null)) return null
  return {
    order: {
      orderId: order.orderId,
      totalPrice: order.totalPrice,
      orderSource: orderSource as OrderSource,
      ...(pendingPaymentNumber !== undefined && { pendingPaymentNumber }),
      items: parsedItems as InProgressOrderItem[],
    },
  }
}

/** 기존 주문 포기의 성공 응답이다. 모양이 어긋나거나 주문 번호가 요청한 것과 다르면 `null`이고 그 요청은 그 밖이다. */
export const parseAbandonedOrder = (data: unknown, orderId: number): AbandonedOrder | null => {
  if (!isRecord(data) || data.orderId !== orderId || data.status !== 'CANCELED') return null
  return { orderId, status: 'CANCELED' }
}

/** 주문 내역 목록의 성공 응답이다. 모양이 어긋나면 `null`이고 그 요청은 그 밖이다. */
export const parseOrderHistoryPage = (data: unknown): OrderHistoryPage | null => {
  if (!isRecord(data) || !Array.isArray(data.orders)) return null
  const { nextCursor } = data
  if (nextCursor !== null && !isPositiveInteger(nextCursor)) return null
  const orders = data.orders.map((order) => (isRecord(order) ? toOrderHistoryEntry(order) : null))
  if (orders.some((order) => order === null)) return null
  return { orders: orders as OrderHistoryEntry[], nextCursor }
}

/** 주문 상세의 성공 응답이다. 모양이 어긋나거나 주문 번호가 요청한 것과 다르면 `null`이고 그 요청은 그 밖이다. */
export const parseOrderHistoryDetail = (data: unknown, orderId: number): OrderHistoryDetail | null => {
  if (!isRecord(data) || data.orderId !== orderId) return null
  const entry = toOrderHistoryEntry(data)
  const { items } = data
  if (!entry || !Array.isArray(items) || items.length === 0) return null
  const parsedItems = items.map(toOrderHistoryItem)
  if (parsedItems.some((item) => item === null)) return null
  return { ...entry, items: parsedItems as OrderHistoryItem[] }
}

/** 취소의 성공 응답이다. 모양이 어긋나거나 주문 번호가 요청한 것과 다르면 `null`이고 결과를 모르는 취소다. */
export const parseOrderCancelResult = (data: unknown, orderId: number): OrderCancelResult | null => {
  if (!isRecord(data) || data.orderId !== orderId) return null
  const { status, refundStatus, refundedAmount, remainingAmount } = data
  if (!(ORDER_CANCEL_STATUSES as readonly unknown[]).includes(status) || !isRefundStatus(refundStatus)) return null
  if (!isPositiveInteger(refundedAmount) || !isNonNegativeInteger(remainingAmount)) return null
  return {
    orderId,
    status: status as OrderCancelResult['status'],
    refundStatus,
    refundedAmount,
    remainingAmount,
  }
}

/** 값끼리 맞는지(취소 환불 금액과 취소된 수량 등)는 보지 않고 받은 대로 쓴다. */
const toOrderHistoryEntry = (order: Record<string, unknown>): OrderHistoryEntry | null => {
  const { orderId, orderedAt, totalPrice, productName, itemCount, historyStatus } = order
  if (!isPositiveInteger(orderId) || !isPositiveInteger(totalPrice) || !isPositiveInteger(itemCount)) return null
  if (typeof orderedAt !== 'string' || Number.isNaN(Date.parse(orderedAt))) return null
  if (typeof productName !== 'string') return null
  if (!(ORDER_HISTORY_STATUSES as readonly unknown[]).includes(historyStatus)) return null
  const cancelRefund = toRefundSummary(order.cancelRefund)
  const rejectedRefund = toRefundSummary(order.rejectedRefund)
  if (cancelRefund === undefined || rejectedRefund === undefined) return null
  return {
    orderId,
    orderedAt,
    totalPrice,
    productName,
    itemCount,
    historyStatus: historyStatus as OrderHistoryStatus,
    cancelRefund,
    rejectedRefund,
  }
}

/** 환불이 없다는 `null`은 그대로 두고, 모양이 어긋나면 `undefined`다. */
const toRefundSummary = (refund: unknown): RefundSummary | null | undefined => {
  if (refund === null) return null
  if (!isRecord(refund) || !isPositiveInteger(refund.amount) || !isRefundStatus(refund.status)) return undefined
  return { amount: refund.amount, status: refund.status }
}

const toOrderHistoryItem = (item: unknown): OrderHistoryItem | null => {
  if (!isRecord(item) || typeof item.productName !== 'string') return null
  const { orderItemId, productId, unitPrice, quantity, cancelledQuantity } = item
  if (!isPositiveInteger(orderItemId) || !isPositiveInteger(productId)) return null
  if (!isPositiveInteger(unitPrice) || !isPositiveInteger(quantity) || !isNonNegativeInteger(cancelledQuantity)) {
    return null
  }
  return { orderItemId, productId, productName: item.productName, unitPrice, quantity, cancelledQuantity }
}

const isRefundStatus = (value: unknown): value is RefundStatus =>
  (REFUND_STATUSES as readonly unknown[]).includes(value)

const toInProgressOrderItem = (item: unknown): InProgressOrderItem | null => {
  if (!isRecord(item) || typeof item.productName !== 'string') return null
  const { productId, unitPrice, quantity } = item
  if (!isPositiveInteger(productId) || !isPositiveInteger(unitPrice) || !isPositiveInteger(quantity)) return null
  return { productId, productName: item.productName, unitPrice, quantity }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const isNonNegativeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
