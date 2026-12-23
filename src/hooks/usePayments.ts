import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import {
  focusManager,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryFunctionContext,
  type QueryKey,
  matchQuery,
} from '@tanstack/react-query'
import type { Member } from '../api/auth'
import { LoginError } from '../api/client'
import { RequestAbandonedError } from '../api/errors'
import {
  approvePayment,
  classifyApprovalError,
  classifyPaymentQueryError,
  classifyStartError,
  getPayment,
  startPayment,
  type ApprovalOutcome,
  type Payment,
  type PaymentApproveRequest,
  type PaymentStartRequest,
  type StartFailure,
} from '../api/payments'
import { logError } from '../logError'
import { MOCK_CHECKOUT_CASES, MOCK_PENDING_OUTCOMES, createMockPaymentKey } from '../mocks/payments'
import { useAuthStore } from '../store/authStore'
import {
  usePaymentApprovalStore,
  type ApprovalRecord,
  type ApprovalRecordState,
} from '../store/paymentApprovalStore'
import { cartQueryKey } from './useCart'
import { ordersQueryKey } from './useOrders'

const RETRY_LIMIT = 3
const RETRY_DELAY_MS = 3_000
const POLL_INTERVAL_MS = 3_000
const READY_POLL_WINDOW_MS = 30_000

/** 회원이 바뀌면 key가 달라져 앞 회원의 결제를 읽지 않는다. */
export const paymentQueryKey = (email: string | null, paymentNumber: string) =>
  ['payments', email, paymentNumber] as const

const useMember = () => useAuthStore((state) => state.user)

/** 로그인하지 않았으면 서버로 보내지 않는다. */
const signedInId = (member: Member | null): number => {
  if (member === null) throw new LoginError('ended')
  return member.memberId
}

export type StartPaymentVariables = PaymentStartRequest & { idempotencyKey: string }

/** 로그인 오류는 재발급을 다시 보내 보거나 재발급한 뒤의 결과라 저절로 다시 보내지 않는다. */
const toStartFailure = (error: unknown): StartFailure =>
  error instanceof LoginError || error instanceof RequestAbandonedError ? { kind: 'unknown' } : classifyStartError(error)

/**
 * 응답을 못 받았거나 `INTERNAL_ERROR`, 계약에 없는 `code`, 모양이 어긋난 성공 응답을 받으면 같은 결제 멱등 키로 3초 간격으로 최대 3번 다시 보낸다.
 * 로그인이 이어지지 않아 실패한 것은 다시 보내지 않는다.
 * 오프라인이어도 미루지 않고, 이 hook을 쓰는 화면이 사라지면 재발급을 기다리던 요청과 남은 재시도를 보내지 않는다.
 */
