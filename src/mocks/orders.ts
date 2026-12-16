import {
  ORDER_SOURCES,
  OrderError,
  type AbandonedOrder,
  type CreateOrderRequest,
  type CreatedOrder,
  type CreatedOrderStatus,
  type InProgressOrder,
  type InProgressOrderItem,
  type OrderCancelResult,
  type OrderHistoryDetail,
  type OrderHistoryEntry,
  type OrderHistoryPage,
  type OrderHistoryStatus,
  type OrderSource,
  type RefundSummary,
} from '../api/orders'
import { type Payment, type PaymentStatus } from '../api/payments'
import { type MockProduct, changeMockProduct, findMockProduct, onBeforeMockProductRead } from './products'

const PAGE_SIZE = 20
const MAX_PAGE_SIZE = 50

/** 사람이 처리해야 하는 환불이 아니면 연 뒤 이만큼 지나 환불 완료가 된다. */
export const MOCK_REFUND_MS = 10_000

export const MOCK_PAYMENT_DEADLINES = [
  { id: 'ONE_MINUTE', label: '1분', ms: 60_000 },
  { id: 'SIXTY_MINUTES', label: '60분', ms: 3_600_000 },
] as const

export type MockPaymentDeadlineId = (typeof MOCK_PAYMENT_DEADLINES)[number]['id']

/** 정상이 아니면 상품을 판정할 차례가 된 주문 생성에서 첫 상품을 그 결과가 나오게 바꾼다. */
export const MOCK_ORDER_OUTCOMES = [
  { id: 'NORMAL', label: '정상' },
  { id: 'NOT_ORDERABLE', label: '살 수 없는 상품' },
  { id: 'OUT_OF_STOCK', label: '재고 부족' },
  { id: 'AMOUNT_CHANGED', label: '가격 바뀜' },
] as const

export type MockOrderOutcomeId = (typeof MOCK_ORDER_OUTCOMES)[number]['id']

export interface MockOrderOptions {
  paymentDeadline: MockPaymentDeadlineId
  orderOutcome: MockOrderOutcomeId
}

const DEFAULT_OPTIONS: MockOrderOptions = { paymentDeadline: 'SIXTY_MINUTES', orderOutcome: 'NORMAL' }

let options: MockOrderOptions = DEFAULT_OPTIONS
const optionListeners = new Set<() => void>()

/** 고를 때마다 새 객체라 구독하는 쪽이 바뀐 것을 비교로 안다. */
export const getMockOrderOptions = (): MockOrderOptions => options

export function setMockOrderOptions(change: Partial<MockOrderOptions>): void {
  options = { ...options, ...change }
  for (const listener of optionListeners) listener()
}

export function subscribeMockOrderOptions(listener: () => void): () => void {
  optionListeners.add(listener)
  return () => {
    optionListeners.delete(listener)
  }
}

export interface MockRefund {
  /** 금액(원) */
  amount: number
  /** 연 시각(밀리초) */
  openedAt: number
  /** 사람이 처리해야 하는 환불이라 환불 완료가 되지 않는다 */
  manual: boolean
  /** 취소로 열렸으면 그 취소 멱등 키 */
  cancelIdempotencyKey: string | null
}

export interface MockPaymentAttempt {
  orderId: number
  /** 결제 금액(원) */
  amount: number
  payment: Payment
  /** 이 시도에서 연 환불. 연 순서 */
  refunds: MockRefund[]
}

export interface MockOrderItem extends InProgressOrderItem {
  /** mock 전체에서 늘어나는 주문 품목 번호 */
  orderItemId: number
  cancelledQuantity: number
}

