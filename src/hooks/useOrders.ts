import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { v4 as uuidv4 } from 'uuid'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { MalformedResponseError } from '../api/errors'
import {
  OrderError,
  classifyOrderError,
  parseAbandonedOrder,
  parseCreatedOrder,
  parseInProgressOrder,
  parseOrderCancelResult,
  parseOrderHistoryDetail,
  parseOrderHistoryPage,
  toCancelFailure,
  type CancelFailure,
  type CreateOrderRequest,
  type OrderCancelResult,
  type OrderFailure,
  type OrderRequestKind,
} from '../api/orders'
import { logError } from '../logError'
import {
  MOCK_ORDER_OUTCOMES,
  MOCK_PAYMENT_DEADLINES,
  abandonMockOrder,
  cancelMockOrder,
  createMockOrder,
  getMockInProgressOrder,
  getMockOrderDetail,
  getMockOrderHistory,
  getMockOrderOptions,
  setMockOrderOptions,
  subscribeMockOrderOptions,
} from '../mocks/orders'
import { useAuthStore } from '../store/authStore'
import { useCancelKeyStore } from '../store/cancelKeyStore'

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

/** 상품은 다른 화면이 열릴 때 새로 부르므로, 결제창이 떠 있는 주문서의 상품은 다시 부르지 않는다. */
const invalidateAfterOrderChange = (queryClient: QueryClient, email: string | null) => {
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

/** 목록과 주문 상세는 응답을 못 받았거나 `INTERNAL_ERROR`일 때만 3초 간격으로 3번 다시 부르고, 오프라인이어도 미루지 않는다. */
const requeryOptions = (request: 'history' | 'detail') => ({
  retry: (failureCount: number, error: Error) =>
    failureCount < RETRY_LIMIT && orderFailureOf(request, error).kind === 'retryable',
  retryDelay: RETRY_DELAY_MS,
  networkMode: 'always' as const,
})

/** 늦게 만든 주문부터 나눠 받는다. 이어 볼 위치는 앞 응답의 값만 싣고 개수는 싣지 않는다. */
export function useOrderHistory() {
  const email = useMemberEmail()

  const query = useInfiniteQuery({
    queryKey: [...ordersQueryKey(email), 'history'],
    queryFn: async ({ pageParam }) => {
      const page = parseOrderHistoryPage(await getMockOrderHistory(signedIn(email), pageParam))
      if (!page) throw new MalformedResponseError()
      return page
    },
    initialPageParam: null as number | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: email !== null,
    ...requeryOptions('history'),
  })

  const { rejectedCode, isOther } = outcomeOf('history', query.error)
  return { ...query, rejectedCode, isOther }
}

const fetchOrderDetail = async (email: string | null, orderId: number) => {
  const detail = parseOrderHistoryDetail(await getMockOrderDetail(signedIn(email), orderId), orderId)
  if (!detail) throw new MalformedResponseError()
  return detail
}

/** `orderId`가 양의 정수가 아니면 mock이 `INVALID_REQUEST`로 거절한다. */
export function useOrderDetail(orderId: number) {
  const email = useMemberEmail()

  const query = useQuery({
    queryKey: [...ordersQueryKey(email), 'detail', orderId],
    queryFn: () => fetchOrderDetail(email, orderId),
    enabled: email !== null,
    ...requeryOptions('detail'),
  })

  const { rejectedCode, isOther } = outcomeOf('detail', query.error)
  return { ...query, rejectedCode, isOther }
}

/**
 * 다시 연 취소 결과 화면이 쓰는 주문 상세 조회다. 화면을 열 때와 `refetch`를 부를 때만 조회한다.
 * key를 화면이 열릴 때마다 새로 정해 열기 전에 시작한 조회의 응답을 받지 않고,
 * `ordersQueryKey` 밖에 두어 다른 취소가 끝나도 다시 조회하지 않는다.
 */
export function useCancelResultDetail(orderId: number) {
  const email = useMemberEmail()
  const [openingId] = useState(() => uuidv4())

  const query = useQuery({
    queryKey: ['cancelResult', email, orderId, openingId],
    queryFn: () => fetchOrderDetail(email, orderId),
    enabled: email !== null,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    ...requeryOptions('detail'),
  })

  const { rejectedCode, isOther } = outcomeOf('detail', query.error)
  return { ...query, rejectedCode, isOther }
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

interface CancelVariables {
  sender: string | null
  orderId: number
  cancelIdempotencyKey: string
}

export type CancelRejectedCode = Extract<CancelFailure, { kind: 'rejected' }>['code']

type CancelResponse =
  | { kind: 'succeeded'; result: OrderCancelResult }
  | { kind: 'rejected'; code: CancelRejectedCode }
  | { kind: 'unknown' }

/** `cancel`의 결과다. 보내는 중에 부른 취소는 보내지 않고 `notSent`로 끝난다. */
export type CancelOrderOutcome =
  | { kind: 'notSent' }
  | (CancelResponse & {
      /** 보낸 회원이 지금도 로그인해 있는지다. 로그아웃했거나 다른 회원이면 화면이 결과를 알리지 않는다 */
      bySignedInMember: boolean
    })

const cancelFailureOf = (error: unknown) => toCancelFailure(orderFailureOf('cancel', error))

/**
 * 품목을 싣지 않아 남은 수량 전부를 취소한다. 한 번에 한 취소만 보낸다.
 * 응답을 못 받았거나 `INTERNAL_ERROR`나 계약에 없는 응답이면 같은 취소 멱등 키로 3초 간격으로 최대 3번 다시 보내고,
 * 그래도 모르면 다음 `cancel`이 그 키를 다시 쓴다. 키를 기기에도 기록해 새로고침한 화면과 다른 탭도 같은 키로 보낸다.
 * 오프라인이어도 미루지 않고, 페이지가 사라지면 남은 재시도를 보내지 않는다.
 */
export function useCancelOrder() {
  const queryClient = useQueryClient()
  const email = useMemberEmail()
  const mountedRef = useMountedRef()
  const sendingRef = useRef(false)
  /** 주문 번호마다 이 페이지가 보냈지만 결과를 모르는 취소의 취소 멱등 키. 기록에 다른 탭의 키가 있어도 이것을 먼저 쓴다 */
  const keysRef = useRef(new Map<number, string>())

  const mutation = useMutation({
    mutationFn: async ({ sender, orderId, cancelIdempotencyKey }: CancelVariables) => {
      if (!mountedRef.current) throw new RequestAbandonedError()
      try {
        const result = parseOrderCancelResult(
          await cancelMockOrder(signedIn(sender), orderId, cancelIdempotencyKey),
          orderId,
        )
        if (!result) throw new MalformedResponseError()
        return result
      } catch (error) {
        if (orderFailureOf('cancel', error).kind === 'other') logError(error)
        throw error
      }
    },
    retry: (failureCount, error) =>
      mountedRef.current && failureCount < RETRY_LIMIT && cancelFailureOf(error).kind === 'retryable',
    retryDelay: RETRY_DELAY_MS,
    networkMode: 'always',
  })

  const { mutateAsync } = mutation
  const cancel = useCallback(
    async (orderId: number): Promise<CancelOrderOutcome> => {
      // 렌더된 값은 응답 전에 다시 부른 것을 막지 못한다.
      if (sendingRef.current) return { kind: 'notSent' }
      sendingRef.current = true
      const sender = email
      const keys = keysRef.current
      const { getKey, saveKey, clearKey } = useCancelKeyStore.getState()
      const cancelIdempotencyKey = keys.get(orderId) ?? getKey(orderId) ?? uuidv4()
      keys.set(orderId, cancelIdempotencyKey)
      saveKey(orderId, cancelIdempotencyKey)
      const forgetKey = () => {
        keys.delete(orderId)
        clearKey(orderId, cancelIdempotencyKey)
      }

      let outcome: CancelResponse
      try {
        const result = await mutateAsync({ sender, orderId, cancelIdempotencyKey })
        forgetKey()
        outcome = { kind: 'succeeded', result }
      } catch (error) {
        const failure = cancelFailureOf(error)
        if (failure.kind === 'rejected') {
          // 로그인 필요 응답은 서버가 취소를 따지기 전에 거절한 것이라 키를 남긴다.
          if (failure.code !== 'UNAUTHORIZED') forgetKey()
          outcome = { kind: 'rejected', code: failure.code }
        } else {
          outcome = { kind: 'unknown' }
        }
      } finally {
        sendingRef.current = false
      }
      void queryClient.invalidateQueries({ queryKey: ordersQueryKey(sender) })
      return { ...outcome, bySignedInMember: sender !== null && useAuthStore.getState().user?.email === sender }
    },
    [email, mutateAsync, queryClient],
  )

  const failure = mutation.error ? cancelFailureOf(mutation.error) : null
  return {
    cancel,
    isSending: mutation.isPending,
    result: mutation.data,
    rejectedCode: failure?.kind === 'rejected' ? failure.code : null,
    isResultUnknown: failure?.kind === 'retryable',
  }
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
