import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../store/authStore'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../test/authServer'
import {
  ADD_CART_ITEM,
  CHANGE_CART_ITEM_QUANTITY,
  GET_CART,
  REMOVE_CART_ITEMS,
  addedCartItemAnswer,
  cartAnswer,
  cartErrorAnswer,
  changedCartItemAnswer,
  removedCartItemsAnswer,
} from '../test/cart'
import { loginAnswer, memberIdOf, signIn, signOut } from '../test/member'
import {
  CART_ERROR_CODES,
  CartError,
  addCartItem,
  changeCartItemQuantity,
  classifyCartChangeError,
  classifyCartQueryError,
  getCart,
  parseCart,
  parseCartItemChange,
  parseCartItemCount,
  removeCartItems,
} from './cart'
import { LoginError } from './client'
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
    ['get', ['INTERNAL_ERROR']],
    [
      'add',
      [
        'INVALID_REQUEST',
        'CART_QUANTITY_OUT_OF_RANGE',
        'CART_PRODUCT_NOT_FOR_SALE',
        'CART_PRODUCT_SOLD_OUT',
        'CART_FULL',
        'INTERNAL_ERROR',
      ],
    ],
    ['changeQuantity', ['INVALID_REQUEST', 'CART_QUANTITY_OUT_OF_RANGE', 'CART_ITEM_NOT_FOUND', 'INTERNAL_ERROR']],
    ['remove', ['INVALID_REQUEST', 'INTERNAL_ERROR']],
  ] as const)('%s 요청은 계약에서 그 요청에 오는 코드 가운데 로그인이 필요하다는 것만 빼고 계약 오류로 본다', (request, codes) => {
    expect([...CART_ERROR_CODES[request]].sort()).toEqual([...codes].sort())
  })
})

