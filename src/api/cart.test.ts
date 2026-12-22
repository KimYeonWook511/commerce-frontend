import { describe, expect, it } from 'vitest'
import {
  CART_ERROR_CODES,
  CartError,
  classifyCartChangeError,
  classifyCartQueryError,
  parseCart,
  parseCartItemChange,
  parseCartItemCount,
} from './cart'
import { MalformedResponseError } from './errors'

const ITEM = {
  productId: 1,
  name: '셔츠',
  imageUrl: 'https://example.com/shirt.jpg',
  price: 29000,
  quantity: 2,
  lineAmount: 58000,
  availability: 'AVAILABLE',
  stockQuantity: null,
}

const DISCONTINUED_ITEM = {
  ...ITEM,
  productId: 2,
  imageUrl: null,
  price: null,
  lineAmount: null,
  availability: 'DISCONTINUED',
}

const INSUFFICIENT_ITEM = { ...ITEM, productId: 3, availability: 'INSUFFICIENT_STOCK', stockQuantity: 1 }

const CHANGES = ['add', 'changeQuantity', 'remove'] as const

const responseWithoutCode = () =>
  Object.assign(new Error('Request failed with status code 502'), {
    response: { status: 502, data: '<html>Bad Gateway</html>' },
  })

describe('요청별 오류 코드', () => {
  it.each([
    ['get', ['UNAUTHORIZED', 'INTERNAL_ERROR']],
    [
      'add',
      [
        'UNAUTHORIZED',
        'INVALID_REQUEST',
        'CART_QUANTITY_OUT_OF_RANGE',
        'CART_PRODUCT_NOT_FOR_SALE',
        'CART_PRODUCT_SOLD_OUT',
        'CART_FULL',
        'INTERNAL_ERROR',
      ],
    ],
    [
      'changeQuantity',
      ['UNAUTHORIZED', 'INVALID_REQUEST', 'CART_QUANTITY_OUT_OF_RANGE', 'CART_ITEM_NOT_FOUND', 'INTERNAL_ERROR'],
    ],
    ['remove', ['UNAUTHORIZED', 'INVALID_REQUEST', 'INTERNAL_ERROR']],
  ] as const)('%s 요청은 계약에서 그 요청에 오는 코드만 계약 오류로 본다', (request, codes) => {
    expect([...CART_ERROR_CODES[request]].sort()).toEqual([...codes].sort())
  })
})

describe('조회 오류 분류', () => {
  it.each([
    ['응답 없음', new Error('Network Error')],
    ['code를 싣지 않은 오류 응답', responseWithoutCode()],
    ['code가 빈 오류 응답', new CartError('')],
    ['INTERNAL_ERROR', new CartError('INTERNAL_ERROR')],
  ])('%s은 조회 실패다', (_, error) => {
    expect(classifyCartQueryError(error)).toEqual({ kind: 'failed' })
  })

  it('UNAUTHORIZED는 로그인 필요다', () => {
    expect(classifyCartQueryError(new CartError('UNAUTHORIZED'))).toEqual({ kind: 'unauthorized' })
  })

  it.each([
    ['어느 계약에도 없는 code', new CartError('SOMETHING_NEW')],
    ['다른 요청에만 있는 code', new CartError('INVALID_REQUEST')],
    ['모양이 어긋난 성공 응답', new MalformedResponseError()],
  ])('%s은 그 밖이다', (_, error) => {
    expect(classifyCartQueryError(error)).toEqual({ kind: 'other' })
  })
})

