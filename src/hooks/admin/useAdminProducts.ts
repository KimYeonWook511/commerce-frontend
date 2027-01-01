import { useCallback, useRef } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  classifyAdminProductChangeError,
  classifyAdminProductQueryError,
  createAdminProduct,
  deleteAdminProduct,
  getAdminProduct,
  getAdminProducts,
  updateAdminProduct,
  type AdminProduct,
  type AdminProductChangeFailure,
  type AdminProductChangeKind,
  type AdminProductInput,
  type AdminProductQueryFailure,
  type AdminProductQueryKind,
} from '../../api/admin/products'
import type { Member } from '../../api/auth'
import { LoginError } from '../../api/client'
import { RequestAbandonedError } from '../../api/errors'
import type { ProductConditions } from '../../api/products'
import { logError } from '../../logError'
import { useAuthStore } from '../../store/authStore'
import { useMountedRef } from '../useMountedRef'

const RETRY_LIMIT = 3
const RETRY_DELAY_MS = 3_000
/** 멈췄던 요청이 늦게 나가 그사이 고친 값을 덮지 않도록, 누른 지 이만큼 지나면 보내지 않는다. */
const CHANGE_SEND_LIMIT_MS = 60_000

const useMember = () => useAuthStore((state) => state.user)

/** 목록을 새로 조회할 때 고치던 상세까지 다시 조회하지 않도록 목록과 상세의 key를 나눈다. */
const listQueryKey = (member: Member | null) => ['adminProducts', member?.email ?? null, 'list'] as const
const detailQueryKey = (member: Member | null, productId: number) =>
  ['adminProducts', member?.email ?? null, 'detail', productId] as const

/** 먼저 나간 목록 조회를 버리고 보고 있는 목록을 새로 조회한다. 새 조회를 시작하면 끝난다. */
export const refreshAdminProductList = async (queryClient: QueryClient, member: Member | null) => {
  const queryKey = listQueryKey(member)
  // 먼저 나간 조회를 버리지 않으면 새 조회가 거기에 합쳐져 바뀌기 전의 목록이 보인다.
  await queryClient.cancelQueries({ queryKey })
  void queryClient.invalidateQueries({ queryKey })
}

/** 로그인하지 않았으면 서버로 보내지 않는다. */
const signedInId = (member: Member | null): number => {
  if (member === null) throw new LoginError('ended')
  return member.memberId
}

/**
 * `failed`만 3초 간격으로 3번 다시 부르고, 오프라인이어도 미루지 않는다.
 * 로그인 오류는 재발급을 다시 보내 보거나 재발급한 뒤의 결과라 다시 부르지 않는다.
 */
const serverQuery = <T>(request: AdminProductQueryKind, member: Member | null, send: (memberId: number) => Promise<T>) => ({
  queryFn: async () => {
    try {
      return await send(signedInId(member))
    } catch (error) {
      if (classifyAdminProductQueryError(request, error).kind === 'other') logError(error)
      throw error
    }
  },
  retry: (failureCount: number, error: Error) =>
    failureCount < RETRY_LIMIT &&
    !(error instanceof LoginError) &&
    classifyAdminProductQueryError(request, error).kind === 'failed',
  retryDelay: RETRY_DELAY_MS,
  networkMode: 'always' as const,
})

/** 조건이 바뀌면 key가 달라져 앞 조건의 늦은 응답은 쓰이지 않는다. */
export function useAdminProducts(conditions: ProductConditions) {
  const queryClient = useQueryClient()
  const member = useMember()
  const queryKey = [...listQueryKey(member), conditions]
  const query = useQuery({
    queryKey,
    enabled: member !== null,
    ...serverQuery('list', member, (memberId) => getAdminProducts(memberId, conditions)),
  })

  return {
    ...query,
    /** 다시 조회한 것이 실패하면 앞서 받은 `data`가 있어도 실패다. */
    failure: query.error && classifyAdminProductQueryError('list', query.error),
    /** 받은 값을 비우고 불러오는 중부터 다시 조회한다. */
    reload: () => void queryClient.resetQueries({ queryKey, exact: true }),
  }
}

