import apiClient from './client'
import { v4 as uuidv4 } from 'uuid'

export type OrderStatus = 'INIT' | 'CANCELED' | 'RECEIVED' | 'PAID' | 'COMPLETED'

export type OrderPaymentStatus = 'READY' | 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REJECTED' | 'EXPIRED'

export interface OrderItem {
  productId: number
  quantity: number
}

export interface CreateOrderRequest {
  items: OrderItem[]
}

export interface CreateOrderResult {
  orderId: number
  totalPrice: number
  status: OrderStatus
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

export type OrderSource = 'CART' | 'DIRECT'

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

export const createOrder = async (body: CreateOrderRequest): Promise<CreateOrderResult> => {
  const res = await apiClient.post('/orders', body, {
    headers: { 'Idempotency-Key': uuidv4() },
  })
  return res.data.data
}

export const cancelOrder = async (orderId: number): Promise<CancelOrderResult> => {
  const res = await apiClient.post(`/orders/${orderId}/cancel`)
  return res.data.data
}
