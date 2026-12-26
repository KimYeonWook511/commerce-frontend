import type { Cart, CartItem, CartItemAddRequest, CartItemQuantityRequest } from '../api/cart'
import { findMockProduct, type MockProduct } from '../mocks/products'
import { answerWith, handleWith, sentRequests, type Answer, type Handler, type Path, type SentRequest } from './authServer'
import { signedInEmail } from './member'

export const GET_CART = { method: 'GET', path: '/cart' }
export const ADD_CART_ITEM = { method: 'POST', path: '/cart/items' }
export const CHANGE_CART_ITEM_QUANTITY = { method: 'PATCH', path: /^\/cart\/items\/\d+$/ }
export const REMOVE_CART_ITEMS = { method: 'DELETE', path: '/cart/items' }

const STATUS_OF_CODE: Record<string, number> = {
  INVALID_REQUEST: 400,
  CART_QUANTITY_OUT_OF_RANGE: 400,
  UNAUTHORIZED: 401,
  CART_ITEM_NOT_FOUND: 404,
  INTERNAL_ERROR: 500,
}

/** 거부와 서버 오류다. 표에 없는 `code`는 409다. */
export const cartErrorAnswer = (code: string): Answer => ({
  status: STATUS_OF_CODE[code] ?? 409,
  body: { code, message: '요청 실패', data: null },
})

const success = (status: number, data: unknown): Answer => ({ status, body: { code: 'SUCCESS', message: '성공', data } })

export const cartAnswer = (cart: unknown) => success(200, cart)
export const addedCartItemAnswer = (change: unknown) => success(201, change)
export const changedCartItemAnswer = (change: unknown) => success(200, change)
export const removedCartItemsAnswer = (count: unknown) => success(200, count)

export interface CartLine {
  productId: number
  quantity: number
}

/** 회원마다 담은 순서. 상품의 값은 두지 않고 답할 때 상품 데이터에서 읽는다. */
const cartsByMember = new Map<string, CartLine[]>()

/** 그 회원의 장바구니에 지금 담긴 상품과 수량. 담은 순서 */
export const cartLinesOf = (email: string): readonly CartLine[] => cartsByMember.get(email) ?? []

/** 화면을 거치지 않고 회원의 장바구니를 담은 순서대로 채운다. 앞서 담긴 것은 없어진다. */
export const fillCart = (email: string, lines: readonly CartLine[]) => {
  cartsByMember.set(email, [...lines])
}

/** 화면을 거치지 않고 회원의 장바구니에서 상품을 뺀다. */
export const removeFromCart = (email: string, productIds: readonly number[]) =>
  fillCart(
    email,
    cartLinesOf(email).filter(({ productId }) => !productIds.includes(productId)),
  )

const isDiscontinued = ({ deleted, status }: MockProduct) => deleted || status === 'STOPPED'

const toCartItem = ({ productId, quantity }: CartLine): CartItem => {
  const product = findMockProduct(productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  const { name, price, imageUrl, status, stockQuantity = 0 } = product
  const base = { productId, name, quantity }
  if (isDiscontinued(product)) {
    return { ...base, availability: 'DISCONTINUED', imageUrl: null, price: null, lineAmount: null, stockQuantity: null }
  }
  const priced = { ...base, imageUrl, price, lineAmount: price * quantity }
  if (status === 'SOLD_OUT' || stockQuantity === 0) return { ...priced, availability: 'SOLD_OUT', stockQuantity: null }
  if (stockQuantity < quantity) return { ...priced, availability: 'INSUFFICIENT_STOCK', stockQuantity }
  return { ...priced, availability: 'AVAILABLE', stockQuantity: null }
}

/** 지금 그 회원의 장바구니를 조회하면 받는 값이다. 늦게 담은 것부터 있다. */
export const cartOf = (email: string): Cart => {
  const items = cartLinesOf(email).map(toCartItem).reverse()
  return { items, itemCount: items.length }
}

const productIdOf = (url: string) => Number(/\/cart\/items\/(\d+)$/.exec(url)?.[1])
const productIdsOf = (url: string) =>
  (new URLSearchParams(url.split('?')[1]).get('productIds') ?? '').split(',').map(Number)

/** `email`의 장바구니를 바꾸고 바뀐 상품의 장바구니 수량과 장바구니 상품 수를 돌려준다. */
const setQuantity = (email: string, productId: number, quantity: number) => {
  const lines = cartLinesOf(email)
  const isInCart = lines.some((line) => line.productId === productId)
  fillCart(
    email,
    isInCart
      ? lines.map((line) => (line.productId === productId ? { productId, quantity } : line))
      : [...lines, { productId, quantity }],
  )
  return { productId, quantity, itemCount: cartLinesOf(email).length }
}

const answerAs = (email: string, { method, url, body }: SentRequest): Answer => {
  switch (method) {
    case 'GET':
      return cartAnswer(cartOf(email))
    case 'POST': {
      const { productId, quantity } = body as CartItemAddRequest
      const inCart = cartLinesOf(email).find((line) => line.productId === productId)?.quantity ?? 0
      return addedCartItemAnswer(setQuantity(email, productId, inCart + quantity))
    }
    case 'PATCH':
      return changedCartItemAnswer(setQuantity(email, productIdOf(url), (body as CartItemQuantityRequest).quantity))
    case 'DELETE':
      removeFromCart(email, productIdsOf(url))
      return removedCartItemsAnswer({ itemCount: cartLinesOf(email).length })
    default:
      throw new Error(`장바구니에 없는 요청입니다: ${method}`)
  }
}

/** 보낸 회원의 장바구니를 읽거나 바꿔 답한다. 거부할지는 판정하지 않는다. */
export const cartInServer: Handler = async (request) => answerAs(signedInEmail(), request)

/**
 * `path`로 올 다음 요청을 처리하지 않고 붙잡는다. 돌려준 함수를 부르면 준 답으로 답하고,
 * 주지 않으면 그때 처리해 답한다. 그사이 회원이 바뀌어도 보낸 회원의 장바구니로 답한다.
 */
export const holdNext = (path: Path) => {
  let release!: (answer?: Answer | Handler) => void
  const held = new Promise<Answer | Handler | undefined>((resolve) => {
    release = resolve
  })
  answerWith(path, async (request) => {
    const email = signedInEmail()
    const answer = (await held) ?? answerAs(email, request)
    return typeof answer === 'function' ? answer(request) : answer
  })
  return release
}

/** 장바구니 요청에 가짜 서버가 답하게 한다. 앞서 담긴 것은 없어진다. */
export const runCartServer = () => {
  cartsByMember.clear()
  for (const path of [GET_CART, ADD_CART_ITEM, CHANGE_CART_ITEM_QUANTITY, REMOVE_CART_ITEMS]) {
    handleWith(path, cartInServer)
  }
}

const requestsTo = (method: string, path: RegExp) =>
  sentRequests().filter((request) => request.method === method && path.test(request.url))

/** 보낸 장바구니 조회 */
export const cartRequests = () => requestsTo('GET', /\/cart$/)
/** 보낸 담기의 본문 */
export const sentAdditions = () => requestsTo('POST', /\/cart\/items$/).map(({ body }) => body)
/** 보낸 수량 변경의 상품 번호와 본문 */
export const sentQuantityChanges = () =>
  requestsTo('PATCH', /\/cart\/items\/\d+$/).map(({ url, body }) => [productIdOf(url), body])
/** 보낸 삭제마다 상품 번호들 */
export const sentRemovals = () => requestsTo('DELETE', /\/cart\/items\?/).map(({ url }) => productIdsOf(url))
