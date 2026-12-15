import {
  type CancelOrderResult,
  type CreateOrderRequest,
  type CreatedOrder,
  type CreatedOrderStatus,
  type InProgressOrder,
  type InProgressOrderItem,
  type OrderList,
  type OrderPaymentStatus,
  type OrderSource,
  type OrderSummary,
} from '../api/orders'
import { type Payment } from '../api/payments'
import { MOCK_PRODUCTS } from './products'

const PAGE_SIZE = 20

export interface MockPaymentAttempt {
  orderId: number
  /** 결제 금액(원) */
  amount: number
  payment: Payment
}

export interface MockOrder {
  orderId: number
  /** 시간대 없는 `yyyy-MM-ddTHH:mm` */
  orderedAt: string
  orderSource: OrderSource
  items: InProgressOrderItem[]
  totalPrice: number
  /** 구매자가 취소했다 */
  canceled: boolean
  /** 만료 시점이 지났다 */
  expired: boolean
  /** 만든 순서 */
  attempts: MockPaymentAttempt[]
}

const item = (productId: number, quantity: number): InProgressOrderItem => {
  const product = MOCK_PRODUCTS.find((p) => p.productId === productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  return { productId, productName: product.name, unitPrice: product.price, quantity }
}

const paidOrder = (orderId: number, orderedAt: string, items: InProgressOrderItem[]): MockOrder => {
  const totalPrice = items.reduce((sum, { unitPrice, quantity }) => sum + unitPrice * quantity, 0)
  return {
    orderId,
    orderedAt,
    orderSource: 'DIRECT',
    items,
    totalPrice,
    canceled: false,
    expired: false,
    attempts: [{ orderId, amount: totalPrice, payment: { paymentNumber: `pay_seed_${orderId}`, status: 'SUCCEEDED' } }],
  }
}

// 만든 순서
const orders: MockOrder[] = [
  paidOrder(1, '2026-11-18T10:05', [item(1, 1)]),
  paidOrder(2, '2026-11-21T14:20', [item(2, 1), item(3, 1)]),
]

export const findMockOrder = (orderId: number): MockOrder | undefined => orders.find((o) => o.orderId === orderId)

export const findMockPaymentAttempt = (paymentNumber: string): MockPaymentAttempt | undefined => {
  for (const order of orders) {
    const attempt = order.attempts.find((a) => a.payment.paymentNumber === paymentNumber)
    if (attempt) return attempt
  }
  return undefined
}

export const pendingAttemptOf = (order: MockOrder): MockPaymentAttempt | undefined =>
  order.attempts.find((a) => a.payment.status === 'PENDING')

export const mockOrderStatus = (order: MockOrder): CreatedOrderStatus => {
  if (order.canceled) return 'CANCELED'
  if (order.attempts.some((a) => a.payment.status === 'SUCCEEDED')) return 'PAID'
  if (order.expired && !pendingAttemptOf(order)) return 'CANCELED'
  return 'INIT'
}

export const isMockOrderPayable = (order: MockOrder): boolean => mockOrderStatus(order) !== 'CANCELED'

/** 결제할 수 없는 주문의 결제 대기였던 시도는 중단이 된다. */
export const expireReadyAttempts = (order: MockOrder): void => {
  if (isMockOrderPayable(order)) return
  for (const attempt of order.attempts) {
    if (attempt.payment.status === 'READY') attempt.payment = { paymentNumber: attempt.payment.paymentNumber, status: 'EXPIRED' }
  }
}

export const expireMockOrder = (order: MockOrder): void => {
  order.expired = true
  expireReadyAttempts(order)
}

const isInProgress = (order: MockOrder): boolean =>
  mockOrderStatus(order) === 'INIT' && (!order.expired || pendingAttemptOf(order) !== undefined)

/** 주문 내역의 결제 구분이다. 확인 중, 결제 완료, 전부 취소, 결제 불성립 순서로 처음 맞는 것이고 그 밖은 `null`이다. */
const historyPaymentStatus = (order: MockOrder): OrderPaymentStatus | null => {
  if (pendingAttemptOf(order)) return 'PENDING'
  if (order.attempts.some((a) => a.payment.status === 'SUCCEEDED')) return 'SUCCEEDED'
  if (order.attempts.some((a) => a.payment.status === 'REJECTED')) return 'REJECTED'
  return null
}

const toSummary = (order: MockOrder): OrderSummary => ({
  orderId: order.orderId,
  status: mockOrderStatus(order),
  totalPrice: order.totalPrice,
  orderedAt: order.orderedAt,
  productName: order.items[0].productName,
  itemCount: order.items.length,
  paymentStatus: historyPaymentStatus(order),
})

function nowLocalMinutes(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

export async function getMockOrders(cursor: number | null): Promise<OrderList> {
  const latestFirst = [...orders].reverse()
  const rest = cursor === null ? latestFirst : latestFirst.filter((o) => o.orderId < cursor)
  const page = rest.slice(0, PAGE_SIZE)
  return {
    orders: page.map(toSummary),
    nextCursor: rest.length > PAGE_SIZE ? page[page.length - 1].orderId : null,
  }
}

/** 진행 중인 주문이 여럿이면 가장 늦게 만든 것 하나다. */
export async function getMockInProgressOrder(): Promise<InProgressOrder | null> {
  const order = [...orders].reverse().find(isInProgress)
  if (!order) return null
  const pending = pendingAttemptOf(order)
  return {
    orderId: order.orderId,
    totalPrice: order.totalPrice,
    orderSource: order.orderSource,
    ...(pending && { pendingPaymentNumber: pending.payment.paymentNumber }),
    items: order.items.map((i) => ({ ...i })),
  }
}

export async function createMockOrder({ items }: Pick<CreateOrderRequest, 'items'>): Promise<CreatedOrder> {
  const lines = items.map(({ productId, quantity }) => item(productId, quantity))
  if (lines.length === 0) throw new Error('주문 상품이 없습니다')

  const order: MockOrder = {
    orderId: Math.max(0, ...orders.map((o) => o.orderId)) + 1,
    orderedAt: nowLocalMinutes(),
    orderSource: 'DIRECT',
    items: lines,
    totalPrice: lines.reduce((sum, { unitPrice, quantity }) => sum + unitPrice * quantity, 0),
    canceled: false,
    expired: false,
    attempts: [],
  }
  orders.push(order)
  return { orderId: order.orderId, totalPrice: order.totalPrice, status: mockOrderStatus(order) }
}

export async function cancelMockOrder(orderId: number): Promise<CancelOrderResult> {
  const order = findMockOrder(orderId)
  if (!order) throw new Error('주문을 찾을 수 없습니다')
  if (mockOrderStatus(order) !== 'PAID') throw new Error('주문을 취소할 수 없습니다')

  order.canceled = true
  return {
    orderId,
    status: 'CANCELED',
    refundStatus: 'SUCCEEDED',
    refundedAmount: order.totalPrice,
    remainingAmount: 0,
  }
}
