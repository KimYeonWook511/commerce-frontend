import { LoginError } from './client'
import { MalformedResponseError } from './errors'
import { requestData } from './memberRequest'

export const MIN_CART_QUANTITY = 1
export const MAX_CART_QUANTITY = 99

export interface CartItemAddRequest {
  productId: number
  /** 넣는 수량 */
  quantity: number
}

export interface CartItemQuantityRequest {
  /** 바꿀 수량 */
  quantity: number
}

export const CART_AVAILABILITIES = ['AVAILABLE', 'SOLD_OUT', 'INSUFFICIENT_STOCK', 'DISCONTINUED'] as const

/** 살 수 있는지다. 살 수 있음, 품절로 보임, 재고 부족, 판매 종료 순이다. */
export type CartAvailability = (typeof CART_AVAILABILITIES)[number]

interface CartItemBase {
  productId: number
  name: string
  /** 장바구니 수량 */
  quantity: number
}

interface PricedCartItem extends CartItemBase {
  imageUrl: string | null
  /** 지금 가격(원) */
  price: number
  /** 줄 금액(원) */
  lineAmount: number
}

/** 판매 종료면 가격·사진·줄 금액이 없고, 재고 수량은 재고 부족에만 있다. */
export type CartItem =
  | (PricedCartItem & { availability: 'AVAILABLE' | 'SOLD_OUT'; stockQuantity: null })
  | (PricedCartItem & { availability: 'INSUFFICIENT_STOCK'; stockQuantity: number })
  | (CartItemBase & {
      availability: 'DISCONTINUED'
      imageUrl: null
      price: null
      lineAmount: null
      stockQuantity: null
    })

export interface Cart {
  /** 늦게 담은 것부터 */
  items: CartItem[]
  /** 장바구니 상품 수 */
  itemCount: number
}

/** 담기와 수량 변경의 응답이다. */
export interface CartItemChange {
  productId: number
  /** 그 상품의 장바구니 수량 */
  quantity: number
  /** 장바구니 상품 수 */
  itemCount: number
}

/** 삭제의 응답이다. */
export interface CartItemCount {
  /** 장바구니 상품 수 */
  itemCount: number
}

/** 요청마다 계약에 있는 오류의 `code`다. 로그인이 필요하다는 응답은 `LoginError`로 받으므로 넣지 않는다. */
export const CART_ERROR_CODES = {
  get: ['INTERNAL_ERROR'],
  add: [
    'INVALID_REQUEST',
    'CART_QUANTITY_OUT_OF_RANGE',
    'CART_PRODUCT_NOT_FOR_SALE',
    'CART_PRODUCT_SOLD_OUT',
    'CART_FULL',
    'INTERNAL_ERROR',
  ],
  changeQuantity: ['INVALID_REQUEST', 'CART_QUANTITY_OUT_OF_RANGE', 'CART_ITEM_NOT_FOUND', 'INTERNAL_ERROR'],
  remove: ['INVALID_REQUEST', 'INTERNAL_ERROR'],
} as const

export type CartRequestKind = keyof typeof CART_ERROR_CODES

/** 장바구니를 바꾸는 요청이다. */
export type CartChangeKind = Exclude<CartRequestKind, 'get'>

export type CartErrorCode<R extends CartRequestKind> = (typeof CART_ERROR_CODES)[R][number]

export type CartRejectionCode<R extends CartChangeKind> = Exclude<CartErrorCode<R>, 'INTERNAL_ERROR'>

/** 서버가 `code`를 실어 거절한 응답이다. 응답을 못 받은 것은 이 오류가 아니다. 메시지는 console에 남아 `code`를 넣지 않는다. */
export class CartError extends Error {
  readonly code: string

  constructor(code: string, message = '장바구니 요청이 거절됐습니다') {
    super(message)
    this.name = 'CartError'
    this.code = code
  }
}

const toCartError = (code: string) => new CartError(code)

export const getCart = async (memberId: number): Promise<Cart> => {
  const data = await requestData(
    memberId,
    { url: '/cart' },
    { successStatus: 200, toError: toCartError, resend: true },
  )
  const cart = parseCart(data)
  if (!cart) throw new MalformedResponseError()
  return cart
}

export const addCartItem = async (memberId: number, item: CartItemAddRequest): Promise<CartItemChange> => {
  const data = await requestData(
    memberId,
    { method: 'post', url: '/cart/items', data: item },
    { successStatus: 201, toError: toCartError, resend: true },
  )
  const change = parseCartItemChange(data, item.productId)
  if (!change) throw new MalformedResponseError()
  return change
}

export const changeCartItemQuantity = async (
  memberId: number,
  productId: number,
  quantity: number,
): Promise<CartItemChange> => {
  const body: CartItemQuantityRequest = { quantity }
  const data = await requestData(
    memberId,
    { method: 'patch', url: `/cart/items/${productId}`, data: body },
    { successStatus: 200, toError: toCartError, resend: true },
  )
  const change = parseCartItemChange(data, productId)
  if (!change) throw new MalformedResponseError()
  return change
}

export const removeCartItems = async (memberId: number, productIds: number[]): Promise<CartItemCount> => {
  const data = await requestData(
    memberId,
    { method: 'delete', url: '/cart/items', params: { productIds: productIds.join(',') } },
    { successStatus: 200, toError: toCartError, resend: true },
  )
  const count = parseCartItemCount(data)
  if (!count) throw new MalformedResponseError()
  return count
}

