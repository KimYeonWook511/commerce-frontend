import {
  ORDER_SOURCES,
  OrderError,
  type AbandonedOrder,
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
import { type MockProduct, changeMockProduct, findMockProduct, onBeforeMockProductRead } from './products'

const PAGE_SIZE = 20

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

export interface MockPaymentAttempt {
  orderId: number
  /** 결제 금액(원) */
  amount: number
  payment: Payment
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
  items: InProgressOrderItem[]
  totalPrice: number
  /** 기존 주문 포기로 취소됐다 */
  abandoned: boolean
  /** 주문 내역에서 결제 완료 주문을 취소했다 */
  canceledAfterPayment: boolean
  /** 결제 전에 취소돼 줄였던 재고를 돌려줬다 */
  stockRestored: boolean
  /** 만든 순서 */
  attempts: MockPaymentAttempt[]
}

/** 회원마다 만든 순서 */
const ordersByMember = new Map<string, MockOrder[]>()
let lastOrderId = 0

const SEED_ORDERS = [
  { createdAt: new Date(2026, 10, 18, 10, 5).getTime(), items: [{ productId: 1, quantity: 1 }] },
  {
    createdAt: new Date(2026, 10, 21, 14, 20).getTime(),
    items: [
      { productId: 2, quantity: 1 },
      { productId: 3, quantity: 1 },
    ],
  },
]

const sumOf = (items: InProgressOrderItem[]) => items.reduce((sum, { unitPrice, quantity }) => sum + unitPrice * quantity, 0)

const seedItem = (productId: number, quantity: number): InProgressOrderItem => {
  const product = findMockProduct(productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  return { productId, productName: product.name, unitPrice: product.price, quantity }
}

/** 처음부터 있는 결제 완료 주문이다. 재고를 줄이지 않는다. */
const seedPaidOrder = (memberEmail: string, seed: (typeof SEED_ORDERS)[number]): MockOrder => {
  const orderId = ++lastOrderId
  const items = seed.items.map(({ productId, quantity }) => seedItem(productId, quantity))
  const totalPrice = sumOf(items)
  return {
    orderId,
    memberEmail,
    idempotencyKey: null,
    createdAt: seed.createdAt,
    paymentDeadlineMs: MOCK_PAYMENT_DEADLINES[1].ms,
    orderSource: 'DIRECT',
    items,
    totalPrice,
    abandoned: false,
    canceledAfterPayment: false,
    stockRestored: false,
    attempts: [{ orderId, amount: totalPrice, payment: { paymentNumber: `pay_seed_${orderId}`, status: 'SUCCEEDED' } }],
  }
}

/** 회원이 주문 mock을 처음 부를 때 처음부터 있는 결제 완료 주문을 그 회원의 것으로 만든다. */
const ordersOf = (email: string): MockOrder[] => {
  let list = ordersByMember.get(email)
  if (!list) {
    list = SEED_ORDERS.map((seed) => seedPaidOrder(email, seed))
    ordersByMember.set(email, list)
  }
  return list
}

const allOrders = (): MockOrder[] => [...ordersByMember.values()].flat()

/** 테스트가 주문과 mock 설정을 처음 상태로 되돌린다. */
export function resetMockOrders(): void {
  ordersByMember.clear()
  lastOrderId = 0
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

/** 만든 시각에 결제 기한을 더한 만료 시점이 되면 지난 것으로 본다. */
const isPastDeadline = (order: MockOrder): boolean => Date.now() >= order.createdAt + order.paymentDeadlineMs

/** 요청을 받을 때마다 지금 시각으로 계산한다. 확인 중인 결제 시도가 있으면 만료 시점이 지나도 결제 전이다. */
export const mockOrderStatus = (order: MockOrder): CreatedOrderStatus => {
  if (order.abandoned || order.canceledAfterPayment) return 'CANCELED'
  if (order.attempts.some((a) => a.payment.status === 'SUCCEEDED')) return 'PAID'
  if (isPastDeadline(order) && !pendingAttemptOf(order)) return 'CANCELED'
  return 'INIT'
}

export const isMockOrderPayable = (order: MockOrder): boolean => mockOrderStatus(order) !== 'CANCELED'

/**
 * 취소된 주문의 결제 대기 시도를 중단으로 두고, 결제 전에 취소된 주문이면 줄였던 재고를 품목마다 한 번만 돌려준다.
 * 그사이 삭제되거나 판매 중지된 상품도 돌려준다. 결제 완료 뒤 주문 내역에서 취소한 주문의 재고는 돌려주지 않는다.
 */
export function settleMockOrder(order: MockOrder): void {
  if (mockOrderStatus(order) !== 'CANCELED') return
  for (const attempt of order.attempts) {
    if (attempt.payment.status === 'READY') attempt.payment = { paymentNumber: attempt.payment.paymentNumber, status: 'EXPIRED' }
  }
  if (order.canceledAfterPayment || order.stockRestored) return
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
  orderedAt: localMinutes(order.createdAt),
  productName: order.items[0].productName,
  itemCount: order.items.length,
  paymentStatus: historyPaymentStatus(order),
})

/** 시간대 없는 `yyyy-MM-ddTHH:mm` */
function localMinutes(ms: number): string {
  const time = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}T${pad(time.getHours())}:${pad(time.getMinutes())}`
}

export async function getMockOrders(email: string, cursor: number | null): Promise<OrderList> {
  settleMockOrders()
  const latestFirst = [...ordersOf(email)].reverse()
  const rest = cursor === null ? latestFirst : latestFirst.filter((o) => o.orderId < cursor)
  const page = rest.slice(0, PAGE_SIZE)
  return {
    orders: page.map(toSummary),
    nextCursor: rest.length > PAGE_SIZE ? page[page.length - 1].orderId : null,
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
    items: order.items.map((i) => ({ ...i })),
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
    items,
    totalPrice,
    abandoned: false,
    canceledAfterPayment: false,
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

/** 주문 내역의 결제 완료 주문 취소다. 재고는 돌려주지 않는다. */
export async function cancelMockOrder(email: string, orderId: number): Promise<CancelOrderResult> {
  settleMockOrders()
  const order = findMockOrder(email, orderId)
  if (!order) throw new OrderError('ORDER_NOT_FOUND')
  if (mockOrderStatus(order) !== 'PAID') throw new Error('주문을 취소할 수 없습니다')

  order.canceledAfterPayment = true
  return {
    orderId,
    status: 'CANCELED',
    refundStatus: 'SUCCEEDED',
    refundedAmount: order.totalPrice,
    remainingAmount: 0,
  }
}
