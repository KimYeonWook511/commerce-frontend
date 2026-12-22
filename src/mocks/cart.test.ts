import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CartError, parseCart } from '../api/cart'
import {
  addMockCartItem,
  changeMockCartItemQuantity,
  fillMockCart,
  getMockCart,
  removeMockCartItems,
  resetMockCarts,
} from './cart'
import { createMockOrder, resetMockOrders, setMockOrderOptions } from './orders'
import { addMockProduct, changeMockProduct, findMockProduct, getMockProduct, resetMockProducts } from './products'

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'

/** 처음부터 있는 상품이다. 셔츠 29,000원 재고 50, 바지 79,000원 재고 40, 블레이저 자리의 코트 159,000원 재고 20. */
const SHIRT = 1
const PANTS = 3
const BLAZER = 5
const UNKNOWN_PRODUCT = 999

beforeEach(() => {
  vi.useFakeTimers()
  resetMockCarts()
  resetMockOrders()
  resetMockProducts()
})

afterEach(() => {
  vi.useRealTimers()
})

const add = (productId: number, quantity: number, email = BUYER) => addMockCartItem(email, { productId, quantity })

const change = (productId: number, quantity: number, email = BUYER) =>
  changeMockCartItemQuantity(email, productId, { quantity })

const linesOf = async (email = BUYER) =>
  (await getMockCart(email)).items.map(({ productId, quantity }) => [productId, quantity])

const itemOf = async (productId: number) => (await getMockCart(BUYER)).items.find((i) => i.productId === productId)

/** 상품을 더하고 그 번호를 돌려준다. */
async function addProducts(count: number): Promise<number[]> {
  const base = await getMockProduct(SHIRT)
  const ids = Array.from({ length: count }, (_, index) => 101 + index)
  for (const productId of ids) addMockProduct({ ...base, productId, name: `상품 ${productId}` })
  return ids
}

/** 더한 상품으로 1개씩 채우고 채운 상품 번호를 돌려준다. */
async function fillWithNewProducts(count: number): Promise<number[]> {
  const ids = await addProducts(count)
  fillMockCart(
    BUYER,
    ids.map((productId) => ({ productId, quantity: 1 })),
  )
  return ids
}

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(CartError)
  expect((error as CartError).code).toBe(code)
}

/** 거부되고 장바구니가 그대로인지 본다. */
async function expectRejected(request: () => Promise<unknown>, code: string) {
  const before = await getMockCart(BUYER)
  await expectCode(request(), code)
  expect(await getMockCart(BUYER)).toEqual(before)
}