const NOT_FOUND: AdminProductQueryFailure = { kind: 'notFound' }

/**
 * `productId`가 `NaN`이면 보내지 않고 없는 상품으로 본다.
 * 고치던 값이 사라지지 않도록 탭으로 돌아오거나 인터넷이 이어져도 다시 조회하지 않는다.
 */
export function useAdminProduct(productId: number) {
  const queryClient = useQueryClient()
  const member = useMember()
  const queryKey = detailQueryKey(member, productId)
  const isProductId = !Number.isNaN(productId)
  const query = useQuery({
    queryKey,
    enabled: member !== null && isProductId,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    ...serverQuery('detail', member, (memberId) => getAdminProduct(memberId, productId)),
  })

  return {
    ...query,
    /** 다시 조회한 것이 실패하면 앞서 받은 `data`가 있어도 실패다. */
    failure: isProductId ? query.error && classifyAdminProductQueryError('detail', query.error) : NOT_FOUND,
    /** 받은 값을 비우고 불러오는 중부터 다시 조회한다. */
    reload: () => void queryClient.resetQueries({ queryKey, exact: true }),
  }
}

/** 목록의 받은 값을 비우고 불러오는 중부터 다시 조회하는 함수를 돌려준다. */
export function useRefreshAdminProducts() {
  const queryClient = useQueryClient()
  const member = useMember()

  return useCallback(() => void queryClient.resetQueries({ queryKey: listQueryKey(member) }), [member, queryClient])
}

/** 변경의 결과다. 보내는 중에 부른 것은 보내지 않고 `notSent`로 끝난다. */
type ChangeOutcome<Success> =
  | { kind: 'notSent' }
  | ((Success | AdminProductChangeFailure) & {
      /** 보낸 회원이 지금도 로그인해 있는지다. 로그아웃했거나 다른 회원이면 화면이 결과를 알리지 않는다 */
      bySignedInMember: boolean
      /** 보낸 화면이 아직 떠 있는지다 */
      isOnScreen: boolean
    })

/** 등록과 수정의 결과다. `product`는 서버가 돌려준 상품이다. */
export type AdminProductSaveOutcome = ChangeOutcome<{ kind: 'succeeded'; product: AdminProduct }>
export type AdminProductDeleteOutcome = ChangeOutcome<{ kind: 'succeeded' }>

type SendChange<Success> = (memberId: number, options: { isWanted: () => boolean }) => Promise<Success>

/**
 * 한 번에 한 변경만 보내고, 끝나면 결과와 상관없이 보고 있는 목록을 새로 조회한다. 오프라인이어도 미루지 않는다.
 * 수정과 삭제는 결과를 모르면 3초 간격으로 최대 3번 다시 보낸다. 등록은 다시 보내면 상품이 둘 생길 수 있어 다시 보내지 않는다.
 * 로그인이 이어지지 않아 실패한 것은 다시 보내지 않는다.
 * 누른 지 1분이 지나면 어떤 요청도 보내지 않고, 화면이 사라지면 남은 재시도만 보내지 않는다.
 */
