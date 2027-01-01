import { useCallback, useSyncExternalStore } from 'react'
import { notifyManager, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  classifyAdminRefundQueryError,
  classifyAdminRefundRetryError,
  getAdminRefunds,
  retryAdminRefund,
  type AdminRefundRetryFailure,
  type AdminRefundRetryResult,
} from '../../api/admin/refunds'
import type { Member } from '../../api/auth'
import { LoginError } from '../../api/client'
import { logError } from '../../logError'
import { useAuthStore } from '../../store/authStore'
import { useMountedRef } from '../useMountedRef'

const QUERY_RETRY_LIMIT = 3
const QUERY_RETRY_DELAY_MS = 3_000
/** 멈췄던 운영자 환불이 운영자가 잊은 뒤에 나가지 않도록, 확인한 지 이만큼 지나면 보내지 않는다. */
const SEND_LIMIT_MS = 60_000

const useMember = () => useAuthStore((state) => state.user)

const listQueryKey = (member: Member | null) => ['adminRefunds', member?.email ?? null] as const
const retryMutationKey = (member: Member | null) => ['adminRefundRetry', member?.email ?? null] as const

/** 로그인하지 않았으면 서버로 보내지 않는다. */
const signedInId = (member: Member | null): number => {
  if (member === null) throw new LoginError('ended')
  return member.memberId
}

/**
 * `page`는 주소에 적힌 글자 그대로다. `failed`만 3초 간격으로 3번 다시 부르고, 오프라인이어도 미루지 않는다.
 * 로그인 오류는 재발급을 다시 보내 보거나 재발급한 뒤의 결과라 다시 부르지 않는다.
 */
export function useAdminRefunds(page: string | undefined) {
  const queryClient = useQueryClient()
  const member = useMember()
  const queryKey = [...listQueryKey(member), page]
  const query = useQuery({
    queryKey,
    enabled: member !== null,
    queryFn: async () => {
      try {
        return await getAdminRefunds(signedInId(member), page)
      } catch (error) {
        if (classifyAdminRefundQueryError(error).kind === 'other') logError(error)
        throw error
      }
    },
    retry: (failureCount, error) =>
      failureCount < QUERY_RETRY_LIMIT &&
      !(error instanceof LoginError) &&
      classifyAdminRefundQueryError(error).kind === 'failed',
    retryDelay: QUERY_RETRY_DELAY_MS,
    networkMode: 'always',
    // `networkMode`가 `always`면 적지 않았을 때 인터넷이 이어져도 다시 조회하지 않는다.
    refetchOnReconnect: true,
  })

  return {
    ...query,
    /** 다시 조회한 것이 실패하면 앞서 받은 `data`가 있어도 실패다. */
    failure: query.error && classifyAdminRefundQueryError(query.error),
    /** 받은 값을 비우고 불러오는 중부터 다시 조회한다. */
    reload: () => void queryClient.resetQueries({ queryKey, exact: true }),
  }
}

/** 먼저 나간 목록 조회를 버리고 보고 있는 목록을 새로 조회한다. 새 조회를 시작하면 끝난다. */
const refreshList = async (queryClient: QueryClient, member: Member | null) => {
  const queryKey = listQueryKey(member)
  // 먼저 나간 조회를 버리지 않으면 새 조회가 거기에 합쳐져 환불을 요청하기 전의 목록이 보인다.
  await queryClient.cancelQueries({ queryKey })
  void queryClient.invalidateQueries({ queryKey })
}

interface RetryVariables {
  /** 확인한 때의 회원 */
  sender: Member | null
  refundId: number
  /** 확인한 시각(밀리초) */
  confirmedAt: number
}

const send = async ({
  sender,
  refundId,
  confirmedAt,
}: RetryVariables): Promise<AdminRefundRetryResult | AdminRefundRetryFailure> => {
  const isWanted = () => Date.now() - confirmedAt < SEND_LIMIT_MS
  try {
    return await retryAdminRefund(signedInId(sender), refundId, { isWanted })
  } catch (error) {
    const failure = classifyAdminRefundRetryError(error)
    if (failure.kind === 'unknown' && failure.outsideContract) logError(error)
    return failure
  }
}

/** 이 회원이 이 탭에서 보내 답을 기다리는 환불의 번호다. 다른 화면에서 보낸 것도 든다. */
const sendingRefundIds = (queryClient: QueryClient, member: Member | null): number[] =>
  queryClient
    .getMutationCache()
    .findAll({ mutationKey: retryMutationKey(member), exact: true, status: 'pending' })
    .map(({ state }) => (state.variables as RetryVariables).refundId)

/** 운영자 환불의 결과다. 같은 환불이 답을 기다리는 중에 부른 것은 보내지 않고 `notSent`로 끝난다. */
export type AdminRefundRetryOutcome =
  | { kind: 'notSent' }
  | ((AdminRefundRetryResult | AdminRefundRetryFailure) & {
      /** 보낸 회원이 지금도 로그인해 있는지 */
      bySignedInMember: boolean
      /** 보낸 화면이 아직 떠 있는지 */
      isOnScreen: boolean
    })

/**
 * 운영자 환불을 보내고, 끝나면 결과와 상관없이 보고 있는 목록을 새로 조회한다. 오프라인이어도 미루지 않는다.
 * 앞 요청을 서버가 처리하는 중이면 지난번의 이유가 돌아올 수 있어, 결과를 몰라도 저절로 다시 보내지 않는다.
 * 확인한 지 1분이 지나면 보내지 않고, 화면을 떠난 것으로는 그만두지 않는다.
 */
export function useRetryAdminRefund() {
  const queryClient = useQueryClient()
  const member = useMember()
  const mountedRef = useMountedRef()

  const { mutateAsync } = useMutation({
    mutationKey: retryMutationKey(member),
    // 기다리는 동안 회원이 바뀌어도 확인한 때의 회원으로 끝내도록 회원을 변수로 받는다.
    mutationFn: async (variables: RetryVariables) => {
      const result = await send(variables)
      await refreshList(queryClient, variables.sender)
      return result
    },
    networkMode: 'always',
  })

  const retry = useCallback(
    async (refundId: number): Promise<AdminRefundRetryOutcome> => {
      // 렌더된 값은 버튼이 막히기 전의 두 번째 누름을 막지 못한다.
      if (sendingRefundIds(queryClient, member).includes(refundId)) return { kind: 'notSent' }
      const result = await mutateAsync({ sender: member, refundId, confirmedAt: Date.now() })
      return {
        ...result,
        bySignedInMember: member !== null && useAuthStore.getState().user?.memberId === member.memberId,
        isOnScreen: mountedRef.current,
      }
    },
    [member, mountedRef, mutateAsync, queryClient],
  )

  const subscribe = useCallback(
    (onChange: () => void) => queryClient.getMutationCache().subscribe(notifyManager.batchCalls(onChange)),
    [queryClient],
  )
  // 배열은 읽을 때마다 새것이라 바뀌었는지를 글자로 비교한다.
  const sending = useSyncExternalStore(subscribe, () => JSON.stringify(sendingRefundIds(queryClient, member)))

  return {
    retry,
    /** 그 환불이 답을 기다리고 있는지 */
    isSending: (refundId: number) => (JSON.parse(sending) as number[]).includes(refundId),
    /** 보고 있는 목록의 받은 값을 비우고 불러오는 중부터 다시 조회한다. */
    reloadList: () => void queryClient.resetQueries({ queryKey: listQueryKey(member) }),
  }
}