describe('담기', () => {
  it('처음에는 비어 있고, 담으면 그 상품의 수량과 장바구니 상품 수를 돌려준다', async () => {
    expect(await getMockCart(BUYER)).toEqual({ items: [], itemCount: 0 })

    expect(await add(SHIRT, 2)).toEqual({ productId: SHIRT, quantity: 2, itemCount: 1 })

    expect(await linesOf()).toEqual([[SHIRT, 2]])
  })

  it('담긴 상품을 또 담으면 수량이 더해지고 장바구니 상품 수는 그대로다', async () => {
    await add(SHIRT, 2)

    expect(await add(SHIRT, 3)).toEqual({ productId: SHIRT, quantity: 5, itemCount: 1 })

    expect(await linesOf()).toEqual([[SHIRT, 5]])
  })

  it('더한 수량이 99를 넘으면 범위 밖이고, 99까지는 담긴다', async () => {
    await add(SHIRT, 98)

    await expectRejected(() => add(SHIRT, 2), 'CART_QUANTITY_OUT_OF_RANGE')

    expect(await add(SHIRT, 1)).toMatchObject({ quantity: 99 })
  })

  it.each([0, -1, 100])('넣는 수량이 %d이면 범위 밖이다', async (quantity) => {
    await expectRejected(() => add(SHIRT, quantity), 'CART_QUANTITY_OUT_OF_RANGE')
  })

  it.each([1, 99])('넣는 수량이 %d이면 담긴다', async (quantity) => {
    expect(await add(SHIRT, quantity)).toEqual({ productId: SHIRT, quantity, itemCount: 1 })
  })

  it.each([
    ['판매 상태가 품절', { status: 'SOLD_OUT' }],
    ['재고 수량이 0', { stockQuantity: 0 }],
    ['재고 정보가 없음', { stockQuantity: undefined }],
  ])('%s인 상품은 품절이다', async (_, productChange) => {
    await add(PANTS, 1)
    changeMockProduct(SHIRT, productChange)

    await expectRejected(() => add(SHIRT, 1), 'CART_PRODUCT_SOLD_OUT')
  })

  it.each([
    ['판매 중지', { status: 'STOPPED' }],
    ['재고가 0인 판매 중지', { status: 'STOPPED', stockQuantity: 0 }],
    ['삭제', { deleted: true }],
    ['재고가 0인 삭제', { deleted: true, stockQuantity: 0 }],
  ])('%s 상품은 판매하지 않는 상품이다', async (_, productChange) => {
    await add(PANTS, 1)
    changeMockProduct(SHIRT, productChange)

    await expectRejected(() => add(SHIRT, 1), 'CART_PRODUCT_NOT_FOR_SALE')
  })

  it('없는 상품 번호도 판매하지 않는 상품이다', async () => {
    await add(PANTS, 1)

    await expectRejected(() => add(UNKNOWN_PRODUCT, 1), 'CART_PRODUCT_NOT_FOR_SALE')
  })

  it('재고보다 많이 담아도 담기고, 조회하면 재고 부족과 재고 수량이 보인다', async () => {
    changeMockProduct(SHIRT, { stockQuantity: 3 })

    expect(await add(SHIRT, 5)).toEqual({ productId: SHIRT, quantity: 5, itemCount: 1 })

    expect(await itemOf(SHIRT)).toMatchObject({ quantity: 5, availability: 'INSUFFICIENT_STOCK', stockQuantity: 3 })
  })

  it('판매 종료로 보이는 상품을 다시 담으면 거부되고 남은 상품은 그대로다', async () => {
    await add(SHIRT, 2)
    changeMockProduct(SHIRT, { status: 'STOPPED' })

    await expectRejected(() => add(SHIRT, 1), 'CART_PRODUCT_NOT_FOR_SALE')

    expect(await itemOf(SHIRT)).toMatchObject({ quantity: 2, availability: 'DISCONTINUED' })
  })

  it.each([
    ['상품 번호가 0', { productId: 0, quantity: 1 }],
    ['상품 번호가 정수가 아님', { productId: 1.5, quantity: 1 }],
    ['넣는 수량이 정수가 아님', { productId: SHIRT, quantity: 1.5 }],
    ['상품 번호가 0이고 넣는 수량도 0', { productId: 0, quantity: 0 }],
  ])('%s이면 잘못된 요청이다', async (_, body) => {
    await expectRejected(() => addMockCartItem(BUYER, body), 'INVALID_REQUEST')
  })
})

describe('가득 찬 장바구니', () => {
  it('20개가 담겼으면 새 상품은 거부되고 담긴 상품은 수량이 더해진다', async () => {
    const ids = await fillWithNewProducts(20)

    await expectRejected(() => add(SHIRT, 1), 'CART_FULL')

    expect(await add(ids[0], 2)).toEqual({ productId: ids[0], quantity: 3, itemCount: 20 })
  })

  it('19개가 담겼으면 스무 번째 상품이 담긴다', async () => {
    await fillWithNewProducts(19)

    expect(await add(SHIRT, 1)).toMatchObject({ itemCount: 20 })
  })

  it('25개가 담긴 장바구니도 그대로 조회되고, 6개를 지워 19개가 된 뒤에 새 상품이 담긴다', async () => {
    const ids = await fillWithNewProducts(25)
    const cart = await getMockCart(BUYER)
    expect(cart.itemCount).toBe(25)
    expect(cart.items).toHaveLength(25)

    await expectRejected(() => add(SHIRT, 1), 'CART_FULL')
    expect(await removeMockCartItems(BUYER, ids.slice(0, 5))).toEqual({ itemCount: 20 })
    await expectRejected(() => add(SHIRT, 1), 'CART_FULL')
    expect(await removeMockCartItems(BUYER, [ids[5]])).toEqual({ itemCount: 19 })

    expect(await add(SHIRT, 1)).toEqual({ productId: SHIRT, quantity: 1, itemCount: 20 })
  })
})

