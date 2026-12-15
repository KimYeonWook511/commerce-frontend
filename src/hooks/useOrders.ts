import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  OrderError,
  classifyOrderError,
  parseAbandonedOrder,
  parseCreatedOrder,
  parseInProgressOrder,
  type CreateOrderRequest,
  type OrderFailure,
  type OrderRequestKind,
} from '../api/orders'
import {
  MOCK_ORDER_OUTCOMES,
  MOCK_PAYMENT_DEADLINES,
  abandonMockOrder,
  cancelMockOrder,
  createMockOrder,
  getMockInProgressOrder,
  getMockOrderOptions,
  getMockOrders,
  setMockOrderOptions,
  subscribeMockOrderOptions,
} from '../mocks/orders'
import { useAuthStore } from '../store/authStore'

const RETRY_LIMIT = 3
const RETRY_DELAY_MS = 3_000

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

/** 모양이 어긋난 성공 응답이다. 서버가 `code`를 실어 거절한 것과 구분한다. */
class MalformedResponseError extends Error {
  constructor() {
    super('응답의 모양이 계약과 다릅니다')
    this.name = 'MalformedResponseError'
  }
}

/** 요청을 기다리던 화면이 사라져 남은 재시도를 보내지 않은 것이다. */
class RequestAbandonedError extends Error {
  constructor() {
    super('요청을 기다리던 화면이 사라졌습니다')
    this.name = 'RequestAbandonedError'
  }
}

/** 주문 hook이 던진 오류를 나눈다. 화면이 `mutateAsync`의 실패를 응답별로 처리할 때 쓴다. */
export const orderFailureOf = <R extends OrderRequestKind>(request: R, error: unknown): OrderFailure<R> => {
  if (error instanceof MalformedResponseError) return { kind: 'other' }
  if (error instanceof RequestAbandonedError) return { kind: 'retryable' }
  return classifyOrderError(request, error)
}

/**
 * 진행 중인 주문 조회의 재시도다.
 * `none`은 다시 부르지 않고, `requery`는 응답을 못 받았거나 `INTERNAL_ERROR`면 3초 간격으로 3번 다시 부르며, `default`는 앱의 기본 재시도다.
 * `none`·`requery`는 주문서가 쓰므로 오프라인이어도 미루지 않는다.
 */
export type InProgressOrderRetry = 'none' | 'requery' | 'default'

/**
 * 결제하는 중에 화면이 바뀌지 않도록 탭으로 돌아올 때는 다시 조회하지 않는다.
 * 이 hook을 쓰는 화면이 모두 사라지면 남은 재시도를 보내지 않는다.
 */
export function useInProgressOrder(enabled: boolean, retry: InProgressOrderRetry = 'default') {
  const email = useMemberEmail()

  const query = useQuery({
    queryKey: [...ordersQueryKey(email), 'inProgress'],
    queryFn: async () => {
      const parsed = parseInProgressOrder(await getMockInProgressOrder(signedIn(email)))
      if (!parsed) throw new MalformedResponseError()
      return parsed.order
    },
    enabled: enabled && email !== null,
    staleTime: 0,
    refetchOnWindowFocus: false,
    ...(retry === 'none' && { retry: false, networkMode: 'always' as const }),
    ...(retry === 'requery' && {
      retry: (failureCount: number, error: Error) =>
        failureCount < RETRY_LIMIT && orderFailureOf('inProgress', error).kind === 'retryable',
      retryDelay: RETRY_DELAY_MS,
      networkMode: 'always' as const,
    }),
  })

  return {
    ...query,
    /** 계약에 없는 `code`를 받았거나 응답의 모양이 어긋났다. */
    isOther: query.error !== null && orderFailureOf('inProgress', query.error).kind === 'other',
  }
}

/** 이 hook을 쓰는 화면이 떠 있는지다. 화면이 사라진 뒤에는 남은 재시도를 보내지 않는 데 쓴다. */
function useMountedRef() {
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  return mountedRef
}

/** 주문이 바뀌면 재고와 회원의 주문이 함께 바뀐다. */
const invalidateAfterOrderChange = (queryClient: QueryClient, email: string | null) => {
  void queryClient.invalidateQueries({ queryKey: ['product'] })
  void queryClient.invalidateQueries({ queryKey: ['products'] })
  void queryClient.invalidateQueries({ queryKey: ordersQueryKey(email) })
}

