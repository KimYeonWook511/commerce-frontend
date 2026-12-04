import { useEffect, useRef } from 'react'
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryFunctionContext,
  type QueryKey,
  matchQuery,
} from '@tanstack/react-query'
import {
  classifyPaymentQueryError,
  classifyStartError,
  parsePayment,
  parsePaymentStart,
  type Payment,
  type PaymentStartRequest,
  type StartFailure,
} from '../api/payments'
import {
  MOCK_CHECKOUT_CASES,
  MOCK_PENDING_OUTCOMES,
  createMockPaymentKey,
  getMockPayment,
  startMockPayment,
} from '../mocks/payments'
import { useAuthStore } from '../store/authStore'

const RETRY_LIMIT = 3
const RETRY_DELAY_MS = 3_000
const POLL_INTERVAL_MS = 3_000
const READY_POLL_WINDOW_MS = 30_000

/** 회원이 바뀌면 key가 달라져 앞 회원의 결제를 읽지 않는다. */
export const paymentQueryKey = (email: string | null, paymentNumber: string) =>
  ['payments', email, paymentNumber] as const

const useMemberEmail = () => useAuthStore((state) => state.user?.email ?? null)

/** 모양이 어긋난 성공 응답이다. 서버가 `code`를 실어 거절한 것과 구분한다. */
class MalformedResponseError extends Error {
  constructor() {
    super('응답의 모양이 계약과 다릅니다')
    this.name = 'MalformedResponseError'
  }
}

/** 결제 시작을 기다리던 화면이 사라져 남은 재시도를 보내지 않은 것이다. */
class StartAbandonedError extends Error {
  constructor() {
    super('결제 시작을 기다리던 화면이 사라졌습니다')
    this.name = 'StartAbandonedError'
  }
}

export type StartPaymentVariables = PaymentStartRequest & { idempotencyKey: string }

const toStartFailure = (error: unknown): StartFailure =>
  error instanceof MalformedResponseError || error instanceof StartAbandonedError
    ? { kind: 'unknown' }
    : classifyStartError(error)

/**
 * 응답을 못 받았거나 `INTERNAL_ERROR`면 같은 결제 멱등 키로 3초 간격으로 최대 3번 다시 보낸다.
 * 오프라인이어도 미루지 않고, 이 hook을 쓰는 화면이 사라지면 남은 재시도를 보내지 않는다.
 */
export function useStartPayment() {
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const mutation = useMutation({
    mutationFn: async ({ idempotencyKey, ...body }: StartPaymentVariables) => {
      if (!mountedRef.current) throw new StartAbandonedError()
      const start = parsePaymentStart(await startMockPayment(body, idempotencyKey))
      if (!start) throw new MalformedResponseError()
      return start
    },
    retry: (failureCount, error) =>
      mountedRef.current && failureCount < RETRY_LIMIT && toStartFailure(error).kind === 'retryable',
    retryDelay: RETRY_DELAY_MS,
    networkMode: 'always',
  })

  const failure = mutation.error ? toStartFailure(mutation.error) : null

  return {
    ...mutation,
    rejectedCode: failure?.kind === 'rejected' ? failure.code : null,
    /** 결제를 시작했는지 확인하지 못했다. */
    isResultUnknown: failure !== null && failure.kind !== 'rejected',
    /** 다음 결제 시작도 같은 결제 멱등 키로 보낸다. */
    keepIdempotencyKey: failure?.kind === 'retryable',
  }
}

const waitFor = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })

/** 화면이 떠 있고, `PENDING`이거나 `READY`를 다시 조회하는 30초 안일 때만 결제 상태 조회를 새로 부른다. */
const mayRequest = (queryClient: QueryClient, queryKey: QueryKey, deadline: number | null) => {
  const query = queryClient.getQueryCache().find<Payment>({ queryKey, exact: true })
  if (!query || query.getObserversCount() === 0) return false
  if (query.state.data?.status === 'PENDING') return true
  return deadline === null || Date.now() < deadline
}

/**
 * 실패한 조회를 TanStack Query의 재시도로 다시 부르면 탭이 가려진 동안 멈추므로 여기서 다시 부른다.
 * `signal`은 첫 조회가 실패한 뒤에 읽는다. 처음부터 읽으면 개발 모드에서 화면이 두 번 그려질 때 첫 조회가 취소되고 한 번 더 나간다.
 */
