import { useCallback, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { v4 as uuidv4 } from 'uuid'
import {
  changeAdminStock,
  classifyAdminStockChangeError,
  classifyAdminStockQueryError,
  getAdminStock,
  getAdminStockHistories,
  type AdminStockChange,
  type AdminStockChangeFailure,
  type AdminStockChangeResult,
} from '../../api/admin/stocks'
import type { Member } from '../../api/auth'
import { LoginError } from '../../api/client'
import { logError } from '../../logError'
import { useAuthStore } from '../../store/authStore'
import { useMountedRef } from '../useMountedRef'
import { refreshAdminProductList } from './useAdminProducts'

const RETRY_LIMIT = 3
const RETRY_DELAY_MS = 3_000
/** 멈췄던 요청이 늦게 나가 그사이 다시 넣은 재고에 더해지지 않도록, 확인한 지 이만큼 지나면 보내지 않는다. */
const CHANGE_SEND_LIMIT_MS = 60_000

const useMember = () => useAuthStore((state) => state.user)

const stockQueryKey = (member: Member | null, productId: number) =>
  ['adminStock', member?.email ?? null, productId] as const

/** 로그인하지 않았으면 서버로 보내지 않는다. */
const signedInId = (member: Member | null): number => {
  if (member === null) throw new LoginError('ended')
  return member.memberId
}

/**
 * `failed`만 3초 간격으로 3번 다시 부르고, 오프라인이어도 미루지 않는다.
 * 로그인 오류는 재발급을 다시 보내 보거나 재발급한 뒤의 결과라 다시 부르지 않는다.
 */
const serverQuery = <T>(member: Member | null, productId: number, send: (memberId: number) => Promise<T>) => ({
  enabled: member !== null && !Number.isNaN(productId),
  queryFn: async () => {
    try {
      return await send(signedInId(member))
    } catch (error) {
      if (classifyAdminStockQueryError(error).kind === 'other') logError(error)
      throw error
    }
  },
  retry: (failureCount: number, error: Error) =>
    failureCount < RETRY_LIMIT &&
    !(error instanceof LoginError) &&
    classifyAdminStockQueryError(error).kind === 'failed',
  retryDelay: RETRY_DELAY_MS,
  networkMode: 'always' as const,
  // `networkMode`가 `always`면 적지 않았을 때 인터넷이 이어져도 다시 조회하지 않는다.
  refetchOnReconnect: true,
})

/** `productId`가 `NaN`이면 보내지 않는다. */
export function useAdminStock(productId: number) {
  const queryClient = useQueryClient()
  const member = useMember()
  const queryKey = [...stockQueryKey(member, productId), 'quantity']
  const query = useQuery({
    queryKey,
    ...serverQuery(member, productId, (memberId) => getAdminStock(memberId, productId)),
  })

  return {
    ...query,
    /** 다시 조회한 것이 실패하면 앞서 받은 `data`가 있어도 실패다. */
    failure: query.error && classifyAdminStockQueryError(query.error),
    /** 받은 값을 비우지 않고 다시 조회한다. */
    reload: () => void queryClient.invalidateQueries({ queryKey, exact: true }),
  }
}

/** `productId`가 `NaN`이면 보내지 않는다. 페이지를 넘기는 동안 앞 페이지를 `data`로 준다. */
export function useAdminStockHistories(productId: number, page: number) {
  const queryClient = useQueryClient()
  const member = useMember()
  const stockKey = stockQueryKey(member, productId)
  const queryKey = [...stockKey, 'histories', page]
  const query = useQuery({
    queryKey,
    // 다른 회원이나 다른 상품의 이력은 앞 페이지가 아니다.
    placeholderData: (previousData, previousQuery) =>
      stockKey.every((part, index) => part === previousQuery?.queryKey[index]) ? previousData : undefined,
    ...serverQuery(member, productId, (memberId) => getAdminStockHistories(memberId, productId, page)),
  })

  return {
    ...query,
    /** 다시 조회한 것이 실패하면 앞서 받은 `data`가 있어도 실패다. */
    failure: query.error && classifyAdminStockQueryError(query.error),
    /** 받은 값을 비우지 않고 다시 조회한다. */
    reload: () => void queryClient.invalidateQueries({ queryKey, exact: true }),
  }
}

/** 먼저 나간 재고·이력 조회를 버리고 보고 있는 것을 새로 조회하는 함수를 돌려준다. 새 조회를 시작하면 끝난다. */
export function useRefreshAdminStock(productId: number) {
  const queryClient = useQueryClient()
  const member = useMember()

  return useCallback(async () => {
    const queryKey = stockQueryKey(member, productId)
    // 먼저 나간 조회를 버리지 않으면 새 조회가 거기에 합쳐져 바뀌기 전의 재고가 보인다.
    await queryClient.cancelQueries({ queryKey })
    void queryClient.invalidateQueries({ queryKey })
  }, [member, productId, queryClient])
}

/** 재고 변경의 결과다. 같은 내용이 답을 기다리는 중에 부른 것은 보내지 않고 `notSent`로 끝난다. */
export type AdminStockChangeOutcome =
  | { kind: 'notSent' }
  | (({ kind: 'succeeded' } | AdminStockChangeFailure) & {
      /** 보낸 회원이 지금도 로그인해 있는지 */
      bySignedInMember: boolean
      /** 보낸 화면이 아직 떠 있는지 */
      isOnScreen: boolean
      /** 이번에 보내기 전에 같은 내용이 결과를 모르고 끝났고, 그 뒤 성공한 적이 없는지 */
      isEarlierUnknown: boolean
    })

/** 계약은 메모의 앞뒤에서 U+0020만 뗀다. `trim()`은 탭과 전각 공백까지 떼어 서버가 다르게 본 내용을 같다고 본다. */
export const withTrimmedMemo = (change: AdminStockChange): AdminStockChange => ({
  ...change,
  memo: change.memo?.replace(/^ +| +$/g, '') || undefined,
})

/** 같은 내용이면 같은 문자열이다. */
export const contentOf = (change: AdminStockChange): string => {
  const { direction, reason, quantity, memo } = withTrimmedMemo(change)
  return JSON.stringify([direction, reason, quantity, memo ?? null])
}

/**
 * 늘리기·줄이기를 보내고, 끝나면 결과와 상관없이 보고 있는 재고와 이력, 품절로 보이는지가 달라질 수 있는 상품 목록을 새로 조회한다.
 * 내용이 다르면 앞의 답을 기다리지 않고 보낸다. 결과를 몰라도 저절로 다시 보내지 않는다.
 * 확인한 지 1분이 지나면 보내지 않고, 화면을 떠난 것으로는 그만두지 않는다.
 */
export function useChangeAdminStock(productId: number) {
  const queryClient = useQueryClient()
  const member = useMember()
  const mountedRef = useMountedRef()
  const refresh = useRefreshAdminStock(productId)
  /**
   * 결과를 모르고 끝난 내용과 그 재고 멱등 키. 앞서 보낸 것이 반영됐을 수 있어, 성공할 때까지 거부를 받아도 지우지 않는다.
   * 관리자 상세를 다시 열면 쓰지 않는 키라 화면에만 둔다.
   */
  const unknownKeysRef = useRef(new Map<string, string>())
  /** 답을 기다리는 내용. 렌더된 값은 응답 전에 다시 부른 것을 막지 못해 ref에도 둔다. */
  const sendingRef = useRef<ReadonlySet<string>>(new Set())
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set())

  const { mutateAsync } = useMutation({
    // 기다리는 동안 화면이 다시 그려져도 확인한 때의 상품과 회원으로 보내도록, 보낼 것을 변수로 받는다.
    mutationFn: (send: () => Promise<AdminStockChangeResult>) => send(),
    networkMode: 'always',
  })

  const change = useCallback(
    async (requested: AdminStockChange): Promise<AdminStockChangeOutcome> => {
      const content = contentOf(requested)
      if (sendingRef.current.has(content)) return { kind: 'notSent' }
      const updateSending = (next: Set<string>) => {
        sendingRef.current = next
        setSending(next)
      }
      updateSending(new Set(sendingRef.current).add(content))

      const confirmedAt = Date.now()
      const isWanted = () => Date.now() - confirmedAt < CHANGE_SEND_LIMIT_MS
      const unknownKey = unknownKeysRef.current.get(content)
      const key = unknownKey ?? uuidv4()

      let result: { kind: 'succeeded' } | AdminStockChangeFailure
      try {
        await mutateAsync(async () =>
          changeAdminStock(signedInId(member), productId, withTrimmedMemo(requested), key, { isWanted }),
        )
        // 응답의 재고 수량은 지금 재고 수량과 다를 수 있어 쓰지 않는다.
        result = { kind: 'succeeded' }
        unknownKeysRef.current.delete(content)
      } catch (error) {
        result = classifyAdminStockChangeError(requested.direction, error)
        if (result.kind === 'unknown') {
          unknownKeysRef.current.set(content, key)
          if (result.outsideContract) logError(error)
        }
      }

      await Promise.all([refresh(), refreshAdminProductList(queryClient, member)])
      updateSending(new Set([...sendingRef.current].filter((other) => other !== content)))
      return {
        ...result,
        bySignedInMember: member !== null && useAuthStore.getState().user?.memberId === member.memberId,
        isOnScreen: mountedRef.current,
        isEarlierUnknown: unknownKey !== undefined,
      }
    },
    [member, mountedRef, mutateAsync, productId, queryClient, refresh],
  )

  /** 화면이 사라질 때도 부르도록 렌더된 값이 아니라 부른 때의 것을 준다. */
  const hasUnknown = useCallback(() => unknownKeysRef.current.size > 0, [])

  return {
    change,
    /** 같은 내용이 답을 기다리고 있는지 */
    isSending: (target: AdminStockChange) => sending.has(contentOf(target)),
    /** 결과를 모르고 끝났고 그 뒤 성공한 적이 없는 내용이 있는지 */
    hasUnknown,
  }
}
