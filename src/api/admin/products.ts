import { LoginError, type RequestAsMemberOptions } from '../client'
import { MalformedResponseError } from '../errors'
import { requestData } from '../memberRequest'
import { parseProductSummary, toKeywordReason, type ProductConditions, type ProductSummary } from '../products'

export const PRODUCT_STATUSES = ['ON_SALE', 'SOLD_OUT', 'STOPPED'] as const

/** 판매 상태다. 판매 중, 품절, 판매 중지 순이다. */
export type ProductStatus = (typeof PRODUCT_STATUSES)[number]

export interface AdminProduct extends ProductSummary {
  description: string | null
  status: ProductStatus
}

export interface AdminProductPage {
  /** 전체 상품 수 */
  totalCount: number
  /** 페이지 수 */
  totalPages: number
  products: AdminProduct[]
}

/** 등록과 수정에 싣는 값이다. 수정에서 `description`이나 `imageUrl`을 싣지 않으면 서버가 그 값을 비운다. */
export interface AdminProductInput {
  name: string
  /** 가격(원) */
  price: number
  status: ProductStatus
  description?: string
  imageUrl?: string
}

const INPUT_FIELDS = ['name', 'price', 'status', 'description', 'imageUrl'] as const satisfies (keyof AdminProductInput)[]

/** 칸마다 서버가 거부한 이유다. */
export type AdminProductRejectionReasons = Partial<Record<keyof AdminProductInput, string>>

/**
 * 서버가 `code`를 실어 거절한 응답이다. 응답을 못 받은 것은 이 오류가 아니다.
 * 이 오류는 console에 남으므로 받은 값을 메시지에 넣지 않고, 펼쳐도 보이지 않게 private 필드에 둔다.
 */
export class AdminProductError extends Error {
  readonly #code: string
  readonly #data: unknown

  constructor(code: string, data?: unknown) {
    super('관리자 상품 요청이 거절됐습니다')
    this.name = 'AdminProductError'
    this.#code = code
    this.#data = code === 'INVALID_REQUEST' ? data : undefined
  }

  get code(): string {
    return this.#code
  }

  /** `INVALID_REQUEST`에 실려 온, 검사하지 않은 값이다. 다른 `code`면 `undefined`다. */
  get data(): unknown {
    return this.#data
  }
}

type SendOptions = Pick<RequestAsMemberOptions, 'isWanted'>

const toAdminProductError = (code: string, data: unknown) => new AdminProductError(code, data)

export const getAdminProducts = async (
  memberId: number,
  { keyword, sort, page }: ProductConditions,
): Promise<AdminProductPage> => {
  const data = await requestData(
    memberId,
    { url: '/admin/products', params: { keyword, sort, page } },
    { successStatus: 200, toError: toAdminProductError, resend: true },
  )
  const products = parseAdminProductPage(data)
  if (!products) throw new MalformedResponseError()
  return products
}

export const getAdminProduct = async (memberId: number, productId: number): Promise<AdminProduct> => {
  const data = await requestData(
    memberId,
    { url: `/admin/products/${productId}` },
    { successStatus: 200, toError: toAdminProductError, resend: true },
  )
  const product = parseAdminProduct(data)
  if (product?.productId !== productId) throw new MalformedResponseError()
  return product
}

/** 멱등 키가 없어 두 번 보내면 상품이 둘 생긴다. */
export const createAdminProduct = async (
  memberId: number,
  input: AdminProductInput,
  { isWanted }: SendOptions = {},
): Promise<AdminProduct> => {
  const data = await requestData(
    memberId,
    { method: 'post', url: '/admin/products', data: input },
    { successStatus: 201, toError: toAdminProductError, resend: true, isWanted },
  )
  const product = parseAdminProduct(data)
  if (!product) throw new MalformedResponseError()
  return product
}

export const updateAdminProduct = async (
  memberId: number,
  productId: number,
  input: AdminProductInput,
  { isWanted }: SendOptions = {},
): Promise<AdminProduct> => {
  const data = await requestData(
    memberId,
    { method: 'put', url: `/admin/products/${productId}`, data: input },
    { successStatus: 200, toError: toAdminProductError, resend: true, isWanted },
  )
  const product = parseAdminProduct(data)
  if (product?.productId !== productId) throw new MalformedResponseError()
  return product
}