describe('조회', () => {
  it('늦게 담은 것부터 오고, 다시 담아도 자리가 그대로다', async () => {
    await add(SHIRT, 1)
    await add(PANTS, 1)
    await add(BLAZER, 1)
    await add(SHIRT, 1)

    expect(await getMockCart(BUYER)).toEqual({
      items: [
        {
          productId: BLAZER,
          name: '오버핏 트렌치코트',
          imageUrl: findMockProduct(BLAZER)?.imageUrl,
          price: 159000,
          quantity: 1,
          lineAmount: 159000,
          availability: 'AVAILABLE',
          stockQuantity: null,
        },
        {
          productId: PANTS,
          name: '와이드 데님 팬츠',
          imageUrl: findMockProduct(PANTS)?.imageUrl,
          price: 79000,
          quantity: 1,
          lineAmount: 79000,
          availability: 'AVAILABLE',
          stockQuantity: null,
        },
        {
          productId: SHIRT,
          name: '오버핏 코튼 티셔츠',
          imageUrl: findMockProduct(SHIRT)?.imageUrl,
          price: 29000,
          quantity: 2,
          lineAmount: 58000,
          availability: 'AVAILABLE',
          stockQuantity: null,
        },
      ],
      itemCount: 3,
    })
  })

  it('지웠다가 다시 담으면 새로 담은 것이다', async () => {
    await add(SHIRT, 1)
    await add(PANTS, 1)
    await removeMockCartItems(BUYER, [SHIRT])
    await add(SHIRT, 1)

    expect(await linesOf()).toEqual([
      [SHIRT, 1],
      [PANTS, 1],
    ])
  })

  it('여러 번 조회해도 같은 순서로 온다', async () => {
    await fillWithNewProducts(25)
    const first = await linesOf()

    expect(await linesOf()).toEqual(first)
    expect(await linesOf()).toEqual(first)
  })

  it('담은 뒤 바뀐 가격과 그 가격의 줄 금액이 온다', async () => {
    await add(SHIRT, 2)
    changeMockProduct(SHIRT, { price: 31000 })

    expect(await itemOf(SHIRT)).toMatchObject({ price: 31000, quantity: 2, lineAmount: 62000 })
  })

  it.each([
    ['판매 중지', { status: 'STOPPED' }],
    ['삭제', { deleted: true }],
    ['재고가 0인 판매 중지', { status: 'STOPPED', stockQuantity: 0 }],
  ])('담은 상품이 %s되면 판매 종료이고 지금 이름과 수량만 온다', async (_, productChange) => {
    await add(SHIRT, 2)
    changeMockProduct(SHIRT, { ...productChange, name: '바뀐 티셔츠' })

    expect(await itemOf(SHIRT)).toEqual({
      productId: SHIRT,
      name: '바뀐 티셔츠',
      imageUrl: null,
      price: null,
      quantity: 2,
      lineAmount: null,
      availability: 'DISCONTINUED',
      stockQuantity: null,
    })
  })

  it.each([
    ['판매 상태가 품절', { status: 'SOLD_OUT' }, 'SOLD_OUT', null],
    ['재고가 0', { stockQuantity: 0 }, 'SOLD_OUT', null],
    ['재고 정보가 없음', { stockQuantity: undefined }, 'SOLD_OUT', null],
    ['재고가 장바구니 수량보다 적음', { stockQuantity: 1 }, 'INSUFFICIENT_STOCK', 1],
    ['재고가 장바구니 수량과 같음', { stockQuantity: 2 }, 'AVAILABLE', null],
  ])('담은 상품의 %s이면 살 수 있는지가 그에 맞게 온다', async (_, productChange, availability, stockQuantity) => {
    await add(SHIRT, 2)
    changeMockProduct(SHIRT, productChange)

    expect(await itemOf(SHIRT)).toMatchObject({ availability, stockQuantity, price: 29000, quantity: 2, lineAmount: 58000 })
  })

  it('만료된 주문이 잡고 있던 재고를 돌려준 뒤의 값으로 보고, 그 상품을 담을 수 있다', async () => {
    changeMockProduct(SHIRT, { stockQuantity: 2 })
    await add(SHIRT, 1)
    setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    await createMockOrder(
      OTHER_BUYER,
      { items: [{ productId: SHIRT, quantity: 2 }], expectedAmount: 58000, orderSource: 'DIRECT' },
      'order-1',
    )
    expect(await itemOf(SHIRT)).toMatchObject({ availability: 'SOLD_OUT' })

    vi.advanceTimersByTime(60_000)

    expect(await add(SHIRT, 1)).toMatchObject({ quantity: 2 })
    expect(await itemOf(SHIRT)).toMatchObject({ availability: 'AVAILABLE' })
  })

  it('살 수 있는지 네 값이 모두 있는 응답이 계약의 모양과 맞는다', async () => {
    for (const productId of [1, 2, 3, 4]) await add(productId, 2)
    changeMockProduct(2, { status: 'SOLD_OUT' })
    changeMockProduct(3, { stockQuantity: 1 })
    changeMockProduct(4, { deleted: true })
    const cart = await getMockCart(BUYER)

    expect(cart.items.map((i) => i.availability)).toEqual(['DISCONTINUED', 'INSUFFICIENT_STOCK', 'SOLD_OUT', 'AVAILABLE'])
    expect(parseCart(cart)).toEqual(cart)
  })

  it('받은 값을 고쳐도 장바구니가 바뀌지 않는다', async () => {
    await add(SHIRT, 2)
    const cart = await getMockCart(BUYER)
    cart.items[0].quantity = 9
    cart.items.pop()

    expect(await linesOf()).toEqual([[SHIRT, 2]])
  })

  it('다른 곳에서 지운 상품은 다음 조회에 없다', async () => {
    await add(SHIRT, 1)
    await add(PANTS, 1)
    expect(await linesOf()).toHaveLength(2)

    await removeMockCartItems(BUYER, [SHIRT])

    expect(await linesOf()).toEqual([[PANTS, 1]])
  })
})

