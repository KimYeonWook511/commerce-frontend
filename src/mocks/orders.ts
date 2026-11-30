import {
  type CancelOrderResult,
  type CreateOrderRequest,
  type CreateOrderResult,
  type OrderList,
  type OrderSummary,
} from '../api/orders'
import { MOCK_PRODUCTS } from './products'

const PAGE_SIZE = 20

// 최신순
let orders: OrderSummary[] = [
  {
    orderId: 2,
    status: 'PAID',
    totalPrice: 168000,
    orderedAt: '2026-11-21T14:20',
    productName: '울 블렌드 크루넥 니트',
    itemCount: 2,
    paymentStatus: 'SUCCEEDED',
  },
  {
    orderId: 1,
    status: 'PAID',
    totalPrice: 29000,
    orderedAt: '2026-11-18T10:05',
    productName: '오버핏 코튼 티셔츠',
    itemCount: 1,
    paymentStatus: 'SUCCEEDED',
  },
]

function nowLocalMinutes(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

export async function getMockOrders(cursor: number | null): Promise<OrderList> {
  const rest = cursor === null ? orders : orders.filter((o) => o.orderId < cursor)
  const page = rest.slice(0, PAGE_SIZE)
  return {
    orders: page,
    nextCursor: rest.length > PAGE_SIZE ? page[page.length - 1].orderId : null,
  }
}

export async function createMockOrder({ items }: CreateOrderRequest): Promise<CreateOrderResult> {
  const lines = items.map(({ productId, quantity }) => {
    const product = MOCK_PRODUCTS.find((p) => p.productId === productId)
    if (!product) throw new Error('상품을 찾을 수 없습니다')
    return { product, quantity }
  })
  if (lines.length === 0) throw new Error('주문 상품이 없습니다')

  const order: OrderSummary = {
    orderId: Math.max(0, ...orders.map((o) => o.orderId)) + 1,
    status: 'INIT',
    totalPrice: lines.reduce((sum, { product, quantity }) => sum + product.price * quantity, 0),
    orderedAt: nowLocalMinutes(),
    productName: lines[0].product.name,
    itemCount: lines.length,
    paymentStatus: null,
  }
  orders = [order, ...orders]
  return { orderId: order.orderId, totalPrice: order.totalPrice, status: order.status }
}

export async function cancelMockOrder(orderId: number): Promise<CancelOrderResult> {
  const order = orders.find((o) => o.orderId === orderId)
  if (!order) throw new Error('주문을 찾을 수 없습니다')
  if (order.status !== 'PAID') throw new Error('주문을 취소할 수 없습니다')

  orders = orders.map((o) => (o.orderId === orderId ? { ...o, status: 'CANCELED' } : o))
  return {
    orderId,
    status: 'CANCELED',
    refundStatus: 'SUCCEEDED',
    refundedAmount: order.totalPrice,
    remainingAmount: 0,
  }
}
