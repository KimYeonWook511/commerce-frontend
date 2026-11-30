import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { type CreateOrderRequest } from '../api/orders'
import { cancelMockOrder, createMockOrder, getMockOrders } from '../mocks/orders'

const ORDERS_KEY = ['orders']

export function useOrders() {
  return useInfiniteQuery({
    queryKey: ORDERS_KEY,
    queryFn: ({ pageParam }) => getMockOrders(pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  })
}

export function useCreateOrder() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (body: CreateOrderRequest) => createMockOrder(body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ORDERS_KEY }),
  })
}

export function useCancelOrder() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (orderId: number) => cancelMockOrder(orderId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ORDERS_KEY }),
  })
}