function useAdminProductChange<Success extends { kind: 'succeeded' }>(request: AdminProductChangeKind) {
  const queryClient = useQueryClient()
  const member = useMember()
  const mountedRef = useMountedRef()
  const sendingRef = useRef(false)
  /** 지금 보내는 변경의 버튼을 누른 시각(밀리초) */
  const pressedAtRef = useRef(0)

  const { mutateAsync, isPending } = useMutation({
    // 기다리는 동안 화면이 다시 그려져도 누른 때의 상품과 회원으로 보내도록, 보낼 것을 변수로 받는다.
    mutationFn: (attempt: () => Promise<Success>) => attempt(),
    retry: (failureCount, error) =>
      request !== 'create' &&
      mountedRef.current &&
      Date.now() - pressedAtRef.current < CHANGE_SEND_LIMIT_MS &&
      failureCount < RETRY_LIMIT &&
      !(error instanceof LoginError) &&
      classifyAdminProductChangeError(request, error).kind === 'unknown',
    retryDelay: RETRY_DELAY_MS,
    networkMode: 'always',
  })

  const change = useCallback(
    async (send: SendChange<Success>): Promise<ChangeOutcome<Success>> => {
      // 렌더된 값은 응답 전에 다시 부른 것을 막지 못한다.
      if (sendingRef.current) return { kind: 'notSent' }
      sendingRef.current = true
      const pressedAt = Date.now()
      pressedAtRef.current = pressedAt
      const isWanted = () => Date.now() - pressedAt < CHANGE_SEND_LIMIT_MS
      let isResending = false

      const attempt = async () => {
        // 탭이 가려져 멈췄던 재시도가 늦게 이어졌으면 재발급도 하지 않고 끝낸다.
        if (!isWanted() || (isResending && !mountedRef.current)) throw new RequestAbandonedError()
        isResending = true
        try {
          return await send(signedInId(member), { isWanted })
        } catch (error) {
          const failure = classifyAdminProductChangeError(request, error)
          if (failure.kind === 'unknown' && failure.outsideContract) logError(error)
          throw error
        }
      }

      let result: Success | AdminProductChangeFailure
      try {
        result = await mutateAsync(attempt)
      } catch (error) {
        result = classifyAdminProductChangeError(request, error)
      }
      await refreshAdminProductList(queryClient, member)
      sendingRef.current = false
      return {
        ...result,
        bySignedInMember: member !== null && useAuthStore.getState().user?.memberId === member.memberId,
        isOnScreen: mountedRef.current,
      }
    },
    [member, mountedRef, mutateAsync, queryClient, request],
  )

  return { change, isSending: isPending }
}

export function useCreateAdminProduct() {
  const { change, isSending } = useAdminProductChange<{ kind: 'succeeded'; product: AdminProduct }>('create')

  const create = useCallback(
    (input: AdminProductInput): Promise<AdminProductSaveOutcome> =>
      change(async (memberId, options) => ({
        kind: 'succeeded',
        product: await createAdminProduct(memberId, input, options),
      })),
    [change],
  )

  return { create, isSending }
}

/** 화면을 떠난 뒤 온 응답은 그사이 다시 연 상세의 값을 바꾸지 않는다. */
export function useUpdateAdminProduct(productId: number) {
  const queryClient = useQueryClient()
  const member = useMember()
  const { change, isSending } = useAdminProductChange<{ kind: 'succeeded'; product: AdminProduct }>('update')

  const update = useCallback(
    async (input: AdminProductInput): Promise<AdminProductSaveOutcome> => {
      const outcome = await change(async (memberId, options) => ({
        kind: 'succeeded',
        product: await updateAdminProduct(memberId, productId, input, options),
      }))
      if (outcome.kind === 'succeeded' && outcome.isOnScreen) {
        queryClient.setQueryData(detailQueryKey(member, productId), outcome.product)
      }
      return outcome
    },
    [change, member, productId, queryClient],
  )

  return { update, isSending }
}

/** 삭제에 성공해도 상세를 다시 조회하지 않아, 화면이 목록으로 가기 전에 찾을 수 없다는 안내가 스치지 않는다. */
export function useDeleteAdminProduct(productId: number) {
  const { change, isSending } = useAdminProductChange<{ kind: 'succeeded' }>('delete')

  const remove = useCallback(
    (): Promise<AdminProductDeleteOutcome> =>
      change(async (memberId, options) => {
        await deleteAdminProduct(memberId, productId, options)
        return { kind: 'succeeded' }
      }),
    [change, productId],
  )

  return { remove, isSending }
}
