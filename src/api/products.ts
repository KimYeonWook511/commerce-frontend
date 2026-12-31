import { isAxiosError, type AxiosResponse } from 'axios'
import apiClient from './client'

export interface ProductSummary {
  productId: number
  name: string
  /** 가격(원) */
  price: number
  imageUrl: string | null
  /** 품절로 보이는지. 서버가 정한다 */
  soldOut: boolean
}

export interface ProductPage {
  /** 전체 상품 수 */
  totalCount: number
  /** 페이지 수 */
  totalPages: number
  products: ProductSummary[]
}

export interface ProductDetail extends ProductSummary {
  description: string | null
  stockQuantity: number
}

/** 목록의 조건이다. 서버가 검사하므로 주소에서 읽은 문자열을 그대로 둔다. */
export interface ProductConditions {
  keyword?: string
  sort?: string
  page?: string
}

/**
 * - `failed`: 응답을 받지 못했거나 서버가 처리하지 못했다.
 * - `notFound`: 없거나 구매자에게 보이지 않는 상품이다.
 * - `invalid`: 목록의 조건이 거부됐다. `keywordReason`은 검색어가 거부된 이유이고, 다른 조건 때문이면 `null`이다.
 * - `other`: 계약에 없는 응답이다.
 */
export type ProductQueryFailure =
  | { kind: 'failed' }
  | { kind: 'notFound' }
  | { kind: 'invalid'; keywordReason: string | null }
  | { kind: 'other' }

/** 받은 값은 메시지에 넣지 않는다. 이 오류는 console에 남는다. */
export class ProductQueryError extends Error {
  readonly failure: ProductQueryFailure

  constructor(failure: ProductQueryFailure, message = '상품을 조회하지 못했습니다') {
    super(message)
    this.name = 'ProductQueryError'
    this.failure = failure
  }
}

const TIMEOUT_MS = 10_000

const DEFAULT_KEYWORD_REASON = '검색어가 너무 깁니다.'

export const getProducts = ({ keyword, sort, page }: ProductConditions): Promise<ProductPage> =>
  query(
    () => apiClient.get<unknown>('/products', { params: { keyword, sort, page }, timeout: TIMEOUT_MS }),
    parseProductPage,
    (code, data) => (code === 'INVALID_REQUEST' ? { kind: 'invalid', keywordReason: toKeywordReason(data) } : null),
  )

export const getProduct = (productId: number): Promise<ProductDetail> =>
  query(
    () => apiClient.get<unknown>(`/products/${productId}`, { timeout: TIMEOUT_MS }),
    (data) => parseProductDetail(data, productId),
    (code) => (code === 'PRODUCT_NOT_FOUND' ? { kind: 'notFound' } : null),
  )

/** `parse`는 모양이 어긋난 `data`에, `toRejection`은 그 요청의 계약에 없는 `code`에 `null`을 돌려준다. */
async function query<T>(
  send: () => Promise<AxiosResponse<unknown>>,
  parse: (data: unknown) => T | null,
  toRejection: (code: string, data: unknown) => ProductQueryFailure | null,
): Promise<T> {
  let response
  try {
    response = await send()
  } catch (error) {
    throw toProductQueryError(error, toRejection)
  }

  const { status, data: body } = response
  const result = status === 200 && isRecord(body) && body.code === 'SUCCESS' ? parse(body.data) : null
  if (result === null) throw new ProductQueryError({ kind: 'other' }, '상품 조회 응답의 모양이 계약과 다릅니다')
  return result
}

/** 서버 앞단이 준 404를 없는 상품으로 읽지 않도록 상태 코드가 아니라 `code`로 가른다. */
function toProductQueryError(
  error: unknown,
  toRejection: (code: string, data: unknown) => ProductQueryFailure | null,
): ProductQueryError {
  const body: unknown = isAxiosError(error) ? error.response?.data : undefined
  if (!isRecord(body) || typeof body.code !== 'string' || body.code === '' || body.code === 'INTERNAL_ERROR') {
    return new ProductQueryError({ kind: 'failed' })
  }

  const rejection = toRejection(body.code, body.data)
  if (rejection) return new ProductQueryError(rejection)
  return new ProductQueryError({ kind: 'other' }, '상품 조회가 계약에 없는 code를 받았습니다')
}

/** 목록의 `INVALID_REQUEST`에 실려 온 `data`에서 검색어가 거부된 이유를 읽는다. 검색어 때문이 아니면 `null`이다. */
export function toKeywordReason(data: unknown): string | null {
  if (!isRecord(data) || !('keyword' in data)) return null
  return typeof data.keyword === 'string' ? data.keyword : DEFAULT_KEYWORD_REASON
}

function parseProductPage(data: unknown): ProductPage | null {
  if (!isRecord(data) || !Array.isArray(data.products)) return null
  const { totalCount, totalPages } = data
  if (!isNonNegativeInteger(totalCount) || !isNonNegativeInteger(totalPages)) return null
  const products: ProductSummary[] = []
  for (const value of data.products) {
    const product = parseProductSummary(value)
    if (!product) return null
    products.push(product)
  }
  return { totalCount, totalPages, products }
}

function parseProductDetail(data: unknown, productId: number): ProductDetail | null {
  const summary = parseProductSummary(data)
  if (!summary || summary.productId !== productId || !isRecord(data)) return null
  const { description, stockQuantity } = data
  if (!isStringOrNull(description) || !isNonNegativeInteger(stockQuantity)) return null
  return { ...summary, description, stockQuantity }
}

/** 상품 하나에서 계약의 항목만 옮겨 담는다. 모양이 어긋나면 `null`이다. */
export function parseProductSummary(value: unknown): ProductSummary | null {
  if (!isRecord(value)) return null
  const { productId, name, price, imageUrl, soldOut } = value
  if (!isPositiveInteger(productId) || !isPositiveInteger(price)) return null
  if (typeof name !== 'string' || name === '' || !isStringOrNull(imageUrl) || typeof soldOut !== 'boolean') return null
  return { productId, name, price, imageUrl, soldOut }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isStringOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string'

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const isNonNegativeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
