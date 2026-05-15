import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { type MockOrderItem, useOrderStore } from '../store/orderStore'

export function useOrders() {
  return useOrderStore((state) => state.orders)
}

export function useCreateOrder() {
  const addOrder = useOrderStore((state) => state.addOrder)
  const navigate = useNavigate()

  return (items: MockOrderItem[]) => {
    addOrder(items)
    toast.success('결제가 완료되었습니다')
    navigate('/orders')
  }
}

export function useCancelOrder() {
  const cancelOrder = useOrderStore((state) => state.cancelOrder)

  return (orderId: number) => {
    cancelOrder(orderId)
    toast.success('주문이 취소되었습니다')
  }
}
