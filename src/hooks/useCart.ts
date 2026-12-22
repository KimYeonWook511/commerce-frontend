import { useCallback, useEffect, useSyncExternalStore } from 'react'
import {
  matchQuery,
  notifyManager,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import {
  CartError,
  classifyCartChangeError,
  classifyCartQueryError,
  parseCart,
  parseCartItemChange,
  parseCartItemCount,
  type Cart,
  type CartChangeKind,
  type CartItemAddRequest,
  type CartItemCount,
  type CartRejectionCode,
} from '../api/cart'
import { MalformedResponseError } from '../api/errors'
import { logError } from '../logError'
import { addMockCartItem, changeMockCartItemQuantity, getMockCart, removeMockCartItems } from '../mocks/cart'
import { useAuthStore } from '../store/authStore'

const RETRY_LIMIT = 3
const RETRY_DELAY_MS = 3_000

/** 회원이 바뀌면 key가 달라져 앞 회원의 장바구니를 읽지 않는다. */
export const cartQueryKey = (email: string | null) => ['cart', email] as const

/** 바꾼 요청의 응답에 실린 장바구니 상품 수다. 다음 조회 결과를 받을 때까지만 둔다. */
const respondedItemCountKey = (email: string | null) => ['cartRespondedItemCount', email] as const

const cartChangeKey = (email: string | null) => ['cartChange', email] as const

const useMemberEmail = () => useAuthStore((state) => state.user?.email ?? null)

/** 로그인하지 않은 호출은 서버처럼 로그인 필요 응답으로 거절한다. */
const signedIn = (email: string | null): string => {
  if (email === null) throw new CartError('UNAUTHORIZED')
  return email
}

/**
 * 헤더와 화면이 같은 cache를 쓴다. 조회 실패만 3초 간격으로 3번 다시 부르고, 오프라인이어도 미루지 않는다.
 * 그 밖의 응답은 오류 화면으로 바뀌지 않는 화면에서도 남도록 여기서 console에 남긴다.
 */
export function useCart() {
  const email = useMemberEmail()

  const query = useQuery({
    queryKey: cartQueryKey(email),
    queryFn: async () => {
      try {
        const cart = parseCart(await getMockCart(signedIn(email)))
        if (!cart) throw new MalformedResponseError()
        return cart
      } catch (error) {
        if (classifyCartQueryError(error).kind === 'other') logError(error)
        throw error
      }
    },
    enabled: email !== null,
    retry: (failureCount, error) => failureCount < RETRY_LIMIT && classifyCartQueryError(error).kind === 'failed',
    retryDelay: RETRY_DELAY_MS,
    networkMode: 'always',
  })

  return { ...query, failure: query.error && classifyCartQueryError(query.error) }
}

/** 헤더에 보일 장바구니 상품 수다. 로그인하지 않았거나 받은 수가 없으면 `undefined`다. */
export function useCartItemCount(): number | undefined {
  const email = useMemberEmail()
  const queryClient = useQueryClient()
  const { data: cart } = useCart()
  const { data: responded } = useQuery<number | null>({ queryKey: respondedItemCountKey(email), queryFn: skipToken })

  // 조회 결과가 앞과 같으면 화면에는 바뀐 것이 없으므로, 새 결과를 받은 것을 cache에서 직접 듣는다.
  useEffect(() => {
    const cartFilter = { queryKey: cartQueryKey(email), exact: true }
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success' || !matchQuery(cartFilter, event.query)) return
      const key = respondedItemCountKey(email)
      if (typeof queryClient.getQueryData(key) === 'number') queryClient.setQueryData(key, null)
    })
  }, [email, queryClient])

  return responded ?? cart?.itemCount
}

export type CartChangeResponse<R extends CartChangeKind> =
  | { kind: 'succeeded'; itemCount: number }
  | { kind: 'rejected'; code: CartRejectionCode<R> }
  | { kind: 'unauthorized' }
  | { kind: 'unknown' }

/** 앞서 보낸 요청이 남아 있을 때 부른 것은 보내지 않고 `notSent`로 끝난다. */
export type CartChangeOutcome<R extends CartChangeKind> = { kind: 'notSent' } | CartChangeResponse<R>

const responseOf = async <R extends CartChangeKind>(
  request: R,
  send: () => Promise<CartItemCount>,
): Promise<CartChangeResponse<R>> => {
  try {
    const { itemCount } = await send()
    return { kind: 'succeeded', itemCount }
  } catch (error) {
    const failure = classifyCartChangeError(request, error)
    if (failure.kind !== 'unknown') return failure
    if (failure.outsideContract) logError(error)
    return { kind: 'unknown' }
  }
}

/**
 * 요청보다 먼저 나간 조회의 답이 바뀐 수를 덮지 않도록 버리고 새로 조회한다. 조회가 끝나야 끝난다.
 * `onRefetching`은 새 조회를 시작하면 끝나기를 기다리지 않고 부른다.
 */