describe('수량 변경', () => {
  it('바꾼 수량과 장바구니 상품 수를 돌려준다', async () => {
    await add(SHIRT, 5)
    await add(PANTS, 1)

    expect(await change(SHIRT, 2)).toEqual({ productId: SHIRT, quantity: 2, itemCount: 2 })

    expect(await linesOf()).toEqual([
      [PANTS, 1],
      [SHIRT, 2],
    ])
  })

  it.each([0, 100])('%d으로 바꾸면 범위 밖이고 그대로다', async (quantity) => {
    await add(SHIRT, 5)

    await expectRejected(() => change(SHIRT, quantity), 'CART_QUANTITY_OUT_OF_RANGE')
  })

  it('판매 종료인 상품의 수량도, 재고보다 큰 수량으로도 바꿀 수 있다', async () => {
    await add(SHIRT, 5)
    await add(PANTS, 1)
    changeMockProduct(SHIRT, { status: 'STOPPED' })

    expect(await change(SHIRT, 3)).toMatchObject({ quantity: 3 })
    expect(await change(PANTS, 41)).toMatchObject({ quantity: 41 })

    expect(await itemOf(PANTS)).toMatchObject({ availability: 'INSUFFICIENT_STOCK', stockQuantity: 40 })
  })

  it.each([PANTS, UNKNOWN_PRODUCT, 0, -1, 1.5])('장바구니에 없는 상품 번호 %d이면 찾을 수 없다', async (productId) => {
    await add(SHIRT, 5)

    await expectRejected(() => change(productId, 2), 'CART_ITEM_NOT_FOUND')
  })

  it('바꿀 수량이 정수가 아니면 잘못된 요청이다', async () => {
    await add(SHIRT, 5)

    await expectRejected(() => change(SHIRT, 1.5), 'INVALID_REQUEST')
  })
})

