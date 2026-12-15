import { useQueries, useQuery } from '@tanstack/react-query'
import { isNotFoundResponse } from '../api/errors'
import { type Product } from '../api/products'
import { getMockProduct, getMockProducts } from '../mocks/products'

function filterAndSort(category?: string, sort?: string): Product[] {
  const all = getMockProducts()
  const result = category ? all.filter((p) => p.category === category) : all

  if (sort === 'price_asc') result.sort((a, b) => a.price - b.price)
  else if (sort === 'price_desc') result.sort((a, b) => b.price - a.price)

  return result
}

export function useProducts(category?: string, sort?: string) {
  return useQuery({
    queryKey: ['products', category, sort],
    queryFn: () => filterAndSort(category, sort),
  })
}

const productQuery = (productId: number) => ({
  queryKey: ['product', productId],
  queryFn: () => getMockProduct(productId),
})

export function useProduct(productId: number) {
  const query = useQuery(productQuery(productId))

  return {
    ...query,
    /** 없거나 구매자에게 보이지 않는 상품이다. 그 밖의 실패는 불러오지 못한 것이다. */
    isNotFound: isNotFoundResponse(query.error),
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