export interface MockOrder {
  orderId: number
  /** 주문을 만든 회원의 이메일 */
  memberEmail: string
  /** 이 주문에 묶인 주문 멱등 키. 처음부터 있는 주문은 없다 */
  idempotencyKey: string | null
  /** 만든 시각(밀리초) */
  createdAt: number
  /** 만들 때 고른 mock 결제 기한(밀리초) */
  paymentDeadlineMs: number
  orderSource: OrderSource
  /** 주문 생성에 실린 순서 */
  items: MockOrderItem[]
  totalPrice: number
  /** 기존 주문 포기로 취소됐다 */
  abandoned: boolean
  /** 만들 때 재고를 줄였다. 처음부터 있는 주문은 줄이지 않았다 */
  stockReserved: boolean
  /** 결제 전에 취소돼 줄였던 재고를 돌려줬다 */
  stockRestored: boolean
  /** 만든 순서 */
  attempts: MockPaymentAttempt[]
}

/** 회원마다 만든 순서 */
const ordersByMember = new Map<string, MockOrder[]>()
let lastOrderId = 0
let lastOrderItemId = 0

const DAY_MS = 86_400_000

interface SeedCancel {
  /** 취소한 품목의 순서 */
  itemIndex: number
  quantity: number
  manual: boolean
}

interface SeedAttempt {
  status: 'SUCCEEDED' | 'REJECTED'
  /** 완료 시도에서 받아들인 취소. 취소마다 환불을 하나 연다 */
  cancels?: SeedCancel[]
}

