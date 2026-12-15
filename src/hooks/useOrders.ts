import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { OrderError, type CreateOrderRequest } from '../api/orders'
import { cancelMockOrder, createMockOrder, getMockInProgressOrder, getMockOrders } from '../mocks/orders'
import { useAuthStore } from '../store/authStore'

/** 회원이 바뀌면 key가 달라져 앞 회원의 주문을 읽지 않는다. */
export const ordersQueryKey = (email: string | null) => ['orders', email] as const

const useMemberEmail = () => useAuthStore((state) => state.user?.email ?? null)

/** 로그인하지 않은 호출은 서버처럼 로그인 필요 응답으로 거절한다. */
const signedIn = (email: string | null): string => {
  if (email === null) throw new OrderError('UNAUTHORIZED')
  return email
}

export function useOrders() {
  const email = useMemberEmail()

  return useInfiniteQuery({
    queryKey: [...ordersQueryKey(email), 'list'],
    queryFn: ({ pageParam }) => getMockOrders(signedIn(email), pageParam),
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
    queryFn: () => getMockInProgressOrder(signedIn(email)),
    enabled: enabled && email !== null,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
}

export interface CreateOrderVariables {
  body: CreateOrderRequest
  idempotencyKey: string
}

export function useCreateOrder() {
  const queryClient = useQueryClient()
  const email = useMemberEmail()

  return useMutation({
    mutationFn: ({ body, idempotencyKey }: CreateOrderVariables) => createMockOrder(signedIn(email), body, idempotencyKey),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ordersQueryKey(email) }),
  })
}

export function useCancelOrder() {
  const queryClient = useQueryClient()
  const email = useMemberEmail()

  return useMutation({
    mutationFn: (orderId: number) => cancelMockOrder(signedIn(email), orderId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ordersQueryKey(email) }),
  })
}
