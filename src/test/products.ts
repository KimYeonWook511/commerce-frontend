import type { InProgressOrderItem } from '../api/orders'
import type { ProductDetail, ProductSummary } from '../api/products'
import { findMockProduct } from '../mocks/products'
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

export const detailOf = (productId: number, change: Partial<ProductDetail> = {}): ProductDetail => ({
  ...summaryOf(productId),
  description: `상품 ${productId}의 설명`,
  stockQuantity: 10,
  ...change,
})

/** 상세의 성공 응답이다. */
export const productDetailAnswer = (product: unknown): Answer => ({
  status: 200,
  body: { code: 'SUCCESS', message: '성공', data: product },
})

export const PRODUCT_NOT_FOUND: Answer = {
  status: 404,
  body: { code: 'PRODUCT_NOT_FOUND', message: '상품을 찾을 수 없습니다', data: null },
}

/** mock 상품의 지금 상태를 상세의 응답으로 바꾼다. 재고 정보가 없는 상품은 재고 0으로 본다. */
export const mockProductAnswer = (productId: number): Answer => {
  const product = findMockProduct(productId)
  if (!product || product.deleted || !['ON_SALE', 'SOLD_OUT'].includes(product.status)) return PRODUCT_NOT_FOUND
  const { name, price, imageUrl, description, status, stockQuantity = 0 } = product
  const soldOut = status === 'SOLD_OUT' || stockQuantity === 0
  return productDetailAnswer({ productId, name, price, imageUrl, soldOut, description, stockQuantity })
}

/** 주문서와 장바구니가 쓰는 mock 상품을 상세의 조회에도 답한다. */
export const answerMockProducts = (...productIds: number[]) => {
  for (const productId of productIds) handleWith(`/products/${productId}`, async () => mockProductAnswer(productId))
}

/** 지금의 상품 이름과 가격으로 만든 주문 품목이다. */
export const orderLineOf = (productId: number, quantity: number): InProgressOrderItem => {
  const product = findMockProduct(productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  return { productId, productName: product.name, unitPrice: product.price, quantity }
}
