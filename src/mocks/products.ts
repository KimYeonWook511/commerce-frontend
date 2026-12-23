import { AxiosError, AxiosHeaders } from 'axios'

export interface Product {
  productId: number
  name: string
  price: number
  description: string
  status: string
  stockQuantity?: number
  imageUrl: string
  category: '상의' | '하의' | '아우터' | '가방' | '신발'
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
    category: '상의',
  },
  {
    productId: 2,
    name: '울 블렌드 크루넥 니트',
    price: 89000,
    description: '고급스러운 울 블렌드 소재의 크루넥 니트웨어입니다. 적당한 두께감으로 가을·겨울 모두 활용 가능합니다.',
    status: 'ON_SALE',
    stockQuantity: 30,
    imageUrl: 'https://images.unsplash.com/photo-1583743814966-8936f5b7be1a?w=600&auto=format&fit=crop',
    category: '상의',
  },
  {
    productId: 3,
    name: '와이드 데님 팬츠',
    price: 79000,
    description: '트렌디한 와이드 실루엣의 데님 팬츠입니다. 어떤 상의와도 잘 어울리는 베이직한 컬러입니다.',
    status: 'ON_SALE',
    stockQuantity: 40,
    imageUrl: 'https://images.unsplash.com/photo-1541099649105-f69ad21f3246?w=600&auto=format&fit=crop',
    category: '하의',
  },
  {
    productId: 4,
    name: '린넨 와이드 팬츠',
    price: 69000,
    description: '통기성이 우수한 린넨 소재의 와이드 팬츠입니다. 가볍고 시원하여 봄·여름에 최적화된 아이템입니다.',
    status: 'ON_SALE',
    stockQuantity: 35,
    imageUrl: 'https://images.unsplash.com/photo-1594938298603-c8148c4b5eea?w=600&auto=format&fit=crop',
    category: '하의',
  },
  {
    productId: 5,
    name: '오버핏 트렌치코트',
    price: 159000,
    description: '클래식한 디자인의 오버핏 트렌치코트입니다. 고급스러운 소재감과 세련된 실루엣이 특징입니다.',
    status: 'ON_SALE',
    stockQuantity: 20,
    imageUrl: 'https://images.unsplash.com/photo-1591047139829-d91aecb6caea?w=600&auto=format&fit=crop',
    category: '아우터',
  },
  {
    productId: 6,
    name: '리사이클 나일론 숄더백',
    price: 119000,
    description: '친환경 리사이클 나일론 소재로 제작된 숄더백입니다. 가볍고 실용적인 디자인으로 일상과 여행 모두 어울립니다.',
    status: 'ON_SALE',
    stockQuantity: 25,
    imageUrl: 'https://images.unsplash.com/photo-1548036328-c9fa89d128fa?w=600&auto=format&fit=crop',
    category: '가방',
  },
  {
    productId: 7,
    name: '캔버스 스니커즈',
    price: 69000,
    description: '가볍고 편안한 착화감의 캔버스 스니커즈입니다. 심플한 디자인으로 다양한 스타일에 매치하기 좋습니다.',
    status: 'ON_SALE',
    stockQuantity: 45,
    imageUrl: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=600&auto=format&fit=crop',
    category: '신발',
  },
  {
    productId: 8,
    name: '레더 첼시 부츠',
    price: 139000,
    description: '고급 인조 레더 소재의 첼시 부츠입니다. 탄탄한 품질과 클래식한 디자인으로 오래 신을 수 있는 아이템입니다.',
    status: 'ON_SALE',
    stockQuantity: 15,
    imageUrl: 'https://images.unsplash.com/photo-1608256246200-53e635b5b65f?w=600&auto=format&fit=crop',
    category: '신발',
  },
]

/** 서버의 상품 상태다. 삭제된 상품은 조회에 보이지 않는다. */
export interface MockProduct extends Product {
  deleted: boolean
}

export type MockProductChange = Partial<Pick<MockProduct, 'name' | 'price' | 'status' | 'stockQuantity' | 'deleted'>>

let products: MockProduct[] = []

let beforeRead = () => {}

/** 주문 mock이 상품 조회 전에 만료된 주문의 재고를 먼저 돌려주게 한다. */
export function onBeforeMockProductRead(callback: () => void): void {
  beforeRead = callback
}

/** 상품을 처음 상태로 되돌린다. */
export function resetMockProducts(): void {
  products = INITIAL_PRODUCTS.map((p) => ({ ...p, deleted: false }))
}

resetMockProducts()

/** 테스트가 상품을 더한다. 더한 상품은 처음 상태로 되돌리면 없어진다. */
export function addMockProduct(product: Product): void {
  products.push({ ...product, deleted: false })
}

/** 주문 mock이 판정하고 재고를 바꾸는 상품이다. 삭제된 상품도 돌려준다. */
export const findMockProduct = (productId: number): MockProduct | undefined =>
  products.find((p) => p.productId === productId)

/** 상품의 이름·재고 수량·판매 상태·가격·삭제됨 표시를 바꾼다. `stockQuantity: undefined`는 재고 정보가 없는 상품이다. */
export function changeMockProduct(productId: number, change: MockProductChange): void {
  const product = findMockProduct(productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  Object.assign(product, change)
}

const toProduct = (product: MockProduct): Product => {
  const copy: Partial<MockProduct> = { ...product }
  delete copy.deleted
  return copy as Product
}

/** 삭제되지 않은 상품의 복사본이다. */
export const getMockProducts = (): Product[] => {
  beforeRead()
  return products.filter((p) => !p.deleted).map(toProduct)
}

/** 없거나 삭제된 상품이면 서버처럼 404 `PRODUCT_NOT_FOUND`로 거절한다. */
export async function getMockProduct(productId: number): Promise<Product> {
  beforeRead()
  const product = findMockProduct(productId)
  if (product && !product.deleted) return toProduct(product)

  const config = { headers: new AxiosHeaders() }
  throw new AxiosError('Request failed with status code 404', AxiosError.ERR_BAD_REQUEST, config, undefined, {
    status: 404,
    statusText: 'Not Found',
    data: { code: 'PRODUCT_NOT_FOUND', message: '상품을 찾을 수 없습니다', data: null },
    headers: {},
    config,
  })
}
