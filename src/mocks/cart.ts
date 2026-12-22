import {
  CartError,
  MAX_CART_QUANTITY,
  MIN_CART_QUANTITY,
  type Cart,
  type CartItem,
  type CartItemAddRequest,
  type CartItemChange,
  type CartItemCount,
  type CartItemQuantityRequest,
} from '../api/cart'
import { settleMockOrders } from './orders'
import { type MockProduct, findMockProduct } from './products'

/** 서로 다른 상품이 이만큼 담겼으면 가득 찼다. */
const CART_CAPACITY = 20

export interface MockCartLine {
  productId: number
  quantity: number
}

/** 회원마다 담은 순서. 상품의 값은 두지 않고 조회할 때 상품 mock에서 읽는다. */
const cartsByMember = new Map<string, MockCartLine[]>()

const linesOf = (email: string): MockCartLine[] => cartsByMember.get(email) ?? []

/** 테스트가 모든 회원의 장바구니를 비운다. */
export function resetMockCarts(): void {
  cartsByMember.clear()
}

/** 테스트가 담기 제한을 거치지 않고 회원의 장바구니를 담은 순서대로 채운다. 앞서 담긴 것은 없어진다. */
export function fillMockCart(email: string, lines: readonly MockCartLine[]): void {
  cartsByMember.set(
    email,
    lines.map(({ productId, quantity }) => ({ productId, quantity })),
  )
}

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const isOutOfRange = (quantity: number): boolean => quantity < MIN_CART_QUANTITY || quantity > MAX_CART_QUANTITY

/** 삭제됐거나 판매 중지면 구매자에게 보이지 않는 상품이다. */
const isHidden = (product: MockProduct): boolean => product.deleted || product.status === 'STOPPED'

/** 재고 정보가 없는 상품은 재고 0으로 본다. */
const stockOf = (product: MockProduct): number => product.stockQuantity ?? 0

const looksSoldOut = (product: MockProduct): boolean => product.status === 'SOLD_OUT' || stockOf(product) === 0

const toCartItem = ({ productId, quantity }: MockCartLine): CartItem => {
  const product = findMockProduct(productId)
  if (!product) throw new Error('상품을 찾을 수 없습니다')
  const base = { productId, name: product.name, quantity }
  if (isHidden(product)) {
    return { ...base, availability: 'DISCONTINUED', imageUrl: null, price: null, lineAmount: null, stockQuantity: null }
  }
  const priced = { ...base, imageUrl: product.imageUrl, price: product.price, lineAmount: product.price * quantity }
  if (looksSoldOut(product)) return { ...priced, availability: 'SOLD_OUT', stockQuantity: null }
  const stockQuantity = stockOf(product)
  if (stockQuantity < quantity) return { ...priced, availability: 'INSUFFICIENT_STOCK', stockQuantity }
  return { ...priced, availability: 'AVAILABLE', stockQuantity: null }
}

/** 늦게 담은 것부터 돌려준다. 로그인 확인은 mock에서 하지 않는다. */
export async function getMockCart(email: string): Promise<Cart> {
  settleMockOrders()
  const items = linesOf(email).map(toCartItem).reverse()
  return { items, itemCount: items.length }
}

/**
 * 담기를 받을 때의 판정 순서로 따진다. 로그인 확인은 mock에서 하지 않는다.
 * 겹친 요청이 하나씩 처리되도록 판정과 반영 사이에 기다리지 않는다.
 */
export async function addMockCartItem(
  email: string,
  { productId, quantity }: CartItemAddRequest,
): Promise<CartItemChange> {
  settleMockOrders()
  if (!isPositiveInteger(productId) || !Number.isInteger(quantity)) throw new CartError('INVALID_REQUEST')
  if (isOutOfRange(quantity)) throw new CartError('CART_QUANTITY_OUT_OF_RANGE')
  const product = findMockProduct(productId)
  if (!product || isHidden(product)) throw new CartError('CART_PRODUCT_NOT_FOR_SALE')
  if (looksSoldOut(product)) throw new CartError('CART_PRODUCT_SOLD_OUT')

  const lines = linesOf(email)
  const line = lines.find((l) => l.productId === productId)
  if (!line) {
    if (lines.length >= CART_CAPACITY) throw new CartError('CART_FULL')
    cartsByMember.set(email, [...lines, { productId, quantity }])
    return { productId, quantity, itemCount: lines.length + 1 }
  }
  if (isOutOfRange(line.quantity + quantity)) throw new CartError('CART_QUANTITY_OUT_OF_RANGE')
  line.quantity += quantity
  return { productId, quantity: line.quantity, itemCount: lines.length }
}

/** 상품이 살 수 있는지와 재고는 보지 않는다. 양의 정수가 아닌 상품 번호는 장바구니에 없는 상품이다. */
export async function changeMockCartItemQuantity(
  email: string,
  productId: number,
  { quantity }: CartItemQuantityRequest,
): Promise<CartItemChange> {
  if (!Number.isInteger(quantity)) throw new CartError('INVALID_REQUEST')
  if (isOutOfRange(quantity)) throw new CartError('CART_QUANTITY_OUT_OF_RANGE')
  const lines = linesOf(email)
  const line = lines.find((l) => l.productId === productId)
  if (!line) throw new CartError('CART_ITEM_NOT_FOUND')
  line.quantity = quantity
  return { productId, quantity, itemCount: lines.length }
}

/** 장바구니에 없는 상품 번호는 지운 것과 같다. */
export async function removeMockCartItems(email: string, productIds: readonly number[]): Promise<CartItemCount> {
  if (!Array.isArray(productIds) || productIds.length === 0 || !productIds.every(isPositiveInteger)) {
    throw new CartError('INVALID_REQUEST')
  }
  const rest = linesOf(email).filter(({ productId }) => !productIds.includes(productId))
  cartsByMember.set(email, rest)
  return { itemCount: rest.length }
}

/** 결제가 완료된 주문의 품목을 주문 수량만큼 뺀다. 장바구니 수량이 주문 수량 이하면 그 상품이 없어진다. */
export function subtractOrderedItems(email: string, orderedItems: readonly MockCartLine[]): void {
  const rest = linesOf(email).map(({ productId, quantity }) => {
    const ordered = orderedItems.find((i) => i.productId === productId)
    return { productId, quantity: quantity - (ordered?.quantity ?? 0) }
  })
  cartsByMember.set(
    email,
    rest.filter(({ quantity }) => quantity > 0),
  )
}