async function fetchPayment(
  paymentNumber: string,
  context: QueryFunctionContext,
  mayRetry: () => boolean,
): Promise<Payment> {
  for (let retries = 0; ; retries++) {
    try {
      const payment = parsePayment(await getMockPayment(paymentNumber), paymentNumber)
      if (!payment) throw new MalformedResponseError()
      return payment
    } catch (error) {
      if (retries >= RETRY_LIMIT || classifyPaymentQueryError(error).kind !== 'failed') throw error
      await waitFor(RETRY_DELAY_MS, context.signal)
      if (!mayRetry()) throw error
    }
  }
}

/**
 * `PENDING`이면 다른 값이 될 때까지, `READY`이거나 조회가 실패했으면 다시 조회할 회차가 있을 때 그 뒤 첫 조회부터 30초 동안
 * 앞 조회가 끝나고 3초 뒤에 다시 조회한다. 탭이 가려진 동안에도 이어 간다.
 * 30초가 지나면 새로 부르지 않고, 나가 있는 조회의 답은 받는다.
 */
export function usePayment(paymentNumber: string, enabled: boolean, pollRound: number | null) {
  const email = useMemberEmail()
  const queryClient = useQueryClient()
  const active = enabled && email !== null
  /** `READY`를 다시 조회하는 30초가 끝나는 때. 다시 조회할 회차가 없으면 `null`이다. */
  const deadlineRef = useRef<number | null>(null)
  const handledRef = useRef<{ email: string | null; paymentNumber: string; pollRound: number | null } | null>(null)

  const query = useQuery({
    queryKey: paymentQueryKey(email, paymentNumber),
    queryFn: (context) =>
      fetchPayment(paymentNumber, context, () => mayRequest(queryClient, context.queryKey, deadlineRef.current)),
    enabled: active,
    staleTime: 0,
    retry: false,
    // 이 결과를 그릴 때가 아니라 effect나 callback에서만 읽는 곳도 바뀐 값을 받게 한다.
    notifyOnChangeProps: 'all',
  })

  const { refetch } = query

  useEffect(() => {
    if (!active) return
    const handled = handledRef.current
    if (handled && handled.email === email && handled.paymentNumber === paymentNumber && handled.pollRound === pollRound) return
    const sameQuery = handled !== null && handled.email === email && handled.paymentNumber === paymentNumber
    handledRef.current = { email, paymentNumber, pollRound }
    if (pollRound === null) {
      deadlineRef.current = null
      return
    }
    deadlineRef.current = Date.now() + READY_POLL_WINDOW_MS
    // 화면을 열거나 결제 번호가 바뀐 때는 TanStack Query가 이미 조회를 시작했다.
    if (sameQuery) void refetch({ cancelRefetch: false })
  }, [active, email, paymentNumber, pollRound, refetch])

  // 화면이 다시 그려지기를 기다리지 않고 조회가 끝난 때부터 세도록 cache의 변화를 직접 받는다.
  useEffect(() => {
    if (!active) return
    const cache = queryClient.getQueryCache()
    const queryKey = paymentQueryKey(email, paymentNumber)
    let timer: ReturnType<typeof setTimeout> | undefined

    const schedule = () => {
      clearTimeout(timer)
      const state = cache.find<Payment>({ queryKey, exact: true })?.state
      if (!state || state.fetchStatus !== 'idle') return
      if (state.status === 'error' && classifyPaymentQueryError(state.error).kind === 'rejected') return
      const status = state.data?.status
      const pollsUntilSettled = status === 'PENDING'
      const pollsInWindow = (status === undefined || status === 'READY') && pollRound !== null
      if (!pollsUntilSettled && !pollsInWindow) return
      timer = setTimeout(() => {
        if (mayRequest(queryClient, queryKey, deadlineRef.current)) void refetch({ cancelRefetch: false })
      }, POLL_INTERVAL_MS)
    }

    schedule()
    const unsubscribe = cache.subscribe((event) => {
      if (event.type !== 'updated' || !matchQuery({ queryKey, exact: true }, event.query)) return
      if (event.action.type === 'fetch' || event.action.type === 'success' || event.action.type === 'error') schedule()
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [active, email, paymentNumber, pollRound, queryClient, refetch])

  return query
}

/** mock 결제창이 고를 경우 목록과, 고른 경우를 담은 결제 키를 만든다. 서버를 연결할 때 지운다. */
export function useMockCheckout() {
  return {
    cases: MOCK_CHECKOUT_CASES,
    pendingOutcomes: MOCK_PENDING_OUTCOMES,
    createPaymentKey: createMockPaymentKey,
  }
}
