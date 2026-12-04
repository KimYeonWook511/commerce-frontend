export const paymentPagePath = (orderId: number) => `/orders/${orderId}/payment`

export const paymentResultPath = (orderId: number, paymentNumber: string) =>
  `/orders/${orderId}/payments/${encodeURIComponent(paymentNumber)}`
