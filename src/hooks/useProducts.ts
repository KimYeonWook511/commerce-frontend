import { useQuery } from '@tanstack/react-query'
import { type Product } from '../api/products'
import { MOCK_PRODUCTS } from '../mocks/products'

function filterAndSort(category?: string, sort?: string): Product[] {
  let result = category ? MOCK_PRODUCTS.filter((p) => p.category === category) : [...MOCK_PRODUCTS]

  if (sort === 'price_asc') {
    result = result.sort((a, b) => a.price - b.price)
  } else if (sort === 'price_desc') {
    result = result.sort((a, b) => b.price - a.price)
  }

  return result
}

export function useProducts(category?: string, sort?: string) {
  return useQuery({
    queryKey: ['products', category, sort],
    queryFn: () => filterAndSort(category, sort),
  })
}

export function useProduct(productId: number) {
  return useQuery({
    queryKey: ['product', productId],
    queryFn: () => {
      const product = MOCK_PRODUCTS.find((p) => p.productId === productId)
      if (!product) throw new Error('상품을 찾을 수 없습니다')
      return product
    },
  })
}
