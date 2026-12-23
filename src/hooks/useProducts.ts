import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { isNotFoundResponse } from '../api/errors'
import {
  ProductQueryError,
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

const productQuery = (productId: number) => ({
  queryKey: ['product', productId],
  queryFn: () => getMockProduct(productId),
})

/** 재고 정보가 없으면 재고 0으로 본다. */
const looksSoldOut = ({ status, stockQuantity }: Product) => status === 'SOLD_OUT' || (stockQuantity ?? 0) === 0

export function useProduct(productId: number) {
  const query = useQuery(productQuery(productId))

  return {
    ...query,
    /** 없거나 구매자에게 보이지 않는 상품이다. 그 밖의 실패는 불러오지 못한 것이다. */
    isNotFound: isNotFoundResponse(query.error),
    /** 품절로 보이는 상품이다. 아직 받지 못했으면 `false`다. */
    isSoldOut: query.data !== undefined && looksSoldOut(query.data),
  }
}

/** 여러 상품을 상품마다 `useProduct`와 같은 cache로 조회한다. */
export function useProductsByIds(productIds: number[]) {
  const queries = useQueries({ queries: productIds.map(productQuery) })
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
