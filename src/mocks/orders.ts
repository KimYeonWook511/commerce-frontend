import {
  OrderError,
  type OrderCancelResult,
  type OrderHistoryDetail,
  type OrderHistoryEntry,
  type OrderHistoryPage,
  type OrderHistoryStatus,
  type RefundSummary,
} from '../api/orders'
import { findMockProduct } from './products'

const PAGE_SIZE = 20
const MAX_PAGE_SIZE = 50

/** 사람이 처리해야 하는 환불이 아니면 연 뒤 이만큼 지나 환불 완료가 된다. */
export const MOCK_REFUND_MS = 10_000

interface MockRefund {
  /** 금액(원) */
  amount: number
  /** 연 시각(밀리초) */
  openedAt: number
  /** 사람이 처리해야 하는 환불이라 환불 완료가 되지 않는다 */
  manual: boolean
  /** 취소로 열렸으면 그 취소 멱등 키 */
  cancelIdempotencyKey: string | null
}

/** 확인 중, 완료, 실패, 받아들이지 않음이다. */
type MockPaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REJECTED'

interface MockPaymentAttempt {
  status: MockPaymentStatus
  /** 이 시도에서 연 환불. 연 순서 */
  refunds: MockRefund[]
}

interface MockOrderItem {
  /** mock 전체에서 늘어나는 주문 품목 번호 */
  orderItemId: number
  productId: number
  /** 주문할 때의 상품 이름 */
  productName: string
  /** 단가(원) */
  unitPrice: number
  quantity: number
  cancelledQuantity: number
}

interface MockOrder {
  orderId: number
  /** 만든 시각(밀리초) */
  createdAt: number
  items: MockOrderItem[]
  /** 주문 금액(원) */
  totalPrice: number
  /** 만든 순서 */
  attempts: MockPaymentAttempt[]
}

/** 회원마다 만든 순서 */
const ordersByMember = new Map<string, MockOrder[]>()
let lastOrderId = 0
let lastOrderItemId = 0

const DAY_MS = 86_400_000

interface NewMockCancel {
  /** 취소한 품목의 순서 */
  itemIndex: number
  quantity: number
  manual: boolean
}

export interface NewMockOrder {
  lines: [productId: number, quantity: number][]
  /** 받아들이지 않음이면 주문 금액의 환불을 연다. */
  attempts: {
    status: MockPaymentStatus
    /** 완료 시도에서 받아들인 취소. 취소마다 환불을 하나 연다 */
    cancels?: NewMockCancel[]
  }[]
}

/** 결제 완료, 결제 완료, 일부 취소한 결제 완료(불성립 환불 포함), 환불 진행 중인 전부 취소, 결제 불성립 순서다. */
const SEED_ORDERS: NewMockOrder[] = [
  { lines: [[1, 1]], attempts: [{ status: 'SUCCEEDED' }] },
  {
    lines: [
      [2, 1],
      [3, 1],
    ],
    attempts: [{ status: 'SUCCEEDED' }],
  },
  {
    lines: [
      [4, 2],
      [6, 1],
    ],
    attempts: [{ status: 'REJECTED' }, { status: 'SUCCEEDED', cancels: [{ itemIndex: 0, quantity: 1, manual: false }] }],
  },
  {
    lines: [[5, 2]],
    attempts: [
      {
        status: 'SUCCEEDED',
        cancels: [
          { itemIndex: 0, quantity: 1, manual: false },
          { itemIndex: 0, quantity: 1, manual: true },
        ],
      },
    ],
  },
  { lines: [[7, 1]], attempts: [{ status: 'REJECTED' }] },
]

