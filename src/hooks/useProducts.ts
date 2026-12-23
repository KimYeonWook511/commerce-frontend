import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ProductQueryError,
  getProduct,
  getProducts,
  type ProductConditions,
  type ProductDetail,
  type ProductQueryFailure,
} from '../api/products'
import { logError } from '../logError'

const RETRY_LIMIT = 3
const RETRY_DELAY_MS = 3_000

const failureOf = (error: Error): ProductQueryFailure =>
  error instanceof ProductQueryError ? error.failure : { kind: 'other' }

/**
 * `failed`만 3초 간격으로 3번 다시 부르고, 오프라인이어도 미루지 않는다.
 * `other`는 오류 화면으로 바뀌지 않는 화면에서도 남도록 여기서 console에 남긴다.
 */
const serverQuery = <T>(send: () => Promise<T>) => ({
  queryFn: async () => {
    try {
      return await send()
    } catch (error) {
      if (failureOf(error as Error).kind === 'other') logError(error)
      throw error
    }
  },
  retry: (failureCount: number, error: Error) => failureCount < RETRY_LIMIT && failureOf(error).kind === 'failed',
  retryDelay: RETRY_DELAY_MS,
  networkMode: 'always' as const,
})

/** 조건이 바뀌면 key가 달라져 앞 조건의 늦은 응답은 쓰이지 않는다. */
export function useProducts(conditions: ProductConditions) {
  const queryClient = useQueryClient()
  const queryKey = ['products', conditions]
  const query = useQuery({ queryKey, ...serverQuery(() => getProducts(conditions)) })

  return {
    ...query,
    /** 다시 조회한 것이 실패하면 앞서 받은 `data`가 있어도 실패다. */
    failure: query.error && failureOf(query.error),
    /** 받은 값을 비우고 불러오는 중부터 다시 조회한다. */
    reload: () => void queryClient.resetQueries({ queryKey, exact: true }),
  }
}

/** 상품 하나를 조회하는 화면과 여러 상품을 조회하는 화면이 cache를 함께 쓴다. */
const productQuery = (productId: number) => ({
  queryKey: ['product', productId],
  ...serverQuery(() => getProduct(productId)),
})

const NOT_FOUND: ProductQueryFailure = { kind: 'notFound' }

/** `productId`가 `NaN`이면 보내지 않고 없는 상품으로 본다. */
export function useProduct(productId: number) {
  const queryClient = useQueryClient()
  const options = productQuery(productId)
  const isProductId = !Number.isNaN(productId)
  const query = useQuery({ ...options, enabled: isProductId })

  return {
    ...query,
    /** 다시 조회한 것이 실패하면 앞서 받은 `data`가 있어도 실패다. */
    failure: isProductId ? query.error && failureOf(query.error) : NOT_FOUND,
    /** 받은 값을 비우고 불러오는 중부터 다시 조회한다. */
    reload: () => void queryClient.resetQueries({ queryKey: options.queryKey, exact: true }),
  }
}

/** 여러 상품을 상품마다 조회한다. */
export function useProductsByIds(productIds: number[]) {
  const queries = useQueries({ queries: productIds.map(productQuery) })
  const loaded = queries.map((query) => query.data)
  const errorOf = (kind: ProductQueryFailure['kind']) =>
    queries.find((query) => query.error && failureOf(query.error).kind === kind)?.error ?? null

  return {
    /** `productIds`의 순서대로다. 하나라도 받지 못했으면 `undefined`다 */
    products: loaded.every((product): product is ProductDetail => product !== undefined) ? loaded : undefined,
    isPending: queries.some((query) => query.isPending),
    /** 다시 조회하는 중이어도 `true`다. */
    isFetching: queries.some((query) => query.isFetching),
    /** 다시 조회한 것이 실패하면 앞서 받은 `products`가 있어도 실패다. */
    isError: queries.some((query) => query.isError),
    /** 하나라도 없거나 구매자에게 보이지 않는 상품이다. */
    isNotFound: errorOf('notFound') !== null,
    /** 계약에 없는 응답을 받은 상품의 오류다. 그런 상품이 없으면 `null`이다. */
    otherError: errorOf('other'),
    /** 받은 값을 두고 상품을 모두 다시 조회한다. */
    refetch: async () => {
      await Promise.all(queries.map((query) => query.refetch()))
    },
  }
}