/**
 * 결과로 화면이 쓸 값이다. 응답을 못 받았거나 `INTERNAL_ERROR`를 받은 뒤 재시도로도 답을 받지 못했으면 결과를 모르는 것이고,
 * 계약에 없는 `code`나 모양이 어긋난 응답이면 그 밖이다.
 */
const outcomeOf = <R extends OrderRequestKind>(request: R, error: Error | null) => {
  const failure = error ? orderFailureOf(request, error) : null
  return {
    rejectedCode: failure?.kind === 'rejected' ? failure.code : null,
    isResultUnknown: failure?.kind === 'retryable',
    isOther: failure?.kind === 'other',
  }
}

export interface CreateOrderVariables {
  body: CreateOrderRequest
  idempotencyKey: string
}

/**
 * 응답을 못 받았거나 `INTERNAL_ERROR`면 같은 주문 멱등 키와 본문으로 3초 간격으로 최대 3번 다시 보낸다.
 * 오프라인이어도 미루지 않고, 이 hook을 쓰는 화면이 사라지면 남은 재시도를 보내지 않는다.
 */
export function useCreateOrder() {
  const queryClient = useQueryClient()
  const email = useMemberEmail()
  const mountedRef = useMountedRef()

  const mutation = useMutation({
    mutationFn: async ({ body, idempotencyKey }: CreateOrderVariables) => {
      if (!mountedRef.current) throw new RequestAbandonedError()
      const order = parseCreatedOrder(await createMockOrder(signedIn(email), body, idempotencyKey))
      if (!order) throw new MalformedResponseError()
      return order
    },
    retry: (failureCount, error) =>
      mountedRef.current && failureCount < RETRY_LIMIT && orderFailureOf('create', error).kind === 'retryable',
    retryDelay: RETRY_DELAY_MS,
    networkMode: 'always',
    onSettled: () => invalidateAfterOrderChange(queryClient, email),
  })

  return { ...mutation, ...outcomeOf('create', mutation.error) }
}

/**
 * 멱등 키 없이 보낸다. 응답을 못 받았거나 `INTERNAL_ERROR`면 같은 주문 번호로 3초 간격으로 최대 3번 다시 보낸다.
 * 오프라인이어도 미루지 않고, 이 hook을 쓰는 화면이 사라지면 남은 재시도를 보내지 않는다.
 * 멈춰 있던 포기가 늦게 나가 구매자가 이어서 하던 주문을 취소하지 않게 하려는 것이다.
 */
export function useAbandonOrder() {
  const queryClient = useQueryClient()
  const email = useMemberEmail()
  const mountedRef = useMountedRef()

  const mutation = useMutation({
    mutationFn: async (orderId: number) => {
      if (!mountedRef.current) throw new RequestAbandonedError()
      const order = parseAbandonedOrder(await abandonMockOrder(signedIn(email), orderId), orderId)
      if (!order) throw new MalformedResponseError()
      return order
    },
    retry: (failureCount, error) =>
      mountedRef.current && failureCount < RETRY_LIMIT && orderFailureOf('abandon', error).kind === 'retryable',
    retryDelay: RETRY_DELAY_MS,
    networkMode: 'always',
    onSettled: () => invalidateAfterOrderChange(queryClient, email),
  })

  return { ...mutation, ...outcomeOf('abandon', mutation.error) }
}

export function useCancelOrder() {
  const queryClient = useQueryClient()
  const email = useMemberEmail()

  return useMutation({
    mutationFn: (orderId: number) => cancelMockOrder(signedIn(email), orderId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ordersQueryKey(email) }),
  })
}

/** 주문서의 mock 결제 기한과 mock 주문 결과의 목록, 지금 고른 값, 고르기다. 서버를 연결할 때 지운다. */
export function useMockOrderOptions() {
  const selected = useSyncExternalStore(subscribeMockOrderOptions, getMockOrderOptions)

  return {
    paymentDeadlines: MOCK_PAYMENT_DEADLINES,
    orderOutcomes: MOCK_ORDER_OUTCOMES,
    selected,
    select: setMockOrderOptions,
  }
}