const toItem = (productId: number, quantity: number): MockOrderItem => {
  const product = findMockProduct(productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  return {
    orderItemId: ++lastOrderItemId,
    productId,
    productName: product.name,
    unitPrice: product.price,
    quantity,
    cancelledQuantity: 0,
  }
}

/** 지금의 상품 이름과 가격으로 주문을 만든다. 환불은 주문한 때에 연다. */
const toOrder = ({ lines, attempts }: NewMockOrder, createdAt: number): MockOrder => {
  const items = lines.map(([productId, quantity]) => toItem(productId, quantity))
  const totalPrice = items.reduce((sum, { unitPrice, quantity }) => sum + unitPrice * quantity, 0)
  const refundOf = (amount: number, manual = false): MockRefund => ({
    amount,
    openedAt: createdAt,
    manual,
    cancelIdempotencyKey: null,
  })
  return {
    orderId: ++lastOrderId,
    createdAt,
    items,
    totalPrice,
    attempts: attempts.map(({ status, cancels = [] }) => {
      if (status === 'REJECTED') return { status, refunds: [refundOf(totalPrice)] }
      const refunds = cancels.map(({ itemIndex, quantity, manual }) => {
        const item = items[itemIndex]
        item.cancelledQuantity += quantity
        return refundOf(item.unitPrice * quantity, manual)
      })
      return { status, refunds }
    }),
  }
}

/** 회원이 주문 mock을 처음 부를 때 처음부터 있는 주문을 그 회원의 것으로 만든다. 첫 주문이 7일 전이고 하루씩 늦다. */
const ordersOf = (email: string): MockOrder[] => {
  let list = ordersByMember.get(email)
  if (!list) {
    const now = Date.now()
    list = SEED_ORDERS.map((seed, index) => toOrder(seed, now - (7 - index) * DAY_MS))
    ordersByMember.set(email, list)
  }
  return list
}

/** 테스트가 주문을 처음 상태로 되돌린다. */
export function resetMockOrders(): void {
  ordersByMember.clear()
  lastOrderId = 0
  lastOrderItemId = 0
}

/** 요청한 회원의 주문이다. 남의 주문은 없는 것과 같다. */
export const findMockOrder = (email: string, orderId: number): MockOrder | undefined =>
  ordersOf(email).find((o) => o.orderId === orderId)

/** 테스트가 회원의 주문을 더한다. 지금 주문한 것이고 가장 늦게 만든 주문이다. */
export function addMockOrder(email: string, order: NewMockOrder): Pick<MockOrder, 'orderId' | 'totalPrice'> {
  const orders = ordersOf(email)
  const added = toOrder(order, Date.now())
  orders.push(added)
  return { orderId: added.orderId, totalPrice: added.totalPrice }
}

const attemptOf = (order: MockOrder, status: MockPaymentStatus): MockPaymentAttempt | undefined =>
  order.attempts.find((a) => a.status === status)

const isRefundPending = (refund: MockRefund, now: number): boolean =>
  refund.manual || now < refund.openedAt + MOCK_REFUND_MS

/** 그 상태인 시도들의 환불을 더한다. 하나라도 진행 중이면 진행 중이고, 환불이 없으면 `null`이다. */
const refundSummaryOf = (order: MockOrder, status: MockPaymentStatus, now: number): RefundSummary | null => {
  const refunds = order.attempts.filter((a) => a.status === status).flatMap((a) => a.refunds)
  if (refunds.length === 0) return null
  return {
    amount: refunds.reduce((sum, r) => sum + r.amount, 0),
    status: refunds.some((r) => isRefundPending(r, now)) ? 'PENDING' : 'SUCCEEDED',
  }
}

/** 주문의 모든 결제 시도로 정한다. 확인 중, 결제 완료, 전부 취소, 결제 불성립 순서로 처음 맞는 것이고 그 밖은 보이지 않는다. */
const historyStatusOf = (order: MockOrder): OrderHistoryStatus | null => {
  if (attemptOf(order, 'PENDING')) return 'PENDING'
  if (attemptOf(order, 'SUCCEEDED')) {
    return order.items.every((i) => i.cancelledQuantity === i.quantity) ? 'CANCELED' : 'PAID'
  }
  return attemptOf(order, 'REJECTED') ? 'REJECTED' : null
}

/** 조회할 때의 상품 이름이다. 삭제된 상품도 이름이 있고, 상품 mock에 없으면 주문할 때의 이름이다. */
const productNameNow = (item: MockOrderItem): string => findMockProduct(item.productId)?.name ?? item.productName

/** 주문 내역에 보이지 않는 주문이면 `null`이다. */
const toHistoryEntry = (order: MockOrder, now: number): OrderHistoryEntry | null => {
  const historyStatus = historyStatusOf(order)
  if (historyStatus === null) return null
  return {
    orderId: order.orderId,
    orderedAt: isoWithOffset(order.createdAt),
    totalPrice: order.totalPrice,
    productName: productNameNow(order.items[0]),
    itemCount: order.items.length,
    historyStatus,
    cancelRefund: refundSummaryOf(order, 'SUCCEEDED', now),
    rejectedRefund: refundSummaryOf(order, 'REJECTED', now),
  }
}

/** 이 기기의 시간대가 붙은 ISO 8601 시각(`2026-11-18T10:05:00+09:00`) */
function isoWithOffset(ms: number): string {
  const time = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  const offset = -time.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const date = `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`
  const clock = `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}`
  return `${date}T${clock}${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
}

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const isPageSize = (size: unknown): boolean => Number.isInteger(size) && (size as number) >= 1 && (size as number) <= MAX_PAGE_SIZE

/**
 * 요청한 회원의 보이는 주문을 늦게 만든 것부터 나눠 준다. 이어 볼 위치보다 주문 번호가 작은 것만 보므로,
 * 서버가 주지 않은 값이 와도 자기의 보이는 주문만 돌려준다. 한 응답의 값은 한 번 정한 지금 시각으로 만든다.
 */
export async function getMockOrderHistory(
  email: string,
  cursor: number | null = null,
  size: number = PAGE_SIZE,
): Promise<OrderHistoryPage> {
  if ((cursor !== null && !isPositiveInteger(cursor)) || !isPageSize(size)) throw new OrderError('INVALID_REQUEST')
  const now = Date.now()
  const visible = ordersOf(email)
    .filter((o) => cursor === null || o.orderId < cursor)
    .sort((a, b) => b.orderId - a.orderId)
    .map((o) => toHistoryEntry(o, now))
    .filter((entry): entry is OrderHistoryEntry => entry !== null)
  const page = visible.slice(0, size)
  return {
    orders: page,
    nextCursor: visible.length > size ? page[page.length - 1].orderId : null,
  }
}

/** 남의 주문과 주문 내역에 보이지 않는 주문은 없는 주문과 같다. */
export async function getMockOrderDetail(email: string, orderId: number): Promise<OrderHistoryDetail> {
  if (!isPositiveInteger(orderId)) throw new OrderError('INVALID_REQUEST')
  const now = Date.now()
  const order = findMockOrder(email, orderId)
  const entry = order && toHistoryEntry(order, now)
  if (!order || !entry) throw new OrderError('ORDER_NOT_FOUND')
  return {
    ...entry,
    items: order.items.map((item) => ({
      orderItemId: item.orderItemId,
      productId: item.productId,
      productName: productNameNow(item),
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      cancelledQuantity: item.cancelledQuantity,
    })),
  }
}

interface MockCancelOf {
  order: MockOrder
  attempt: MockPaymentAttempt
  refund: MockRefund
}

/** 요청한 회원의 환불 가운데 그 취소 멱등 키가 묶인 것이다. 남의 환불에 묶인 키는 없는 것과 같다. */
const findMockCancel = (email: string, cancelIdempotencyKey: string): MockCancelOf | undefined => {
  for (const order of ordersOf(email)) {
    for (const attempt of order.attempts) {
      const refund = attempt.refunds.find((r) => r.cancelIdempotencyKey === cancelIdempotencyKey)
      if (refund) return { order, attempt, refund }
    }
  }
  return undefined
}

/** 환불 금액은 그 취소로 연 환불의 금액이고, 나머지는 지금 값이다. 더 취소할 수 있는 금액은 주문 금액에서 그 시도의 환불 합을 뺀다. */
const toCancelResult = ({ order, attempt, refund }: MockCancelOf, now: number): OrderCancelResult => ({
  orderId: order.orderId,
  status: historyStatusOf(order) === 'PAID' ? 'PAID' : 'CANCELED',
  refundStatus: isRefundPending(refund, now) ? 'PENDING' : 'SUCCEEDED',
  refundedAmount: refund.amount,
  remainingAmount: order.totalPrice - attempt.refunds.reduce((sum, r) => sum + r.amount, 0),
})

/**
 * 주문 취소를 받을 때의 판정 순서로 따진다. 품목을 고르지 않아 남은 수량 전부를 취소한다. 로그인 확인은 mock에서 하지 않는다.
 * 같은 취소 멱등 키가 판정과 반영 사이에 끼어 환불이 두 번 열리지 않도록 기다림 없이 한 번에 끝낸다.
 */
export async function cancelMockOrder(
  email: string,
  orderId: number,
  cancelIdempotencyKey: string,
): Promise<OrderCancelResult> {
  const validKey =
    typeof cancelIdempotencyKey === 'string' && cancelIdempotencyKey.length >= 1 && cancelIdempotencyKey.length <= 64
  if (!validKey || !isPositiveInteger(orderId)) throw new OrderError('INVALID_REQUEST')
  const order = findMockOrder(email, orderId)
  if (!order) throw new OrderError('ORDER_NOT_FOUND')

  const now = Date.now()
  const bound = findMockCancel(email, cancelIdempotencyKey)
  if (bound) {
    if (bound.order !== order) throw new OrderError('CANCEL_IDEMPOTENCY_KEY_CONFLICT')
    return toCancelResult(bound, now)
  }
  const attempt = attemptOf(order, 'SUCCEEDED')
  if (!attempt || historyStatusOf(order) !== 'PAID') throw new OrderError('ORDER_NOT_CANCELLABLE')

  let amount = 0
  for (const item of order.items) {
    const quantity = item.quantity - item.cancelledQuantity
    item.cancelledQuantity = item.quantity
    amount += item.unitPrice * quantity
  }
  const refund: MockRefund = { amount, openedAt: now, manual: false, cancelIdempotencyKey }
  attempt.refunds.push(refund)
  return toCancelResult({ order, attempt, refund }, now)
}
