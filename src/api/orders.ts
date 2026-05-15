import apiClient from './client'
import { v4 as uuidv4 } from 'uuid'

export interface OrderItem {
  productId: number
  quantity: number
}

export interface CreateOrderRequest {
  items: OrderItem[]
}

export const createOrder = async (body: CreateOrderRequest) => {
  const res = await apiClient.post('/orders', body, {
    headers: { 'Idempotency-Key': uuidv4() },
  })
  return res.data.data
}

export const cancelOrder = async (orderId: number) => {
  const res = await apiClient.post(`/orders/${orderId}/cancel`)
  return res.data.data
}
