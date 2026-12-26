import type { InProgressOrderItem } from '../api/orders'
import type { ProductDetail, ProductSummary } from '../api/products'
import { handleWith, type Answer } from './authServer'

interface Product {
  productId: number
  name: string
  price: number
  description: string
  status: string
  stockQuantity: number
  imageUrl: string
}

const INITIAL_PRODUCTS: readonly Product[] = [
  {
    productId: 1,
    name: '오버핏 코튼 티셔츠',
    price: 29000,
    description: '일상에서 편하게 입기 좋은 오버핏 코튼 티셔츠입니다. 부드러운 촉감의 100% 면 소재로 제작되었습니다.',
    status: 'ON_SALE',
    stockQuantity: 50,
    imageUrl: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=600&auto=format&fit=crop',
  },
  {
    productId: 2,
    name: '울 블렌드 크루넥 니트',
    price: 89000,
    description: '고급스러운 울 블렌드 소재의 크루넥 니트웨어입니다. 적당한 두께감으로 가을·겨울 모두 활용 가능합니다.',
    status: 'ON_SALE',
    stockQuantity: 30,
    imageUrl: 'https://images.unsplash.com/photo-1583743814966-8936f5b7be1a?w=600&auto=format&fit=crop',
  },
  {
    productId: 3,
    name: '와이드 데님 팬츠',
    price: 79000,
    description: '트렌디한 와이드 실루엣의 데님 팬츠입니다. 어떤 상의와도 잘 어울리는 베이직한 컬러입니다.',
    status: 'ON_SALE',
    stockQuantity: 40,
    imageUrl: 'https://images.unsplash.com/photo-1541099649105-f69ad21f3246?w=600&auto=format&fit=crop',
  },
  {
    productId: 4,
    name: '린넨 와이드 팬츠',
    price: 69000,
    description: '통기성이 우수한 린넨 소재의 와이드 팬츠입니다. 가볍고 시원하여 봄·여름에 최적화된 아이템입니다.',
    status: 'ON_SALE',
    stockQuantity: 35,
    imageUrl: 'https://images.unsplash.com/photo-1594938298603-c8148c4b5eea?w=600&auto=format&fit=crop',
  },
  {
    productId: 5,
    name: '오버핏 트렌치코트',
    price: 159000,
    description: '클래식한 디자인의 오버핏 트렌치코트입니다. 고급스러운 소재감과 세련된 실루엣이 특징입니다.',
    status: 'ON_SALE',
    stockQuantity: 20,
    imageUrl: 'https://images.unsplash.com/photo-1591047139829-d91aecb6caea?w=600&auto=format&fit=crop',
  },
  {
    productId: 8,
    name: '레더 첼시 부츠',
    price: 139000,
    description: '고급 인조 레더 소재의 첼시 부츠입니다. 탄탄한 품질과 클래식한 디자인으로 오래 신을 수 있는 아이템입니다.',
    status: 'ON_SALE',
    stockQuantity: 15,
    imageUrl: 'https://images.unsplash.com/photo-1608256246200-53e635b5b65f?w=600&auto=format&fit=crop',
  },
]

let products: Product[] = []

/** 상품을 처음 상태로 되돌린다. */
export const resetProducts = () => {
  products = INITIAL_PRODUCTS.map((product) => ({ ...product }))
}

resetProducts()

/** 상품을 더한다. 더한 상품은 처음 상태로 되돌리면 없어진다. */
export const addProduct = (product: Product) => {
  products.push({ ...product })
}

export const findProduct = (productId: number) => products.find((product) => product.productId === productId)

export const changeProduct = (
  productId: number,
  change: Partial<Pick<Product, 'price' | 'status' | 'stockQuantity'>>,
) => {
  const product = findProduct(productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  Object.assign(product, change)
}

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

/** 상품의 지금 상태를 상세의 응답으로 바꾼다. */
const productAnswer = (productId: number): Answer => {
  const product = findProduct(productId)
  if (!product || product.status === 'STOPPED') return PRODUCT_NOT_FOUND
  const { name, price, imageUrl, description, status, stockQuantity } = product
  const soldOut = status === 'SOLD_OUT' || stockQuantity === 0
  return productDetailAnswer({ productId, name, price, imageUrl, soldOut, description, stockQuantity })
}

/** 주문서와 장바구니가 쓰는 상품을 상세의 조회에도 답한다. */
export const answerProducts = (...productIds: number[]) => {
  for (const productId of productIds) handleWith(`/products/${productId}`, async () => productAnswer(productId))
}

/** 지금의 상품 이름과 가격으로 만든 주문 품목이다. */
export const orderLineOf = (productId: number, quantity: number): InProgressOrderItem => {
  const product = findProduct(productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  return { productId, productName: product.name, unitPrice: product.price, quantity }
}
