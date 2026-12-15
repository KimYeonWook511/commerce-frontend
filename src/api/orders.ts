import apiClient from './client'

export type OrderStatus = 'INIT' | 'CANCELED' | 'RECEIVED' | 'PAID' | 'COMPLETED'

export type OrderPaymentStatus = 'READY' | 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REJECTED' | 'EXPIRED'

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

/** 주문 생성이 돌려주는 주문 상태다. 주문 내역의 상태는 `OrderStatus`다. */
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

export interface OrderSummary {
  orderId: number
  status: OrderStatus
  totalPrice: number
  /** 시간대 없는 `yyyy-MM-ddTHH:mm` */
  orderedAt: string
  /** 첫 품목의 상품 이름 */
  productName: string
  itemCount: number
  /** 주문 내역에 보일 결제 구분(확인 중, 결제 완료·전부 취소, 결제 불성립)이 없으면 null */
  paymentStatus: OrderPaymentStatus | null
}

export interface OrderList {
  orders: OrderSummary[]
  /** 다음 페이지를 요청할 때 보낼 값. 더 없으면 null */
  nextCursor: number | null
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

export interface CancelOrderResult {
  orderId: number
  status: OrderStatus
  refundStatus: 'PENDING' | 'SUCCEEDED'
  refundedAmount: number
  remainingAmount: number
}

export const cancelOrder = async (orderId: number): Promise<CancelOrderResult> => {
  const res = await apiClient.post(`/orders/${orderId}/cancel`)
  return res.data.data
}

export const ORDER_ERROR_CODES = {
  create: [
    'UNAUTHORIZED',
    'INVALID_REQUEST',
    'ORDER_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_IN_PROGRESS',
    'ORDER_PRODUCT_NOT_ORDERABLE',
    'ORDER_OUT_OF_STOCK',
    'ORDER_AMOUNT_CHANGED',
    'INTERNAL_ERROR',
  ],
  inProgress: ['UNAUTHORIZED', 'INTERNAL_ERROR'],
  abandon: [
    'UNAUTHORIZED',
    'INVALID_REQUEST',
    'ORDER_NOT_FOUND',
    'ORDER_ALREADY_PAID',
    'PAYMENT_RESULT_PENDING',
    'INTERNAL_ERROR',
  ],
} as const

export type OrderRequestKind = keyof typeof ORDER_ERROR_CODES

export type OrderErrorCode<R extends OrderRequestKind> = (typeof ORDER_ERROR_CODES)[R][number]

/** 서버가 `code`를 실어 거절한 응답이다. 응답을 못 받은 것은 이 오류가 아니다. */
export class OrderError extends Error {
  readonly code: string

  constructor(code: string, message: string = code) {
    super(message)
    this.name = 'OrderError'
    this.code = code
  }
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

const toInProgressOrderItem = (item: unknown): InProgressOrderItem | null => {
  if (!isRecord(item) || typeof item.productName !== 'string') return null
  const { productId, unitPrice, quantity } = item
  if (!isPositiveInteger(productId) || !isPositiveInteger(unitPrice) || !isPositiveInteger(quantity)) return null
  return { productId, productName: item.productName, unitPrice, quantity }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0