/** 결제 완료, 결제 완료, 일부 취소한 결제 완료(불성립 환불 포함), 환불 진행 중인 전부 취소, 결제 불성립 순서다. */
const SEED_ORDERS: { lines: [productId: number, quantity: number][]; attempts: SeedAttempt[] }[] = [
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

const sumOf = (items: InProgressOrderItem[]) => items.reduce((sum, { unitPrice, quantity }) => sum + unitPrice * quantity, 0)

const toOrderItem = (item: InProgressOrderItem): MockOrderItem => ({
  ...item,
  orderItemId: ++lastOrderItemId,
  cancelledQuantity: 0,
})

const seedItem = (productId: number, quantity: number): MockOrderItem => {
  const product = findMockProduct(productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  return toOrderItem({ productId, productName: product.name, unitPrice: product.price, quantity })
}

/**
 * 처음부터 있는 주문이다. 만료 시점이 지났고 확인 중인 시도가 없어 진행 중인 주문이 되지 않으며, 재고를 줄이지 않는다.
 * 환불은 주문한 때에 열어 사람이 처리해야 하는 환불이 아니면 처음부터 환불 완료다.
 */
const seedOrder = (memberEmail: string, seed: (typeof SEED_ORDERS)[number], createdAt: number): MockOrder => {
  const orderId = ++lastOrderId
  const items = seed.lines.map(([productId, quantity]) => seedItem(productId, quantity))
  const totalPrice = sumOf(items)
  const refundOf = (amount: number, manual = false): MockRefund => ({
    amount,
    openedAt: createdAt,
    manual,
    cancelIdempotencyKey: null,
  })
  const attempts = seed.attempts.map(({ status, cancels = [] }, index): MockPaymentAttempt => {
    const paymentNumber = `pay_seed_${orderId}_${index + 1}`
    if (status === 'REJECTED') {
      return {
        orderId,
        amount: totalPrice,
        payment: { paymentNumber, status, refundAmount: totalPrice },
        refunds: [refundOf(totalPrice)],
      }
    }
    const refunds = cancels.map(({ itemIndex, quantity, manual }) => {
      const item = items[itemIndex]
      item.cancelledQuantity += quantity
      return refundOf(item.unitPrice * quantity, manual)
    })
    return { orderId, amount: totalPrice, payment: { paymentNumber, status }, refunds }
  })
  return {
    orderId,
    memberEmail,
    idempotencyKey: null,
    createdAt,
    paymentDeadlineMs: MOCK_PAYMENT_DEADLINES[1].ms,
    orderSource: 'DIRECT',
    items,
    totalPrice,
    abandoned: false,
    stockReserved: false,
    stockRestored: false,
    attempts,
  }
}

/** 회원이 주문 mock을 처음 부를 때 처음부터 있는 주문을 그 회원의 것으로 만든다. 첫 주문이 7일 전이고 하루씩 늦다. */
const ordersOf = (email: string): MockOrder[] => {
  let list = ordersByMember.get(email)
  if (!list) {
    const now = Date.now()
    list = SEED_ORDERS.map((seed, index) => seedOrder(email, seed, now - (7 - index) * DAY_MS))
    ordersByMember.set(email, list)
  }
  return list
}

const allOrders = (): MockOrder[] => [...ordersByMember.values()].flat()

/** 테스트가 주문과 mock 설정을 처음 상태로 되돌린다. */
export function resetMockOrders(): void {
  ordersByMember.clear()
  lastOrderId = 0
  lastOrderItemId = 0
  options = DEFAULT_OPTIONS
}

/** 요청한 회원의 주문이다. 남의 주문은 없는 것과 같다. */
export const findMockOrder = (email: string, orderId: number): MockOrder | undefined =>
  ordersOf(email).find((o) => o.orderId === orderId)

export interface MockPaymentAttemptOf {
  order: MockOrder
  attempt: MockPaymentAttempt
}

/** 요청한 회원의 결제 시도와 그 주문이다. 남의 결제는 없는 것과 같다. */
export const findMockPaymentAttempt = (email: string, paymentNumber: string): MockPaymentAttemptOf | undefined => {
  for (const order of ordersOf(email)) {
    const attempt = order.attempts.find((a) => a.payment.paymentNumber === paymentNumber)
    if (attempt) return { order, attempt }
  }
  return undefined
}

export const pendingAttemptOf = (order: MockOrder): MockPaymentAttempt | undefined =>
  order.attempts.find((a) => a.payment.status === 'PENDING')

const hasAttemptOf = (order: MockOrder, status: PaymentStatus): boolean =>
  order.attempts.some((a) => a.payment.status === status)

/** 만든 시각에 결제 기한을 더한 만료 시점이 되면 지난 것으로 본다. */
const isPastDeadline = (order: MockOrder, now: number): boolean => now >= order.createdAt + order.paymentDeadlineMs

/**
 * 요청을 받을 때마다 지금 시각으로 계산한다. 완료 시도가 있으면 모든 품목을 다 취소했을 때만 취소다.
 * 확인 중인 결제 시도가 있으면 만료 시점이 지나도 결제 전이다.
 */
export const mockOrderStatus = (order: MockOrder, now: number = Date.now()): CreatedOrderStatus => {
  if (order.abandoned) return 'CANCELED'
  if (hasAttemptOf(order, 'SUCCEEDED')) {
    return order.items.every((i) => i.cancelledQuantity === i.quantity) ? 'CANCELED' : 'PAID'
  }
  if (isPastDeadline(order, now) && !pendingAttemptOf(order)) return 'CANCELED'
  return 'INIT'
}

export const isMockOrderPayable = (order: MockOrder): boolean => mockOrderStatus(order) !== 'CANCELED'

/**
 * 취소된 주문의 결제 대기 시도를 중단으로 두고, 결제 전에 취소된 주문이면 줄였던 재고를 품목마다 한 번만 돌려준다.
 * 그사이 삭제되거나 판매 중지된 상품도 돌려준다. 완료 시도가 있는 주문과 재고를 줄이지 않은 주문은 이 길로 돌려주지 않는다.
 */
export function settleMockOrder(order: MockOrder): void {
  if (mockOrderStatus(order) !== 'CANCELED') return
  for (const attempt of order.attempts) {
    if (attempt.payment.status === 'READY') attempt.payment = { paymentNumber: attempt.payment.paymentNumber, status: 'EXPIRED' }
  }
  if (!order.stockReserved || order.stockRestored || hasAttemptOf(order, 'SUCCEEDED')) return
  for (const { productId, quantity } of order.items) {
    const product = findMockProduct(productId)
    if (product) changeMockProduct(productId, { stockQuantity: (product.stockQuantity ?? 0) + quantity })
  }
  order.stockRestored = true
}

/** 주문·결제·상품 mock 함수가 불릴 때 먼저 부른다. 서버가 주문 만료를 진행하는 것을 흉내 낸다. */
export function settleMockOrders(): void {
  for (const order of allOrders()) settleMockOrder(order)
}

onBeforeMockProductRead(settleMockOrders)

/** mock 결제창의 주문 만료다. 그 주문의 만료 시점을 지금으로 당긴다. */
export const expireMockOrder = (order: MockOrder): void => {
  order.paymentDeadlineMs = Math.min(order.paymentDeadlineMs, Date.now() - order.createdAt)
  settleMockOrder(order)
}

const isInProgress = (order: MockOrder): boolean => mockOrderStatus(order) === 'INIT'

const REJECTABLE_STATUSES: readonly PaymentStatus[] = ['PENDING', 'FAILED', 'EXPIRED']

/**
 * 결제사 승인이 드러났으나 받아들일 수 없는 시도를 받아들이지 않음으로 두고, 승인 금액 전부를 돌려줄 환불을 연다.
 * 확인 중·실패·중단인 시도만 받는다. 그 밖이면 아무것도 바꾸지 않고 던진다.
 */
export function rejectMockPaymentAttempt(attempt: MockPaymentAttempt): void {
  const { paymentNumber, status } = attempt.payment
  if (!REJECTABLE_STATUSES.includes(status)) throw new Error('받아들이지 않음으로 둘 수 없는 결제 시도입니다')
  attempt.payment = { paymentNumber, status: 'REJECTED', refundAmount: attempt.amount }
  attempt.refunds.push({ amount: attempt.amount, openedAt: Date.now(), manual: false, cancelIdempotencyKey: null })
}

const isRefundPending = (refund: MockRefund, now: number): boolean =>
  refund.manual || now < refund.openedAt + MOCK_REFUND_MS

/** 그 상태인 시도들의 환불을 더한다. 하나라도 진행 중이면 진행 중이고, 환불이 없으면 `null`이다. */
const refundSummaryOf = (order: MockOrder, status: PaymentStatus, now: number): RefundSummary | null => {
  const refunds = order.attempts.filter((a) => a.payment.status === status).flatMap((a) => a.refunds)
  if (refunds.length === 0) return null
  return {
    amount: refunds.reduce((sum, r) => sum + r.amount, 0),
    status: refunds.some((r) => isRefundPending(r, now)) ? 'PENDING' : 'SUCCEEDED',
  }
}

/** 주문의 모든 결제 시도로 정한다. 확인 중, 결제 완료, 전부 취소, 결제 불성립 순서로 처음 맞는 것이고 그 밖은 보이지 않는다. */
const historyStatusOf = (order: MockOrder, now: number): OrderHistoryStatus | null => {
  if (pendingAttemptOf(order)) return 'PENDING'
  const status = mockOrderStatus(order, now)
  if (status === 'PAID') return 'PAID'
  if (status === 'CANCELED' && hasAttemptOf(order, 'SUCCEEDED')) return 'CANCELED'
  if (hasAttemptOf(order, 'REJECTED')) return 'REJECTED'
  return null
}

/** 조회할 때의 상품 이름이다. 삭제된 상품도 이름이 있고, 상품 mock에 없으면 주문할 때의 이름이다. */
const productNameNow = (item: MockOrderItem): string => findMockProduct(item.productId)?.name ?? item.productName

/** 주문 내역에 보이지 않는 주문이면 `null`이다. */
const toHistoryEntry = (order: MockOrder, now: number): OrderHistoryEntry | null => {
  const historyStatus = historyStatusOf(order, now)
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
  settleMockOrders()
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
  settleMockOrders()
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

export async function getMockInProgressOrder(email: string): Promise<InProgressOrder | null> {
  settleMockOrders()
  const order = [...ordersOf(email)].reverse().find(isInProgress)
  if (!order) return null
  const pending = pendingAttemptOf(order)
  return {
    orderId: order.orderId,
    totalPrice: order.totalPrice,
    orderSource: order.orderSource,
    ...(pending && { pendingPaymentNumber: pending.payment.paymentNumber }),
    items: order.items.map(({ productId, productName, unitPrice, quantity }) => ({ productId, productName, unitPrice, quantity })),
  }
}

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const violatesInput = ({ items, expectedAmount, orderSource }: CreateOrderRequest, idempotencyKey: string): boolean => {
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 1 || idempotencyKey.length > 64) return true
  if (!Array.isArray(items) || items.length === 0) return true
  const badLine = items.some(
    ({ productId, quantity }) => !isPositiveInteger(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99,
  )
  if (badLine) return true
  if (new Set(items.map((i) => i.productId)).size !== items.length) return true
  if (!isPositiveInteger(expectedAmount)) return true
  return !(ORDER_SOURCES as readonly unknown[]).includes(orderSource)
}

/** 상품별 수량은 순서를 따지지 않는다. 본 금액이 합계와 같아야 주문이 만들어지므로 주문 금액과 비교한다. */
const sameContent = (order: MockOrder, { items, expectedAmount, orderSource }: CreateOrderRequest): boolean =>
  order.totalPrice === expectedAmount &&
  order.orderSource === orderSource &&
  order.items.length === items.length &&
  items.every(({ productId, quantity }) => order.items.some((i) => i.productId === productId && i.quantity === quantity))

const toCreatedOrder = (order: MockOrder): CreatedOrder => ({
  orderId: order.orderId,
  totalPrice: order.totalPrice,
  status: mockOrderStatus(order),
})

/** 재고 수량은 바꾸지 않는다. */
const applyOrderOutcome = (productId: number) => {
  const product = findMockProduct(productId)
  if (!product) return
  switch (options.orderOutcome) {
    case 'NOT_ORDERABLE':
      changeMockProduct(productId, { status: 'STOPPED' })
      return
    case 'OUT_OF_STOCK':
      changeMockProduct(productId, { status: 'SOLD_OUT' })
      return
    case 'AMOUNT_CHANGED':
      changeMockProduct(productId, { price: product.price + 1000 })
      return
    default:
  }
}

/**
 * 주문 생성을 받을 때의 판정 순서로 따진다. 로그인 확인은 mock에서 하지 않는다.
 * 거부하면 재고와 주문 멱등 키를 바꾸지 않는다.
 */
export async function createMockOrder(
  email: string,
  body: CreateOrderRequest,
  idempotencyKey: string,
): Promise<CreatedOrder> {
  settleMockOrders()
  if (violatesInput(body, idempotencyKey)) throw new OrderError('INVALID_REQUEST')
  const memberOrders = ordersOf(email)

  const bound = memberOrders.find((o) => o.idempotencyKey === idempotencyKey)
  if (bound) {
    if (!sameContent(bound, body)) throw new OrderError('ORDER_IDEMPOTENCY_KEY_CONFLICT')
    return toCreatedOrder(bound)
  }
  if (memberOrders.some(isInProgress)) throw new OrderError('ORDER_IN_PROGRESS')

  applyOrderOutcome(body.items[0].productId)
  const lines = body.items.map(({ productId, quantity }) => ({ product: findMockProduct(productId), quantity }))
  const orderable = lines.filter(
    (line): line is { product: MockProduct; quantity: number } =>
      line.product !== undefined && !line.product.deleted && line.product.status !== 'STOPPED',
  )
  if (orderable.length !== lines.length) throw new OrderError('ORDER_PRODUCT_NOT_ORDERABLE')
  const short = orderable.some(({ product, quantity }) => product.status === 'SOLD_OUT' || (product.stockQuantity ?? 0) < quantity)
  if (short) throw new OrderError('ORDER_OUT_OF_STOCK')
  const items = orderable.map(({ product, quantity }) => ({
    productId: product.productId,
    productName: product.name,
    unitPrice: product.price,
    quantity,
  }))
  const totalPrice = sumOf(items)
  if (totalPrice !== body.expectedAmount) throw new OrderError('ORDER_AMOUNT_CHANGED')

  for (const { product, quantity } of orderable) {
    changeMockProduct(product.productId, { stockQuantity: (product.stockQuantity ?? 0) - quantity })
  }
  const deadline = MOCK_PAYMENT_DEADLINES.find((d) => d.id === options.paymentDeadline) ?? MOCK_PAYMENT_DEADLINES[1]
  const order: MockOrder = {
    orderId: ++lastOrderId,
    memberEmail: email,
    idempotencyKey,
    createdAt: Date.now(),
    paymentDeadlineMs: deadline.ms,
    orderSource: body.orderSource,
    items: items.map(toOrderItem),
    totalPrice,
    abandoned: false,
    stockReserved: true,
    stockRestored: false,
    attempts: [],
  }
  memberOrders.push(order)
  return toCreatedOrder(order)
}

/**
 * 기존 주문 포기를 받을 때의 판정 순서로 따진다. 로그인 확인은 mock에서 하지 않는다.
 * 이미 취소인 주문은 아무것도 바꾸지 않고 취소를 돌려준다.
 */
export async function abandonMockOrder(email: string, orderId: number): Promise<AbandonedOrder> {
  settleMockOrders()
  if (!isPositiveInteger(orderId)) throw new OrderError('INVALID_REQUEST')
  const order = findMockOrder(email, orderId)
  if (!order) throw new OrderError('ORDER_NOT_FOUND')

  const status = mockOrderStatus(order)
  if (status === 'PAID') throw new OrderError('ORDER_ALREADY_PAID')
  if (status === 'INIT') {
    if (pendingAttemptOf(order)) throw new OrderError('PAYMENT_RESULT_PENDING')
    order.abandoned = true
    settleMockOrder(order)
  }
  return { orderId, status: 'CANCELED' }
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

/** 환불 금액은 그 취소로 연 환불의 금액이고, 나머지는 지금 값이다. 더 취소할 수 있는 금액은 승인 금액에서 그 시도의 환불 합을 뺀다. */
const toCancelResult = ({ order, attempt, refund }: MockCancelOf, now: number): OrderCancelResult => ({
  orderId: order.orderId,
  status: mockOrderStatus(order, now) === 'PAID' ? 'PAID' : 'CANCELED',
  refundStatus: isRefundPending(refund, now) ? 'PENDING' : 'SUCCEEDED',
  refundedAmount: refund.amount,
  remainingAmount: attempt.amount - attempt.refunds.reduce((sum, r) => sum + r.amount, 0),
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
  settleMockOrders()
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
  const attempt = order.attempts.find((a) => a.payment.status === 'SUCCEEDED')
  if (!attempt || mockOrderStatus(order, now) !== 'PAID') throw new OrderError('ORDER_NOT_CANCELLABLE')

  let amount = 0
  for (const item of order.items) {
    const quantity = item.quantity - item.cancelledQuantity
    item.cancelledQuantity = item.quantity
    amount += item.unitPrice * quantity
    if (!order.stockReserved || quantity === 0) continue
    const product = findMockProduct(item.productId)
    if (product) changeMockProduct(item.productId, { stockQuantity: (product.stockQuantity ?? 0) + quantity })
  }
  const refund: MockRefund = { amount, openedAt: now, manual: false, cancelIdempotencyKey }
  attempt.refunds.push(refund)
  return toCancelResult({ order, attempt, refund }, now)
}