export function useStartPayment() {
  const member = useMember()
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const mutation = useMutation({
    mutationFn: async ({ idempotencyKey, ...body }: StartPaymentVariables) =>
      startPayment(signedInId(member), body, idempotencyKey, { isWanted: () => mountedRef.current }),
    retry: (failureCount, error) =>
      mountedRef.current && failureCount < RETRY_LIMIT && toStartFailure(error).kind === 'retryable',
    retryDelay: RETRY_DELAY_MS,
    networkMode: 'always',
  })

  const failure = mutation.error ? toStartFailure(mutation.error) : null
  const isResultUnknown = failure !== null && failure.kind !== 'rejected'

  return {
    ...mutation,
    rejectedCode: failure?.kind === 'rejected' ? failure.code : null,
    /** 결제를 시작했는지 확인하지 못했다. */
    isResultUnknown,
    /** 다음 결제 시작도 같은 결제 멱등 키로 보낸다. */
    keepIdempotencyKey: isResultUnknown,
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
 * 로그인이 이어지지 않은 것은 재발급을 이미 다시 보내 본 뒤라 여기서 다시 부르지 않는다.
 * 그 밖은 다시 부르지 않고 console에 남긴다. 화면을 그대로 두는 경우에도 남기려고 화면이 아니라 여기서 남긴다.
 * `signal`은 첫 조회가 실패한 뒤에 읽는다. 처음부터 읽으면 개발 모드에서 화면이 두 번 그려질 때 첫 조회가 취소되고 한 번 더 나간다.
 */
async function fetchPayment(
  member: Member | null,
  paymentNumber: string,
  context: QueryFunctionContext,
  mayRetry: () => boolean,
): Promise<Payment> {
  for (let retries = 0; ; retries++) {
    try {
      const payment = await getPayment(signedInId(member), paymentNumber)
      if (payment.status !== 'READY') usePaymentApprovalStore.getState().clear(paymentNumber)
      return payment
    } catch (error) {
      const failure = classifyPaymentQueryError(error)
      if (failure.kind === 'other') logError(error)
      if (retries >= RETRY_LIMIT || failure.kind !== 'failed' || error instanceof LoginError) throw error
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
  const member = useMember()
  const email = member?.email ?? null
  const queryClient = useQueryClient()
  const active = enabled && email !== null
  /** `READY`를 다시 조회하는 30초가 끝나는 때. 다시 조회할 회차가 없으면 `null`이다. */
  const deadlineRef = useRef<number | null>(null)
  const handledRef = useRef<{ email: string | null; paymentNumber: string; pollRound: number | null } | null>(null)

  const query = useQuery({
    queryKey: paymentQueryKey(email, paymentNumber),
    queryFn: (context) =>
      fetchPayment(member, paymentNumber, context, () => mayRequest(queryClient, context.queryKey, deadlineRef.current)),
    enabled: active,
    staleTime: 0,
    retry: false,
    // 오프라인이라고 미루면 연결될 때까지 결제 결과를 확인하는 중에 머문다.
    networkMode: 'always',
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

/** 진행 중인지와 받은 답을 회원별로 두어, 다시 그려지거나 떠났다 돌아온 화면이 이어 받는다. */
export const paymentApprovalMutationKey = (email: string | null, paymentNumber: string) =>
  ['paymentApproval', email, paymentNumber] as const

interface ApprovalVariables extends PaymentApproveRequest {
  paymentNumber: string
  /** 보낸 때의 회원 번호. 그사이 회원이 바뀌었으면 보내지 않는다 */
  memberId: number
  /** 보낸 때의 회원. 응답은 이 회원의 key에만 넣는다 */
  email: string
  /** 결과를 모름 쓰기에 실패해 기록을 지운 채 보냈으면 `null`이다 */
  requestId: string | null
  /** 결과를 모름으로 바꾸기 직전의 기록 값 */
  previous: ApprovalRecordState | null
}

interface ApprovalEntry {
  id: number
  status: 'idle' | 'pending' | 'success' | 'error'
  variables: ApprovalVariables | undefined
  data: ApprovalOutcome | undefined
}

const approvalStore = () => usePaymentApprovalStore.getState()

const requestOf = (record: ApprovalRecord | null): PaymentApproveRequest | null =>
  record && record.state !== 'TO_SEND' ? { paymentKey: record.paymentKey, amount: record.amount } : null

const requestOfEntry = (entry: ApprovalEntry | undefined): PaymentApproveRequest | null =>
  entry?.variables ? { paymentKey: entry.variables.paymentKey, amount: entry.variables.amount } : null

const latestOf = (entries: ApprovalEntry[]): ApprovalEntry | undefined =>
  entries.reduce<ApprovalEntry | undefined>((latest, entry) => (latest && latest.id > entry.id ? latest : entry), undefined)

const toApprovalEntry = (mutation: {
  mutationId: number
  state: { status: ApprovalEntry['status']; variables: unknown; data: unknown }
}): ApprovalEntry => ({
  id: mutation.mutationId,
  status: mutation.state.status,
  variables: mutation.state.variables as ApprovalVariables | undefined,
  data: mutation.state.data as ApprovalOutcome | undefined,
})

/** 화면이 그린 값이 아니라 지금의 mutation cache를 읽는다. */
const findLatestApproval = (queryClient: QueryClient, mutationKey: QueryKey): ApprovalEntry | undefined =>
  latestOf(
    queryClient
      .getMutationCache()
      .findAll({ mutationKey, exact: true })
      .map(toApprovalEntry),
  )

/** 기록을 지운 채 보낸 요청은 그 사이 다른 요청이 기록을 쓰지 않았을 때만 이 요청의 것으로 본다. */
const isRecordOf = (paymentNumber: string, requestId: string | null) =>
  (approvalStore().getRecord(paymentNumber)?.requestId ?? null) === requestId

/**
 * 받은 답을 기록과 cache에 반영하고 화면이 쓸 답을 돌려준다.
 * 앞서 보낸 요청의 결제사 장애, 처리되지 않음, 거절은 뒤 요청의 기록을 덮지 않고 화면에도 결과를 모름으로 건넨다.
 */
function settleApproval(queryClient: QueryClient, variables: ApprovalVariables, outcome: ApprovalOutcome): ApprovalOutcome {
  const { paymentNumber, email, requestId, previous } = variables
  const store = approvalStore()
  switch (outcome.kind) {
    case 'status':
      store.clear(paymentNumber)
      queryClient.setQueryData(paymentQueryKey(email, paymentNumber), outcome.payment)
      return outcome
    case 'pgUnavailable':
    case 'notProcessed': {
      // 직전 기록이 결과를 모름이거나 없었으면 앞서 보낸 요청이 늦게 처리될 수 있다.
      if (requestId === null || previous === null || previous === 'UNKNOWN') return { kind: 'unknown' }
      const mark = outcome.kind === 'pgUnavailable' ? store.markPgUnavailable : store.markNotProcessed
      return mark(paymentNumber, requestId) === 'done' ? outcome : { kind: 'unknown' }
    }
    case 'rejected': {
      // 결제를 찾을 수 없다는 거절은 다른 회원이 보낸 요청일 수 있어 기록을 그대로 둔다.
      if (outcome.code === 'PAYMENT_NOT_FOUND' || requestId === null) {
        return isRecordOf(paymentNumber, requestId) ? outcome : { kind: 'unknown' }
      }
      return store.clearForRequest(paymentNumber, requestId) === 'skipped' ? { kind: 'unknown' } : outcome
    }
    case 'unknown':
      return outcome
  }
}

/** 결제가 완료되기 전에 나간 조회의 답을 쓰지 않도록 버리고 새로 조회한다. */
const refetchCart = async (queryClient: QueryClient, email: string | null) => {
  const filter = { queryKey: cartQueryKey(email), exact: true }
  await queryClient.cancelQueries(filter)
  await queryClient.invalidateQueries(filter)
}

/**
 * 결제 결과 화면의 승인 요청과 결제 상태 조회.
 * `request`는 주소의 결제 키와 결제창 금액이다. 기록이 보낼 차례일 때만 저절로 한 번 보내고, 그 뒤로는 `resend`를 부를 때만 보낸다.
 */
export function usePaymentApproval(paymentNumber: string, request: PaymentApproveRequest | null) {
  const member = useMember()
  const memberId = member?.memberId ?? null
  const email = member?.email ?? null
  const queryClient = useQueryClient()
  const mutationKey = paymentApprovalMutationKey(email, paymentNumber)
  /** 이 화면이 저절로 보낼지 판단한 결제 번호 */
  const autoSendCheckedRef = useRef<string | null>(null)
  /** 완료를 보고 장바구니를 다시 조회한 결제 번호 */
  const cartRefetchedForRef = useRef<string | null>(null)
  const [checkedPaymentNumber, setCheckedPaymentNumber] = useState<string | null>(null)
  const [resendFailedFor, setResendFailedFor] = useState<string | null>(null)
  const [, rereadRecord] = useReducer((count: number) => count + 1, 0)

  const { mutate } = useMutation({
    mutationKey,
    mutationFn: async (variables: ApprovalVariables): Promise<ApprovalOutcome> => {
      let outcome: ApprovalOutcome
      try {
        const { memberId, paymentNumber, paymentKey, amount } = variables
        outcome = { kind: 'status', payment: await approvePayment(memberId, paymentNumber, { paymentKey, amount }) }
      } catch (error) {
        outcome = classifyApprovalError(error)
      }
      const settled = settleApproval(queryClient, variables, outcome)
      void queryClient.invalidateQueries({ queryKey: ordersQueryKey(variables.email) })
      return settled
    },
    retry: false,
    networkMode: 'always',
    gcTime: Infinity,
  })

  const latest = latestOf(useMutationState({ filters: { mutationKey, exact: true }, select: toApprovalEntry }))
  const isSending = latest?.status === 'pending'
  const outcome = latest?.status === 'success' ? latest.data : undefined

  /** 결과를 모름 쓰기에 실패하면 저절로는 보내지 않고, 다시 보내기는 기록을 지운 뒤 보낸다. 보내지 못하면 `false`다. */
  const send = useCallback(
    (target: PaymentApproveRequest, byBuyer: boolean): boolean => {
      if (memberId === null || email === null) return false
      const store = approvalStore()
      const marked = store.markUnknown(paymentNumber, target)
      let requestId: string | null = marked.requestId
      if (!marked.written) {
        if (!byBuyer || !store.clear(paymentNumber)) return false
        requestId = null
      }
      void queryClient.cancelQueries({ queryKey: paymentQueryKey(email, paymentNumber) })
      mutate({ ...target, paymentNumber, memberId, email, requestId, previous: marked.previous?.state ?? null })
      return true
    },
    [email, memberId, mutate, paymentNumber, queryClient],
  )

  useEffect(() => {
    if (autoSendCheckedRef.current === paymentNumber) return
    autoSendCheckedRef.current = paymentNumber
    const sending = findLatestApproval(queryClient, paymentApprovalMutationKey(email, paymentNumber))?.status === 'pending'
    if (request && !sending && approvalStore().getRecord(paymentNumber)?.state === 'TO_SEND') send(request, false)
    // 판단을 마치기 전에 조회가 나가면 승인 요청과 겹친다.
    setCheckedPaymentNumber(paymentNumber)
  }, [email, paymentNumber, queryClient, request, send])

  useEffect(
    () =>
      focusManager.subscribe((focused) => {
        if (focused) rereadRecord()
      }),
    [],
  )

  // 화면에 보일 값이다. 보낼지와 결제사 장애로 바꿀지는 그때 다시 읽어 정한다.
  const record = approvalStore().getRecord(paymentNumber)
  const rejectedCode = outcome?.kind === 'rejected' ? outcome.code : null
  const isNotProcessed = rejectedCode === null && record?.state === 'NOT_PROCESSED'
  // 이 요청의 거절을 받았으면 기록을 지우지 못했어도 결과를 아는 것이다.
  const isResultUnknown =
    rejectedCode === null &&
    record?.state !== 'PG_UNAVAILABLE' &&
    !isNotProcessed &&
    (record?.state === 'UNKNOWN' || request !== null || isSending || outcome?.kind === 'unknown')
  // 결과를 모름이나 처리되지 않음으로 끝난 승인 요청마다 회차를 바꿔 30초를 새로 센다.
  const endsUnsettled = outcome?.kind === 'unknown' || outcome?.kind === 'notProcessed'
  const pollRound = isResultUnknown || isNotProcessed ? (endsUnsettled && latest ? latest.id : 0) : null
  const payment = usePayment(paymentNumber, checkedPaymentNumber === paymentNumber && !isSending, pollRound)

  // 승인 요청의 답이든 조회든 이 화면이 떠 있는 동안 받은 완료만 본다. 떠난 뒤에 다시 조회하면 다른 화면이 하고 있는 장바구니 조회를 버린다.
  const isSucceeded = payment.isSuccess && payment.isFetchedAfterMount && payment.data.status === 'SUCCEEDED'
  useEffect(() => {
    if (!isSucceeded || cartRefetchedForRef.current === paymentNumber) return
    cartRefetchedForRef.current = paymentNumber
    void refetchCart(queryClient, email)
  }, [email, isSucceeded, paymentNumber, queryClient])

  const resend = useCallback(() => {
    if (findLatestApproval(queryClient, paymentApprovalMutationKey(email, paymentNumber))?.status === 'pending') return
    const target =
      request ??
      requestOf(approvalStore().getRecord(paymentNumber)) ??
      requestOfEntry(findLatestApproval(queryClient, paymentApprovalMutationKey(email, paymentNumber)))
    if (!target) {
      rereadRecord()
      return
    }
    setResendFailedFor(send(target, true) ? null : paymentNumber)
  }, [email, paymentNumber, queryClient, request, send])

  return {
    payment,
    isSending,
    record,
    rejectedCode,
    /** 결과를 모르는 결제다. 기록이 결제사 장애나 처리되지 않음이면 아니다 */
    isResultUnknown,
    resend,
    /** 다시 보내기에 쓸 결제 키와 금액이 주소, 기록, 이 탭에서 지금 회원이 보낸 승인 요청 가운데 있다 */
    canResend: (request ?? requestOf(record) ?? requestOfEntry(latest)) !== null,
    /** 기록을 바꾸지도 지우지도 못해 다시 보내기를 보내지 못했다 */
    resendFailed: resendFailedFor === paymentNumber,
    /** 받은 상태나 거절로 결과가 정해져 주소에서 결제 키와 금액을 뺄 때다 */
    shouldRemoveRequestFromUrl: (payment.data !== undefined && payment.data.status !== 'READY') || rejectedCode !== null,
  }
}

/** mock 결제창이 고를 경우 목록과, 고른 경우를 담은 결제 키를 만든다. 서버를 연결할 때 지운다. */
export function useMockCheckout() {
  return {
    cases: MOCK_CHECKOUT_CASES,
    pendingOutcomes: MOCK_PENDING_OUTCOMES,
    createPaymentKey: createMockPaymentKey,
  }
}