describe('담기·수량 변경·삭제 오류 분류', () => {
  it.each(CHANGES)('%s 요청이 응답을 못 받았거나 INTERNAL_ERROR를 받으면 결과를 모르고 계약 밖 응답이 아니다', (request) => {
    const errors = [
      new Error('Network Error'),
      responseWithoutCode(),
      new CartError(''),
      new CartError('INTERNAL_ERROR'),
    ]
    for (const error of errors) {
      expect(classifyCartChangeError(request, error)).toEqual({ kind: 'unknown', outsideContract: false })
    }
  })

  it.each(CHANGES)('%s 요청이 받은 UNAUTHORIZED는 로그인 필요다', (request) => {
    expect(classifyCartChangeError(request, new CartError('UNAUTHORIZED'))).toEqual({ kind: 'unauthorized' })
  })

  it.each([
    ['add', 'SOMETHING_NEW'],
    ['changeQuantity', 'SOMETHING_NEW'],
    ['remove', 'SOMETHING_NEW'],
    ['add', 'CART_ITEM_NOT_FOUND'],
    ['changeQuantity', 'CART_FULL'],
    ['changeQuantity', 'CART_PRODUCT_SOLD_OUT'],
    ['remove', 'CART_QUANTITY_OUT_OF_RANGE'],
    ['remove', 'CART_ITEM_NOT_FOUND'],
  ] as const)('%s 요청의 계약에 없는 %s는 결과를 모르고 계약 밖 응답이다', (request, code) => {
    expect(classifyCartChangeError(request, new CartError(code))).toEqual({ kind: 'unknown', outsideContract: true })
  })

  it.each(CHANGES)('%s 요청이 모양이 어긋난 성공 응답을 받으면 결과를 모르고 계약 밖 응답이다', (request) => {
    expect(classifyCartChangeError(request, new MalformedResponseError())).toEqual({
      kind: 'unknown',
      outsideContract: true,
    })
  })

  it.each([
    ['add', 'INVALID_REQUEST'],
    ['add', 'CART_QUANTITY_OUT_OF_RANGE'],
    ['add', 'CART_PRODUCT_NOT_FOR_SALE'],
    ['add', 'CART_PRODUCT_SOLD_OUT'],
    ['add', 'CART_FULL'],
    ['changeQuantity', 'INVALID_REQUEST'],
    ['changeQuantity', 'CART_QUANTITY_OUT_OF_RANGE'],
    ['changeQuantity', 'CART_ITEM_NOT_FOUND'],
    ['remove', 'INVALID_REQUEST'],
  ] as const)('%s 요청이 받은 계약의 %s는 그 code의 거부다', (request, code) => {
    expect(classifyCartChangeError(request, new CartError(code))).toEqual({ kind: 'rejected', code })
  })
})

