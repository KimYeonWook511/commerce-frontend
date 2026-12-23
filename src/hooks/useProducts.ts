import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { isNotFoundResponse } from '../api/errors'
import {
  ProductQueryError,
  getProduct,
  getProducts,
  type ProductConditions,
  type ProductQueryFailure,
} from '../api/products'
import { logError } from '../logError'
import { getMockProduct, type Product } from '../mocks/products'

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

const NOT_FOUND: ProductQueryFailure = { kind: 'notFound' }

/** `productId`가 `NaN`이면 보내지 않고 없는 상품으로 본다. */
export function useProduct(productId: number) {
  const queryClient = useQueryClient()
  const queryKey = ['product', productId]
  const isProductId = !Number.isNaN(productId)
  const query = useQuery({ queryKey, ...serverQuery(() => getProduct(productId)), enabled: isProductId })

  return {
    ...query,
    /** 다시 조회한 것이 실패하면 앞서 받은 `data`가 있어도 실패다. */
    failure: isProductId ? query.error && failureOf(query.error) : NOT_FOUND,
    /** 받은 값을 비우고 불러오는 중부터 다시 조회한다. */
    reload: () => void queryClient.resetQueries({ queryKey, exact: true }),
  }
}

/** 상품 상세가 받는 서버의 상품과 모양이 달라 cache를 나눈다. */
const mockProductQuery = (productId: number) => ({
  queryKey: ['mockProduct', productId],
  queryFn: () => getMockProduct(productId),
})

/** 여러 상품을 상품마다 조회한다. */
export function useProductsByIds(productIds: number[]) {
  const queries = useQueries({ queries: productIds.map(mockProductQuery) })
  const loaded = queries.map((query) => query.data)

  return {
    /** `productIds`의 순서대로다. 하나라도 받지 못했으면 `undefined`다 */
    products: loaded.every((product): product is Product => product !== undefined) ? loaded : undefined,
    isPending: queries.some((query) => query.isPending),
    isError: queries.some((query) => query.isError),
    /** 하나라도 없거나 구매자에게 보이지 않는 상품이다. */
    isNotFound: queries.some((query) => isNotFoundResponse(query.error)),
    refetch: async () => {
      await Promise.all(queries.map((query) => query.refetch()))
    },
  }
}