describe('삭제', () => {
  beforeEach(async () => {
    await add(SHIRT, 1)
    await add(PANTS, 1)
    await add(BLAZER, 1)
  })

  it.each([
    ['두 상품', [SHIRT, PANTS]],
    ['장바구니에 없는 번호가 섞인 두 상품', [SHIRT, UNKNOWN_PRODUCT, PANTS]],
    ['같은 번호가 두 번 온 두 상품', [SHIRT, PANTS, SHIRT]],
  ])('%s을 한 번에 지우면 나머지만 남는다', async (_, productIds) => {
    expect(await removeMockCartItems(BUYER, productIds)).toEqual({ itemCount: 1 })

    expect(await linesOf()).toEqual([[BLAZER, 1]])
  })

  it.each([
    ['하나도 없으면', []],
    ['양의 정수가 아닌 것이 섞이면', [SHIRT, 0]],
  ])('상품 번호가 %s 잘못된 요청이고 아무것도 지워지지 않는다', async (_, productIds) => {
    await expectRejected(() => removeMockCartItems(BUYER, productIds), 'INVALID_REQUEST')
  })

  it('25개를 한 번에 모두 지울 수 있다', async () => {
    const ids = await fillWithNewProducts(25)

    expect(await removeMockCartItems(BUYER, ids)).toEqual({ itemCount: 0 })

    expect(await getMockCart(BUYER)).toEqual({ items: [], itemCount: 0 })
  })
})

describe('회원마다 나뉜 장바구니', () => {
  it('다른 회원의 조회에 보이지 않고, 다른 회원의 수량 변경과 삭제로 바뀌지 않는다', async () => {
    await add(SHIRT, 2)

    expect(await getMockCart(OTHER_BUYER)).toEqual({ items: [], itemCount: 0 })
    await expectCode(change(SHIRT, 9, OTHER_BUYER), 'CART_ITEM_NOT_FOUND')
    expect(await removeMockCartItems(OTHER_BUYER, [SHIRT])).toEqual({ itemCount: 0 })
    await add(SHIRT, 7, OTHER_BUYER)
    await change(SHIRT, 8, OTHER_BUYER)

    expect(await linesOf()).toEqual([[SHIRT, 2]])
    expect(await linesOf(OTHER_BUYER)).toEqual([[SHIRT, 8]])
  })
})

describe('기다리지 않고 잇달아 보낸 담기', () => {
  it('같은 상품 50개와 60개는 먼저 보낸 것만 담긴다', async () => {
    const first = add(SHIRT, 50)
    const second = add(SHIRT, 60)

    await expectCode(second, 'CART_QUANTITY_OUT_OF_RANGE')
    expect(await first).toEqual({ productId: SHIRT, quantity: 50, itemCount: 1 })
    expect(await linesOf()).toEqual([[SHIRT, 50]])
  })

  it('19개가 담겼을 때 새 상품 둘은 먼저 보낸 것만 담긴다', async () => {
    await fillWithNewProducts(19)

    const first = add(SHIRT, 1)
    const second = add(PANTS, 1)

    await expectCode(second, 'CART_FULL')
    expect(await first).toMatchObject({ productId: SHIRT, itemCount: 20 })
    expect((await getMockCart(BUYER)).itemCount).toBe(20)
  })
})

describe('거부 이유가 겹칠 때', () => {
  it('가득 찬 장바구니에 품절인 새 상품을 담으면 품절이다', async () => {
    await fillWithNewProducts(20)
    changeMockProduct(SHIRT, { status: 'SOLD_OUT' })

    await expectRejected(() => add(SHIRT, 1), 'CART_PRODUCT_SOLD_OUT')
  })

  it('더하면 99를 넘는 상품이 품절이면 품절이다', async () => {
    await add(SHIRT, 98)
    changeMockProduct(SHIRT, { stockQuantity: 0 })

    await expectRejected(() => add(SHIRT, 2), 'CART_PRODUCT_SOLD_OUT')
  })

  it('넣는 수량이 범위 밖이면 상품이 없어도 범위 밖이다', async () => {
    await expectRejected(() => add(UNKNOWN_PRODUCT, 0), 'CART_QUANTITY_OUT_OF_RANGE')
  })

  it('장바구니에 없는 상품의 수량을 0으로 바꾸면 범위 밖이다', async () => {
    await expectRejected(() => change(SHIRT, 0), 'CART_QUANTITY_OUT_OF_RANGE')
  })
})
