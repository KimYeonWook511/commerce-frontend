import type { ProductSummary } from '../api/products'
import { handleWith, type Answer } from './authServer'

export const summaryOf = (productId: number, change: Partial<ProductSummary> = {}): ProductSummary => ({
  productId,
  name: `상품 ${productId}`,
  price: productId * 1_000,
  imageUrl: `https://example.com/${productId}.jpg`,
  soldOut: false,
  ...change,
})

/** 목록의 성공 응답이다. 개수를 주지 않으면 `products`가 전부인 한 페이지다. */
export const productListAnswer = (
  products: unknown[],
  { totalCount = products.length, totalPages = Math.ceil(totalCount / 20) } = {},
): Answer => ({
  status: 200,
  body: { code: 'SUCCESS', message: '성공', data: { totalCount, totalPages, products } },
})

/** 상품 목록에 상품 하나로 답한다. 목록을 지나가기만 하는 테스트가 먼저 부른다. */
export const answerProductList = () => handleWith('/products', async () => productListAnswer([summaryOf(1)]))
