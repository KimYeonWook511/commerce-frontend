import apiClient from './client'

export interface PaymentReadyRequest {
  orderId: number
}

export const readyPayment = async (body: PaymentReadyRequest) => {
  const res = await apiClient.post('/payments/ready', body)
  return res.data.data
}

export const approveNaverpay = async (body: Record<string, string>) => {
  const res = await apiClient.post('/payments/naverpay/approve', body)
  return res.data.data
}