export type CartQueryFailure = { kind: 'failed' } | { kind: 'other' }

/**
 * 응답을 못 받은 것, `code`가 빈 오류 응답, `INTERNAL_ERROR`, 로그인이 이어지지 않은 것은 조회 실패다.
 * 조회 계약에 없는 `code`와 모양이 어긋난 성공 응답은 받은 값을 짐작하지 않도록 그 밖(`other`)이다.
 */
export const classifyCartQueryError = (error: unknown): CartQueryFailure => {
  if (error instanceof MalformedResponseError) return { kind: 'other' }
  if (!(error instanceof CartError) || error.code === '') return { kind: 'failed' }
  return { kind: isCartErrorCode('get', error.code) ? 'failed' : 'other' }
}

export type CartChangeFailure<R extends CartChangeKind> =
  | { kind: 'rejected'; code: CartRejectionCode<R> }
  | { kind: 'loginEnded' }
  | { kind: 'unknown'; outsideContract: boolean }

/**
 * 담기·수량 변경·삭제는 서버가 처리했을 수 있으므로, 응답을 못 받은 것과 `INTERNAL_ERROR`뿐 아니라
 * 그 요청의 계약에 없는 `code`와 모양이 어긋난 성공 응답도 결과를 모름(`unknown`)이다.
 * 로그인이 끝난 것(`loginEnded`)은 바꾸지 못한 것이고, 로그인을 확인하지 못했거나 다른 로그인으로 바뀐 것은 결과를 모름이다.
 * `outsideContract`는 계약 밖 응답이었는지다.
 */
export const classifyCartChangeError = <R extends CartChangeKind>(request: R, error: unknown): CartChangeFailure<R> => {
  if (error instanceof LoginError && error.reason === 'ended') return { kind: 'loginEnded' }
  if (error instanceof MalformedResponseError) return { kind: 'unknown', outsideContract: true }
  if (!(error instanceof CartError) || error.code === '') return { kind: 'unknown', outsideContract: false }
  const { code } = error
  if (!isCartErrorCode(request, code)) return { kind: 'unknown', outsideContract: true }
  if (code === 'INTERNAL_ERROR') return { kind: 'unknown', outsideContract: false }
  return { kind: 'rejected', code: code as CartRejectionCode<R> }
}

const isCartErrorCode = <R extends CartRequestKind>(request: R, code: string): code is CartErrorCode<R> =>
  (CART_ERROR_CODES[request] as readonly string[]).includes(code)

/**
 * 장바구니 조회의 성공 응답이다. 모양이 어긋나면 `null`이다.
 * 값끼리 맞는지(줄 금액과 가격·수량, 장바구니 상품 수와 상품의 개수 등)는 보지 않고 받은 대로 쓴다.
 */
export const parseCart = (data: unknown): Cart | null => {
  if (!isRecord(data) || !Array.isArray(data.items) || !isNonNegativeInteger(data.itemCount)) return null
  const items: CartItem[] = []
  for (const value of data.items) {
    const item = toCartItem(value)
    if (!item || items.some(({ productId }) => productId === item.productId)) return null
    items.push(item)
  }
  return { items, itemCount: data.itemCount }
}

/** 담기·수량 변경의 성공 응답이다. 모양이 어긋나거나 상품 번호가 보낸 것과 다르면 `null`이다. */
export const parseCartItemChange = (data: unknown, productId: number): CartItemChange | null => {
  if (!isRecord(data) || data.productId !== productId) return null
  const { quantity, itemCount } = data
  if (!isCartQuantity(quantity) || !isNonNegativeInteger(itemCount)) return null
  return { productId, quantity, itemCount }
}

/** 삭제의 성공 응답이다. 모양이 어긋나면 `null`이다. */
export const parseCartItemCount = (data: unknown): CartItemCount | null => {
  if (!isRecord(data) || !isNonNegativeInteger(data.itemCount)) return null
  return { itemCount: data.itemCount }
}

/** 판매 종료인데 실려 온 가격·사진·줄 금액과 재고 부족이 아닌데 실려 온 재고 수량은 버린다. */
const toCartItem = (item: unknown): CartItem | null => {
  if (!isRecord(item)) return null
  const { productId, name, quantity, imageUrl, price, lineAmount, stockQuantity } = item
  const availability = CART_AVAILABILITIES.find((value) => value === item.availability)
  if (!availability || !isPositiveInteger(productId) || typeof name !== 'string' || !isCartQuantity(quantity)) return null
  if (imageUrl !== null && typeof imageUrl !== 'string') return null
  const base = { productId, name, quantity }
  if (availability === 'DISCONTINUED') {
    return { ...base, availability, imageUrl: null, price: null, lineAmount: null, stockQuantity: null }
  }
  if (!isPositiveInteger(price) || !isPositiveInteger(lineAmount)) return null
  const priced = { ...base, imageUrl, price, lineAmount }
  if (availability !== 'INSUFFICIENT_STOCK') return { ...priced, availability, stockQuantity: null }
  return isNonNegativeInteger(stockQuantity) ? { ...priced, availability, stockQuantity } : null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const isNonNegativeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

const isCartQuantity = (value: unknown): value is number =>
  isPositiveInteger(value) && value >= MIN_CART_QUANTITY && value <= MAX_CART_QUANTITY
