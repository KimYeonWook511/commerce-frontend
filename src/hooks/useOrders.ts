import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type CreateOrderRequest } from '../api/orders'
import { cancelMockOrder, createMockOrder, getMockInProgressOrder, getMockOrders } from '../mocks/orders'
import { useAuthStore } from '../store/authStore'

const QUERY_RETRY_LIMIT = 3
const QUERY_RETRY_DELAY_MS = 3_000

/** 회원이 바뀌면 key가 달라져 앞 회원의 주문을 읽지 않는다. */
export const ordersQueryKey = (email: string | null) => ['orders', email] as const

const useMemberEmail = () => useAuthStore((state) => state.user?.email ?? null)

export function useOrders() {
  const email = useMemberEmail()

  return useInfiniteQuery({
    queryKey: [...ordersQueryKey(email), 'list'],
    queryFn: ({ pageParam }) => getMockOrders(pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: email !== null,
  })
}

/** 결제하는 중에 화면이 바뀌지 않도록 탭으로 돌아올 때는 다시 조회하지 않는다. */
export function useInProgressOrder(enabled: boolean) {
  const email = useMemberEmail()

  return useQuery({
    queryKey: [...ordersQueryKey(email), 'inProgress'],
    queryFn: () => getMockInProgressOrder(),
    enabled: enabled && email !== null,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: QUERY_RETRY_LIMIT,
    retryDelay: QUERY_RETRY_DELAY_MS,
  })
}

export function useCreateOrder() {
  const queryClient = useQueryClient()
  const email = useMemberEmail()

  return useMutation({
    mutationFn: (body: CreateOrderRequest) => createMockOrder(body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ordersQueryKey(email) }),
  })
}

export function useCancelOrder() {
  const queryClient = useQueryClient()
  const email = useMemberEmail()

  return useMutation({
    mutationFn: (orderId: number) => cancelMockOrder(orderId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ordersQueryKey(email) }),
  })
}