describe('조회 오류 분류', () => {
  it.each([
    ['응답 없음', new Error('Network Error')],
    ['code를 싣지 않은 오류 응답', responseWithoutCode()],
    ['code가 빈 오류 응답', new CartError('')],
    ['INTERNAL_ERROR', new CartError('INTERNAL_ERROR')],
    ['로그인이 끝남', new LoginError('ended')],
    ['다른 로그인으로 바뀜', new LoginError('changed')],
    ['로그인을 확인하지 못함', new LoginError('unavailable')],
  ])('%s은 조회 실패다', (_, error) => {
    expect(classifyCartQueryError(error)).toEqual({ kind: 'failed' })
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

  it.each(CHANGES)('%s 요청은 로그인이 끝났을 때만 로그인이 끝남이고, 로그인이 바뀌었거나 확인하지 못했으면 결과를 모른다', (request) => {
    expect(classifyCartChangeError(request, new LoginError('ended'))).toEqual({ kind: 'loginEnded' })
    for (const reason of ['changed', 'unavailable'] as const) {
      expect(classifyCartChangeError(request, new LoginError(reason))).toEqual({ kind: 'unknown', outsideContract: false })
    }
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

describe('서버로 보내는 장바구니 요청', () => {
  const BUYER = 'buyer@example.com'
  const OTHER = 'other@example.com'
  const BUYER_ID = memberIdOf(BUYER)
  const REISSUE = '/auth/reissue'
  const CART = { items: [INSUFFICIENT_ITEM, DISCONTINUED_ITEM, ITEM], itemCount: 3 }
  const CHANGE = { productId: 1, quantity: 5, itemCount: 2 }
  const COUNT = { itemCount: 1 }

  const REQUESTS = {
    조회: {
      kind: 'get',
      path: GET_CART,
      url: '/cart',
      status: 200,
      answer: cartAnswer,
      data: CART,
      send: (): Promise<unknown> => getCart(BUYER_ID),
    },
    담기: {
      kind: 'add',
      path: ADD_CART_ITEM,
      url: '/cart/items',
      status: 201,
      answer: addedCartItemAnswer,
      data: CHANGE,
      send: (): Promise<unknown> => addCartItem(BUYER_ID, { productId: 1, quantity: 3 }),
    },
    '수량 변경': {
      kind: 'changeQuantity',
      path: CHANGE_CART_ITEM_QUANTITY,
      url: '/cart/items/1',
      status: 200,
      answer: changedCartItemAnswer,
      data: CHANGE,
      send: (): Promise<unknown> => changeCartItemQuantity(BUYER_ID, 1, 5),
    },
    삭제: {
      kind: 'remove',
      path: REMOVE_CART_ITEMS,
      url: '/cart/items?productIds=1,2,3',
      status: 200,
      answer: removedCartItemsAnswer,
      data: COUNT,
      send: (): Promise<unknown> => removeCartItems(BUYER_ID, [1, 2, 3]),
    },
  } as const
  type RequestName = keyof typeof REQUESTS
  const REQUEST_NAMES = Object.keys(REQUESTS) as RequestName[]

  const UNAUTHORIZED = cartErrorAnswer('UNAUTHORIZED')

  const reissueAnswer = (email: string, accessToken: string): Answer => {
    const answer = loginAnswer(email)
    if (answer === NO_ANSWER) throw new Error('로그인 응답이 없습니다')
    const body = answer.body as { data: object }
    return { ...answer, body: { ...body, data: { ...body.data, accessToken } } }
  }
  const REISSUED = reissueAnswer(BUYER, 'reissued-access-token')

  const sentUrls = () => sentRequests().map(({ url }) => url.replace(import.meta.env.VITE_API_BASE_URL ?? '', ''))

  const errorOf = async (request: Promise<unknown>): Promise<Error> => {
    const error = await request.then(
      () => null,
      (reason: unknown) => reason,
    )
    if (!(error instanceof Error)) throw new Error('오류로 끝나지 않았습니다')
    return error
  }

  /** 정한 답을 차례로 받은 요청의 오류 */
  const errorFrom = (name: RequestName, ...answers: (Answer | Handler)[]) => {
    answerWith(REQUESTS[name].path, ...answers)
    return errorOf(REQUESTS[name].send())
  }

  beforeEach(() => {
    localStorage.clear()
    signIn(BUYER)
  })

  afterEach(() => {
    vi.useRealTimers()
    signOut()
  })

  describe('보내고 받는 것', () => {
    it('조회는 본문 없이 보내고 살 수 있는지마다 빠지거나 더해진 값을 받은 대로 돌려준다', async () => {
      const cart = { items: [...CART.items, { ...ITEM, productId: 4, availability: 'SOLD_OUT' }], itemCount: 4 }
      answerWith(GET_CART, cartAnswer(cart))

      await expect(getCart(BUYER_ID)).resolves.toEqual(cart)
      expect(sentUrls()).toEqual(['/cart'])
      expect(sentRequests()[0]).toMatchObject({ method: 'GET', headers: { authorization: 'Bearer test-access-token' } })
      expect(sentRequests()[0].body).toBeUndefined()
    })

    it('상품이 25개인 장바구니도 모두 돌려준다', async () => {
      const items = Array.from({ length: 25 }, (_, index) => ({ ...ITEM, productId: 25 - index }))
      answerWith(GET_CART, cartAnswer({ items, itemCount: 25 }))

      await expect(getCart(BUYER_ID)).resolves.toEqual({ items, itemCount: 25 })
    })

    it('담기는 상품 번호와 넣는 수량을 싣고 장바구니 수량과 장바구니 상품 수를 돌려준다', async () => {
      answerWith(ADD_CART_ITEM, addedCartItemAnswer({ productId: 1, quantity: 5, itemCount: 2 }))

      await expect(addCartItem(BUYER_ID, { productId: 1, quantity: 3 })).resolves.toEqual({
        productId: 1,
        quantity: 5,
        itemCount: 2,
      })
      expect(sentUrls()).toEqual(['/cart/items'])
      expect(sentRequests()[0]).toMatchObject({ method: 'POST', headers: { authorization: 'Bearer test-access-token' } })
      expect(sentRequests()[0].body).toEqual({ productId: 1, quantity: 3 })
    })

    it('수량 변경은 상품 번호의 주소로 바꿀 수량을 싣고 장바구니 수량과 장바구니 상품 수를 돌려준다', async () => {
      answerWith(CHANGE_CART_ITEM_QUANTITY, changedCartItemAnswer({ productId: 7, quantity: 4, itemCount: 2 }))

      await expect(changeCartItemQuantity(BUYER_ID, 7, 4)).resolves.toEqual({ productId: 7, quantity: 4, itemCount: 2 })
      expect(sentUrls()).toEqual(['/cart/items/7'])
      expect(sentRequests()[0]).toMatchObject({ method: 'PATCH', headers: { authorization: 'Bearer test-access-token' } })
      expect(sentRequests()[0].body).toEqual({ quantity: 4 })
    })

    it('삭제는 상품 번호 여러 개를 쉼표로 이은 한 요청으로 보내고 장바구니 상품 수를 돌려준다', async () => {
      answerWith(REMOVE_CART_ITEMS, removedCartItemsAnswer({ itemCount: 0 }))

      await expect(removeCartItems(BUYER_ID, [3, 1, 12])).resolves.toEqual({ itemCount: 0 })
      expect(sentUrls()).toEqual(['/cart/items?productIds=3,1,12'])
      expect(sentRequests()[0]).toMatchObject({
        method: 'DELETE',
        headers: { authorization: 'Bearer test-access-token' },
      })
      expect(sentRequests()[0].body).toBeUndefined()
    })

    it.each(['담기', '수량 변경'] as const)(
      '%s의 응답에서 장바구니 수량이 1 이상인데 장바구니 상품 수가 0이어도 받아들인다',
      async (name) => {
        const { path, answer, send } = REQUESTS[name]
        answerWith(path, answer({ ...CHANGE, itemCount: 0 }))

        await expect(send()).resolves.toEqual({ ...CHANGE, itemCount: 0 })
      },
    )
  })

  describe('로그인이 필요하다는 응답', () => {
    it.each(REQUEST_NAMES)('%s 요청은 재발급 뒤 같은 내용으로 한 번만 다시 나간다', async (name) => {
      const { path, url, answer, data, send } = REQUESTS[name]
      answerWith(path, UNAUTHORIZED, answer(data))
      answerWith(REISSUE, REISSUED)

      await expect(send()).resolves.toEqual(data)
      expect(sentUrls()).toEqual([url, REISSUE, url])
      const [first, , second] = sentRequests()
      expect(second).toEqual({
        ...first,
        headers: { ...first.headers, authorization: 'Bearer reissued-access-token' },
      })
    })

    it.each(REQUEST_NAMES)('%s 요청은 다시 보낸 것도 거부되면 더 보내지 않고 로그인을 확인하지 못한 것으로 끝난다', async (name) => {
      const { url } = REQUESTS[name]
      answerWith(REISSUE, REISSUED)

      expect(await errorFrom(name, UNAUTHORIZED, UNAUTHORIZED)).toMatchObject({
        name: 'LoginError',
        reason: 'unavailable',
      })
      expect(sentUrls()).toEqual([url, REISSUE, url])
    })

    it.each(REQUEST_NAMES)('%s 요청은 재발급이 거부되면 로그인이 끝났다는 오류로 끝난다', async (name) => {
      vi.useFakeTimers()
      handleWith(REISSUE, async () => ({ status: 401, body: { code: 'REFRESH_TOKEN_REJECTED' } }))
      const error = errorFrom(name, UNAUTHORIZED)
      await vi.runAllTimersAsync()

      expect(await error).toMatchObject({ name: 'LoginError', reason: 'ended' })
      expect(sentUrls().filter((url) => url !== REISSUE)).toEqual([REQUESTS[name].url])
    })

    it.each(REQUEST_NAMES)('%s 요청은 재발급의 답을 받지 못하면 로그인을 확인하지 못한 것으로 끝난다', async (name) => {
      vi.useFakeTimers()
      handleWith(REISSUE, async () => NO_ANSWER)
      const error = errorFrom(name, UNAUTHORIZED)
      await vi.runAllTimersAsync()

      expect(await error).toMatchObject({ name: 'LoginError', reason: 'unavailable' })
      expect(sentUrls().filter((url) => url !== REISSUE)).toEqual([REQUESTS[name].url])
    })
  })

  describe('회원이 바뀜', () => {
    /** 재발급의 답이 오는 동안 다른 회원으로 로그인한다. */
    const changeMemberDuringReissue = () =>
      handleWith(REISSUE, async () => {
        signIn(OTHER)
        return REISSUED
      })

    it.each(REQUEST_NAMES)('%s 요청은 보내기 전에 다른 회원으로 바뀌었으면 나가지 않는다', async (name) => {
      signIn(OTHER)

      expect(await errorOf(REQUESTS[name].send())).toMatchObject({ name: 'LoginError', reason: 'changed' })
      expect(sentRequests()).toHaveLength(0)
    })

    it.each(REQUEST_NAMES)('%s 요청은 첫 전송 전의 재발급을 기다리는 동안 다른 회원으로 바뀌면 나가지 않는다', async (name) => {
      useAuthStore.setState({ accessTokenExpiresAt: 0 })
      changeMemberDuringReissue()

      expect(await errorOf(REQUESTS[name].send())).toMatchObject({ name: 'LoginError', reason: 'changed' })
      expect(sentUrls()).toEqual([REISSUE])
    })

    it.each(REQUEST_NAMES)('%s 요청은 거부된 뒤의 재발급을 기다리는 동안 다른 회원으로 바뀌면 다시 나가지 않는다', async (name) => {
      changeMemberDuringReissue()

      expect(await errorFrom(name, UNAUTHORIZED)).toMatchObject({ name: 'LoginError', reason: 'changed' })
      expect(sentUrls()).toEqual([REQUESTS[name].url, REISSUE])
    })
  })

  describe('응답을 받지 못함', () => {
    it.each(REQUEST_NAMES)('%s 요청은 10초 동안 응답이 없으면 응답을 받지 못한 것으로 끝나고 다시 나가지 않는다', async (name) => {
      vi.useFakeTimers()
      const settled = vi.fn()
      const error = errorFrom(name, NO_ANSWER)
      void error.then(settled)

      await vi.advanceTimersByTimeAsync(9_999)
      expect(settled).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      expect(await error).toMatchObject({ name: 'NoResponseError' })
      await vi.runAllTimersAsync()
      expect(sentRequests()).toHaveLength(1)
    })

    it.each([
      ['끊긴 연결', disconnect],
      ['본문이 없는 503', { status: 503 }],
      ['본문이 HTML인 502', { status: 502, body: '<!doctype html>' }],
      ['code가 없는 500', { status: 500, body: { message: '실패' } }],
      ['code가 빈 문자열인 400', { status: 400, body: { code: '' } }],
    ] satisfies [string, Answer | Handler][])('%s은 모든 요청에서 응답을 받지 못한 것이고 다시 나가지 않는다', async (_, answer) => {
      for (const name of REQUEST_NAMES) {
        expect(await errorFrom(name, answer)).toMatchObject({ name: 'NoResponseError' })
      }
      expect(sentUrls()).toEqual(REQUEST_NAMES.map((name) => REQUESTS[name].url))
    })
  })

  describe('code가 있는 오류 응답', () => {
    const CODES = REQUEST_NAMES.flatMap((name) =>
      [...CART_ERROR_CODES[REQUESTS[name].kind], 'SOMETHING_NEW'].map((code) => [name, code] as const),
    )

    it.each(CODES)('%s 요청이 %s를 받으면 그 code의 오류로 끝나고 다시 나가지 않는다', async (name, code) => {
      const error = await errorFrom(name, cartErrorAnswer(code))

      expect(error).toBeInstanceOf(CartError)
      expect(error).toMatchObject({ code })
      expect(sentUrls()).toEqual([REQUESTS[name].url])
    })
  })

  describe('응답 검사', () => {
    it.each(REQUEST_NAMES)('%s 요청은 정한 상태, code SUCCESS, data가 모두 맞을 때만 받아들인다', async (name) => {
      const { status, answer, data } = REQUESTS[name]
      const answers: Answer[] = [
        { status: status === 201 ? 200 : 201, body: { code: 'SUCCESS', message: '성공', data } },
        { status, body: { code: 'OK', message: '성공', data } },
        { status, body: { data } },
        { status },
        answer(null),
        answer({ ...data, itemCount: -1 }),
      ]
      for (const wrong of answers) {
        expect(await errorFrom(name, wrong)).toMatchObject({ name: 'MalformedResponseError' })
      }
      expect(sentRequests()).toHaveLength(answers.length)
    })

    it.each(['담기', '수량 변경'] as const)('%s의 응답이 보낸 것과 다른 상품 번호이면 받아들이지 않는다', async (name) => {
      const wrong = REQUESTS[name].answer({ ...CHANGE, productId: 2 })

      expect(await errorFrom(name, wrong)).toMatchObject({ name: 'MalformedResponseError' })
    })
  })

  describe('오류에 남는 것', () => {
    const fail = (status: number, code: string): Answer => ({
      status,
      body: { code, message: 'secret-message', data: { email: BUYER } },
    })

    it.each([
      ['로그인이 필요하다는 응답', [fail(401, 'UNAUTHORIZED'), fail(401, 'UNAUTHORIZED')]],
      ['계약의 거절', [fail(400, 'INVALID_REQUEST')]],
      ['서버 오류', [fail(500, 'INTERNAL_ERROR')]],
      ['계약에 없는 code', [fail(400, 'SOMETHING_NEW')]],
      ['code가 없는 오류 응답', [{ status: 502, body: 'secret-body' }]],
      ['모양이 어긋난 성공 응답', [{ status: 200, body: { code: 'SUCCESS', data: { itemCount: 'secret-count' } } }]],
    ] satisfies [string, Answer[]][])('%s의 오류에 토큰·이메일·받은 값이 없고 원래 오류도 달지 않는다', async (_, answers) => {
      for (const name of REQUEST_NAMES) {
        answerWith(REISSUE, REISSUED)
        const error = await errorFrom(name, ...answers)
        const ownValues = JSON.stringify(error, Object.getOwnPropertyNames(error))

        expect(ownValues).not.toMatch(/access-token|Bearer|buyer@example\.com|secret/)
        expect(error.cause).toBeUndefined()
        expect(`${error.message}\n${error.stack}`).not.toMatch(
          /UNAUTHORIZED|INVALID_REQUEST|INTERNAL_ERROR|SOMETHING_NEW/,
        )
      }
    })
  })
})