export const deleteAdminProduct = async (
  memberId: number,
  productId: number,
  { isWanted }: SendOptions = {},
): Promise<void> => {
  await requestData(
    memberId,
    { method: 'delete', url: `/admin/products/${productId}` },
    { successStatus: 200, toError: toAdminProductError, resend: true, isWanted },
  )
}

export type AdminProductQueryKind = 'list' | 'detail'

/**
 * - `failed`: 응답을 받지 못했거나, 서버가 처리하지 못했거나, 로그인이 이어지지 않았다.
 * - `invalid`: 목록의 조건이 거부됐다. `keywordReason`은 검색어가 거부된 이유이고, 다른 조건 때문이면 `null`이다.
 * - `other`: 그 요청의 계약에 없는 응답이다.
 */
export type AdminProductQueryFailure =
  | { kind: 'failed' }
  | { kind: 'notFound' }
  | { kind: 'forbidden' }
  | { kind: 'invalid'; keywordReason: string | null }
  | { kind: 'other' }

export const classifyAdminProductQueryError = (
  request: AdminProductQueryKind,
  error: unknown,
): AdminProductQueryFailure => {
  if (error instanceof MalformedResponseError) return { kind: 'other' }
  if (!(error instanceof AdminProductError) || error.code === 'INTERNAL_ERROR') return { kind: 'failed' }
  if (error.code === 'FORBIDDEN') return { kind: 'forbidden' }
  if (error.code === 'PRODUCT_NOT_FOUND' && request === 'detail') return { kind: 'notFound' }
  if (error.code === 'INVALID_REQUEST' && request === 'list') {
    return { kind: 'invalid', keywordReason: toKeywordReason(error.data) }
  }
  return { kind: 'other' }
}

export type AdminProductChangeKind = 'create' | 'update' | 'delete'

/**
 * - `rejected`: 등록·수정의 값이 거부됐다. `reasons`에는 이유를 읽을 수 있는 칸만 있다.
 * - `loginEnded`: 로그인이 끝나 바꾸지 못했다.
 * - `unknown`: 서버가 처리했는지 알 수 없다. `outsideContract`는 그 요청의 계약에 없는 응답을 받았는지다.
 */
export type AdminProductChangeFailure =
  | { kind: 'rejected'; reasons: AdminProductRejectionReasons }
  | { kind: 'notFound' }
  | { kind: 'forbidden' }
  | { kind: 'loginEnded' }
  | { kind: 'unknown'; outsideContract: boolean }

export const classifyAdminProductChangeError = (
  request: AdminProductChangeKind,
  error: unknown,
): AdminProductChangeFailure => {
  if (error instanceof LoginError && error.reason === 'ended') return { kind: 'loginEnded' }
  if (error instanceof MalformedResponseError) return { kind: 'unknown', outsideContract: true }
  if (!(error instanceof AdminProductError) || error.code === 'INTERNAL_ERROR') {
    return { kind: 'unknown', outsideContract: false }
  }
  if (error.code === 'FORBIDDEN') return { kind: 'forbidden' }
  if (error.code === 'PRODUCT_NOT_FOUND' && request !== 'create') return { kind: 'notFound' }
  if (error.code === 'INVALID_REQUEST' && request !== 'delete') {
    return { kind: 'rejected', reasons: toRejectionReasons(error.data) }
  }
  return { kind: 'unknown', outsideContract: true }
}

function toRejectionReasons(data: unknown): AdminProductRejectionReasons {
  const reasons: AdminProductRejectionReasons = {}
  if (!isRecord(data)) return reasons
  for (const field of INPUT_FIELDS) {
    const reason = data[field]
    if (typeof reason === 'string') reasons[field] = reason
  }
  return reasons
}

function parseAdminProductPage(data: unknown): AdminProductPage | null {
  if (!isRecord(data) || !Array.isArray(data.products)) return null
  const { totalCount, totalPages } = data
  if (!isNonNegativeInteger(totalCount) || !isNonNegativeInteger(totalPages)) return null
  const products: AdminProduct[] = []
  for (const value of data.products) {
    const product = parseAdminProduct(value)
    if (!product) return null
    products.push(product)
  }
  return { totalCount, totalPages, products }
}

function parseAdminProduct(data: unknown): AdminProduct | null {
  const summary = parseProductSummary(data)
  if (!summary || !isRecord(data)) return null
  const { description } = data
  const status = PRODUCT_STATUSES.find((value) => value === data.status)
  if (!status || (description !== null && typeof description !== 'string')) return null
  return { ...summary, description, status }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isNonNegativeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
