import { useQuery } from '@tanstack/react-query'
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

export function useProduct(productId: number) {
  const query = useQuery({
    queryKey: ['product', productId],
    queryFn: () => getMockProduct(productId),
  })

  return {
    ...query,
    /** 없거나 구매자에게 보이지 않는 상품이다. 그 밖의 실패는 불러오지 못한 것이다. */
    isNotFound: isNotFoundResponse(query.error),
  }
}