const refreshCart = async (
  queryClient: QueryClient,
  email: string | null,
  response: CartChangeResponse<CartChangeKind>,
  onRefetching?: () => void,
) => {
  const filter = { queryKey: cartQueryKey(email), exact: true }
  await queryClient.cancelQueries(filter)
  if (response.kind === 'succeeded') queryClient.setQueryData(respondedItemCountKey(email), response.itemCount)
  const refetched = queryClient.invalidateQueries(filter)
  onRefetching?.()
  await refetched
}

interface CartChangeVariables<R extends CartChangeKind, V> {
  /** 보낸 때의 회원 */
  sender: string | null
  input: V
  /** 다시 조회를 기다리지 않고 응답을 먼저 알린다 */
  onResponse?: (response: CartChangeResponse<R>) => void
}

/**
 * 장바구니를 바꾸는 요청을 보낸다. 저절로 다시 보내지 않고 오프라인이어도 미루지 않는다.
 * 이어서 하는 조회까지 끝나야 끝난 것이고, 그 전에는 이 탭의 어느 화면에서도 같은 회원의 요청을 새로 보내지 않는다.
 */
function useCartChange<R extends CartChangeKind, V>(
  request: R,
  send: (email: string, input: V) => Promise<CartItemCount>,
) {
  const email = useMemberEmail()
  const queryClient = useQueryClient()

  const { mutateAsync } = useMutation({
    mutationKey: cartChangeKey(email),
    mutationFn: async ({ sender, input, onResponse }: CartChangeVariables<R, V>) => {
      const response = await responseOf(request, async () => send(signedIn(sender), input))
      await refreshCart(queryClient, sender, response, () => onResponse?.(response))
      return response
    },
    retry: false,
    networkMode: 'always',
  })

  return async (input: V, onResponse?: CartChangeVariables<R, V>['onResponse']): Promise<CartChangeOutcome<R>> => {
    // 렌더된 값은 버튼이 막히기 전의 두 번째 누름을 막지 못한다.
    if (hasPendingChange(queryClient, email)) return { kind: 'notSent' }
    return mutateAsync({ sender: email, input, onResponse })
  }
}

const hasPendingChange = (queryClient: QueryClient, email: string | null) =>
  queryClient.isMutating({ mutationKey: cartChangeKey(email), exact: true }) > 0

/** 지금 회원이 이 탭에서 보낸, 장바구니를 바꾸는 요청이 남아 있는지다. 다른 화면에서 보낸 것도 센다. */
export function useIsCartChanging(): boolean {
  const email = useMemberEmail()
  const queryClient = useQueryClient()
  const subscribe = useCallback(
    (onChange: () => void) => queryClient.getMutationCache().subscribe(notifyManager.batchCalls(onChange)),
    [queryClient],
  )
  return useSyncExternalStore(subscribe, () => hasPendingChange(queryClient, email))
}

export interface CartAddResult {
  outcome: CartChangeOutcome<'add'>
  /** 다시 조회한 장바구니에 든 그 상품의 수량이다. 보내지 않았거나 다시 조회가 실패했으면 `undefined`다 */
  refetchedQuantity: number | undefined
}

/** 담기의 결과는 `onResponse`로 먼저 알리고, 돌려주는 값은 이어서 하는 조회까지 끝나야 받는다. */
export function useAddCartItem() {
  const email = useMemberEmail()
  const queryClient = useQueryClient()
  const add = useCartChange('add', async (sender, item: CartItemAddRequest) => {
    const change = parseCartItemChange(await addMockCartItem(sender, item), item.productId)
    if (!change) throw new MalformedResponseError()
    return change
  })

  return async (
    item: CartItemAddRequest,
    onResponse: (response: CartChangeResponse<'add'>) => void,
  ): Promise<CartAddResult> => {
    const outcome = await add(item, onResponse)
    const cart = queryClient.getQueryState<Cart>(cartQueryKey(email))
    // 다시 조회하지 못했으면 앞서 받은 장바구니가 남아 있어도 쓰지 않는다.
    if (outcome.kind === 'notSent' || cart?.status !== 'success' || cart.isInvalidated) {
      return { outcome, refetchedQuantity: undefined }
    }
    const line = cart.data?.items.find(({ productId }) => productId === item.productId)
    return { outcome, refetchedQuantity: line?.quantity ?? 0 }
  }
}

export interface CartQuantityChange {
  productId: number
  /** 바꿀 수량 */
  quantity: number
}

export function useChangeCartItemQuantity() {
  return useCartChange('changeQuantity', async (email, { productId, quantity }: CartQuantityChange) => {
    const change = parseCartItemChange(await changeMockCartItemQuantity(email, productId, { quantity }), productId)
    if (!change) throw new MalformedResponseError()
    return change
  })
}

export function useRemoveCartItems() {
  return useCartChange('remove', async (email, productIds: readonly number[]) => {
    const count = parseCartItemCount(await removeMockCartItems(email, productIds))
    if (!count) throw new MalformedResponseError()
    return count
  })
}
