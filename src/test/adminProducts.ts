import type { AdminProduct, AdminProductInput } from '../api/admin/products'
import type { AdminStock } from '../api/admin/stocks'
import { handleWith, sentRequests, type Answer, type Handler } from './authServer'

const LIST = '/admin/products'
const DETAIL = /^\/admin\/products\/\d+$/

export const GET_ADMIN_PRODUCTS = { method: 'GET', path: LIST }
export const GET_ADMIN_PRODUCT = { method: 'GET', path: DETAIL }
export const CREATE_ADMIN_PRODUCT = { method: 'POST', path: LIST }
export const UPDATE_ADMIN_PRODUCT = { method: 'PUT', path: DETAIL }
export const DELETE_ADMIN_PRODUCT = { method: 'DELETE', path: DETAIL }

const PAGE_SIZE = 20
/** 품절로 보이지 않게 시작하는 상품의 재고 */
const INITIAL_STOCK = 5

const STATUS_OF_CODE: Record<string, number> = {
  INVALID_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  PRODUCT_NOT_FOUND: 404,
  INTERNAL_ERROR: 500,
}

/** 거부와 서버 오류다. 표에 없는 `code`는 409다. */
export const adminProductErrorAnswer = (code: string, data: unknown = null): Answer => ({
  status: STATUS_OF_CODE[code] ?? 409,
  body: { code, message: '요청 실패', data },
})

const success = (status: number, data: unknown): Answer => ({ status, body: { code: 'SUCCESS', message: '성공', data } })

/** 개수를 주지 않으면 `products`가 전부인 목록이다. */
export const adminProductPageAnswer = (
  products: unknown[],
  { totalCount = products.length, totalPages = Math.ceil(totalCount / PAGE_SIZE) } = {},
) => success(200, { totalCount, totalPages, products })
/** 상세와 수정의 성공 응답이다. */
export const adminProductAnswer = (product: unknown) => success(200, product)
export const createdAdminProductAnswer = (product: unknown) => success(201, product)

export const adminProductOf = (productId: number, change: Partial<AdminProduct> = {}): AdminProduct => ({
  productId,
  name: `상품 ${productId}`,
  price: productId * 1_000,
  imageUrl: `https://example.com/${productId}.jpg`,
  soldOut: false,
  description: `상품 ${productId}의 설명`,
  status: 'ON_SALE',
  ...change,
})

interface ServerProduct extends Omit<AdminProduct, 'soldOut'> {
  stockQuantity: number
}

/** 등록한 순서 */
let products: ServerProduct[] = []
let lastProductId = 0

const toAdminProduct = ({ stockQuantity, ...product }: ServerProduct): AdminProduct => ({
  ...product,
  soldOut: product.status === 'SOLD_OUT' || stockQuantity === 0,
})

/** 가짜 재고 서버가 답할 지금 재고. 없는 상품이면 `undefined`다 */
export const stockInServer = (productId: number): AdminStock | undefined => {
  const product = products.find((candidate) => candidate.productId === productId)
  return product && { productId, stockQuantity: product.stockQuantity, soldOut: toAdminProduct(product).soldOut }
}

/** 이력을 남기지 않고 재고 수량만 정한다. */
export const setStockQuantity = (productId: number, stockQuantity: number) => {
  products = products.map((product) => (product.productId === productId ? { ...product, stockQuantity } : product))
}

const productIdOf = (url: string) => Number(url.split('/').at(-1))

/** 싣지 않은 설명과 사진 주소는 비운다. */
const valuesOf = (body: unknown) => {
  const { name, price, status, description = null, imageUrl = null } = body as AdminProductInput
  return { name: name.trim(), price, status, description, imageUrl }
}

/** 최신 등록순으로 20개씩 답한다. 검색어와 정렬은 판정하지 않는다. */
const listInServer: Handler = async ({ url }) => {
  const page = Number(new URL(url, 'http://localhost').searchParams.get('page') ?? 1)
  const shown = products.toReversed().slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  return adminProductPageAnswer(shown.map(toAdminProduct), { totalCount: products.length })
}

const detailInServer: Handler = async ({ url }) => {
  const product = products.find(({ productId }) => productId === productIdOf(url))
  return product ? adminProductAnswer(toAdminProduct(product)) : adminProductErrorAnswer('PRODUCT_NOT_FOUND')
}

/** 재고가 없는 상품이 생긴다. */
export const createInServer: Handler = async ({ body }) => {
  lastProductId += 1
  const product = { productId: lastProductId, stockQuantity: 0, ...valuesOf(body) }
  products.push(product)
  return createdAdminProductAnswer(toAdminProduct(product))
}

export const updateInServer: Handler = async ({ url, body }) => {
  const index = products.findIndex(({ productId }) => productId === productIdOf(url))
  if (index === -1) return adminProductErrorAnswer('PRODUCT_NOT_FOUND')
  products[index] = { ...products[index], ...valuesOf(body) }
  return adminProductAnswer(toAdminProduct(products[index]))
}

export const deleteInServer: Handler = async ({ url }) => {
  const index = products.findIndex(({ productId }) => productId === productIdOf(url))
  if (index === -1) return adminProductErrorAnswer('PRODUCT_NOT_FOUND')
  products.splice(index, 1)
  return success(200, null)
}

/** `initial`만 있는 서버로 관리자 상품의 요청 다섯에 답한다. 등록한 순서로 준다. 품절로 보이는 판매 중 상품은 재고가 없는 것이다. */
export const runAdminProductServer = (...initial: AdminProduct[]) => {
  products = initial.map(({ soldOut, ...product }) => ({
    ...product,
    stockQuantity: soldOut && product.status !== 'SOLD_OUT' ? 0 : INITIAL_STOCK,
  }))
  lastProductId = Math.max(0, ...initial.map(({ productId }) => productId))
  handleWith(GET_ADMIN_PRODUCTS, listInServer)
  handleWith(GET_ADMIN_PRODUCT, detailInServer)
  handleWith(CREATE_ADMIN_PRODUCT, createInServer)
  handleWith(UPDATE_ADMIN_PRODUCT, updateInServer)
  handleWith(DELETE_ADMIN_PRODUCT, deleteInServer)
}

const pathOf = (url: string) => new URL(url, 'http://localhost').pathname

/** `target`으로 나간 요청. 보낸 순서 */
export const adminProductRequests = ({ method, path }: { method: string; path: string | RegExp }) =>
  sentRequests().filter((request) => {
    const sentPath = pathOf(request.url)
    return request.method === method && (typeof path === 'string' ? sentPath === path : path.test(sentPath))
  })