describe('parseCart', () => {
  it('살 수 있는지 네 값의 상품을 받은 순서대로 돌려준다', () => {
    const cart = {
      items: [INSUFFICIENT_ITEM, DISCONTINUED_ITEM, ITEM, { ...ITEM, productId: 4, availability: 'SOLD_OUT' }],
      itemCount: 4,
    }
    expect(parseCart(cart)).toEqual(cart)
  })

  it('빈 장바구니를 돌려준다', () => {
    expect(parseCart({ items: [], itemCount: 0 })).toEqual({ items: [], itemCount: 0 })
  })

  it.each([
    ['사진이 없음', { ...ITEM, imageUrl: null }],
    ['수량이 1', { ...ITEM, quantity: 1 }],
    ['수량이 99', { ...ITEM, quantity: 99 }],
    ['재고 부족의 재고 수량이 0', { ...INSUFFICIENT_ITEM, stockQuantity: 0 }],
  ])('상품이 %s이어도 받은 대로 돌려준다', (_, item) => {
    expect(parseCart({ items: [item], itemCount: 1 })).toEqual({ items: [item], itemCount: 1 })
  })

  it('값끼리 맞지 않아도 받은 대로 돌려준다', () => {
    const cart = { items: [{ ...ITEM, lineAmount: 1 }, { ...INSUFFICIENT_ITEM, stockQuantity: 50 }], itemCount: 7 }
    expect(parseCart(cart)).toEqual(cart)
  })

  it('판매 종료인데 실려 온 가격·사진·줄 금액은 버린다', () => {
    const item = { ...DISCONTINUED_ITEM, imageUrl: ITEM.imageUrl, price: 29000, lineAmount: 58000 }
    expect(parseCart({ items: [item], itemCount: 1 })?.items).toEqual([DISCONTINUED_ITEM])
  })

  it('재고 부족이 아닌데 실려 온 재고 수량과 계약에 없는 필드는 버린다', () => {
    expect(parseCart({ items: [{ ...ITEM, stockQuantity: 50, category: '상의' }], itemCount: 1, total: 1 })).toEqual({
      items: [ITEM],
      itemCount: 1,
    })
  })

  it.each([
    ['본문이 없음', null],
    ['상품 목록이 배열이 아님', { items: ITEM, itemCount: 1 }],
    ['상품 목록이 빠짐', { itemCount: 0 }],
    ['장바구니 상품 수가 음수', { items: [], itemCount: -1 }],
    ['장바구니 상품 수가 정수가 아님', { items: [], itemCount: 0.5 }],
    ['장바구니 상품 수가 문자열', { items: [], itemCount: '0' }],
    ['장바구니 상품 수가 빠짐', { items: [] }],
    ['같은 상품 번호가 두 번 있음', { items: [ITEM, { ...ITEM, quantity: 3 }], itemCount: 2 }],
  ])('%s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parseCart(data)).toBeNull()
  })

  it.each([
    ['객체가 아님', null],
    ['상품 번호가 0', { ...ITEM, productId: 0 }],
    ['상품 번호가 문자열', { ...ITEM, productId: '1' }],
    ['이름이 없음', { ...ITEM, name: undefined }],
    ['수량이 0', { ...ITEM, quantity: 0 }],
    ['수량이 100', { ...ITEM, quantity: 100 }],
    ['수량이 정수가 아님', { ...ITEM, quantity: 1.5 }],
    ['살 수 있는지가 모르는 값', { ...ITEM, availability: 'PREORDER' }],
    ['살 수 있는지가 빠짐', { ...ITEM, availability: undefined }],
    ['사진 주소가 숫자', { ...ITEM, imageUrl: 1 }],
    ['사진 주소가 빠짐', { ...ITEM, imageUrl: undefined }],
    ['가격이 null', { ...ITEM, price: null }],
    ['가격이 0', { ...ITEM, price: 0 }],
    ['품절인데 줄 금액이 null', { ...ITEM, availability: 'SOLD_OUT', lineAmount: null }],
    ['줄 금액이 정수가 아님', { ...ITEM, lineAmount: 580.5 }],
    ['재고 부족인데 재고 수량이 null', { ...INSUFFICIENT_ITEM, stockQuantity: null }],
    ['재고 부족인데 재고 수량이 음수', { ...INSUFFICIENT_ITEM, stockQuantity: -1 }],
    ['판매 종료인데 수량이 0', { ...DISCONTINUED_ITEM, quantity: 0 }],
  ])('상품 하나가 %s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, item) => {
    expect(parseCart({ items: [{ ...ITEM, productId: 9 }, item], itemCount: 2 })).toBeNull()
  })
})

describe('parseCartItemChange', () => {
  it('보낸 상품 번호의 장바구니 수량과 장바구니 상품 수를 돌려준다', () => {
    expect(parseCartItemChange({ productId: 1, quantity: 5, itemCount: 2, x: 1 }, 1)).toEqual({
      productId: 1,
      quantity: 5,
      itemCount: 2,
    })
  })

  it.each([
    ['본문이 없음', null],
    ['상품 번호가 보낸 것과 다름', { productId: 2, quantity: 5, itemCount: 2 }],
    ['수량이 0', { productId: 1, quantity: 0, itemCount: 2 }],
    ['수량이 100', { productId: 1, quantity: 100, itemCount: 2 }],
    ['수량이 정수가 아님', { productId: 1, quantity: 1.5, itemCount: 2 }],
    ['장바구니 상품 수가 음수', { productId: 1, quantity: 5, itemCount: -1 }],
    ['장바구니 상품 수가 빠짐', { productId: 1, quantity: 5 }],
  ])('%s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parseCartItemChange(data, 1)).toBeNull()
  })
})

describe('parseCartItemCount', () => {
  it.each([0, 3])('장바구니 상품 수 %d을 돌려준다', (itemCount) => {
    expect(parseCartItemCount({ itemCount })).toEqual({ itemCount })
  })

  it.each([
    ['본문이 없음', null],
    ['장바구니 상품 수가 음수', { itemCount: -1 }],
    ['장바구니 상품 수가 정수가 아님', { itemCount: 1.5 }],
    ['장바구니 상품 수가 문자열', { itemCount: '1' }],
    ['장바구니 상품 수가 빠짐', {}],
  ])('%s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parseCartItemCount(data)).toBeNull()
  })
})
