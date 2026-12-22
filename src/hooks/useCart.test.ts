import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CartError, type Cart, type CartItemChange, type CartItemCount } from '../api/cart'
import {
  addMockCartItem,
  changeMockCartItemQuantity,
  fillMockCart,
  getMockCart,
  removeMockCartItems,
  resetMockCarts,
} from '../mocks/cart'
import { resetMockProducts } from '../mocks/products'
import { useAuthStore } from '../store/authStore'
import { renderHookWithProviders } from '../test/render'
import {
  useCart,
  useCartItemCount,
  useChangeCartItemQuantity,
  useIsCartChanging,
  useRemoveCartItems,
  useAddCartItem,
  type CartAddResult,
  type CartChangeOutcome,
  type CartChangeResponse,
} from './useCart'

vi.mock('../mocks/cart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../mocks/cart')>()
  return {
    ...actual,
    getMockCart: vi.fn(actual.getMockCart),
    addMockCartItem: vi.fn(actual.addMockCartItem),
    changeMockCartItemQuantity: vi.fn(actual.changeMockCartItemQuantity),
    removeMockCartItems: vi.fn(actual.removeMockCartItems),
  }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getCart = vi.mocked(getMockCart)
const addItem = vi.mocked(addMockCartItem)
const changeQuantity = vi.mocked(changeMockCartItemQuantity)
const removeItems = vi.mocked(removeMockCartItems)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const LOST = () => new Error('응답을 받지 못했습니다')

const signIn = (email: string | null) =>
  useAuthStore.setState({ user: email === null ? null : { email, role: 'USER' } })

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

/** 테스트가 답할 때를 정하는 응답이다. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** 장바구니 화면처럼 조회, 헤더의 수, 바꾸기를 함께 쓴다. */
const renderCart = () =>
  renderHookWithProviders(() => ({
    cart: useCart(),
    itemCount: useCartItemCount(),
    isChanging: useIsCartChanging(),
    add: useAddCartItem(),
    change: useChangeCartItemQuantity(),
    remove: useRemoveCartItems(),
  }))

type Rendered = ReturnType<typeof renderCart>
type AnyOutcome = CartChangeOutcome<'changeQuantity' | 'remove'>

/** 요청을 보내고 결과를 담을 자리를 돌려준다. */
const send = async ({ result }: Rendered, request: (hooks: Rendered['result']['current']) => Promise<AnyOutcome>) => {
  const sent: { outcome?: AnyOutcome } = {}
  await act(async () => {
    void request(result.current).then((outcome) => {
      sent.outcome = outcome
    })
    await vi.advanceTimersByTimeAsync(0)
  })
  return sent
}

const cartOf = (itemCount: number): Cart => ({ items: [], itemCount })

const REQUESTS = [
  {
    name: '수량 변경',
    mock: changeQuantity,
    request: ({ change }: Rendered['result']['current']) => change({ productId: 1, quantity: 3 }),
  },
  { name: '삭제', mock: removeItems, request: ({ remove }: Rendered['result']['current']) => remove([1]) },
]

beforeEach(() => {
  vi.useFakeTimers()
  getCart.mockReset()
  addItem.mockReset()
  changeQuantity.mockReset()
  removeItems.mockReset()
  resetMockProducts()
  resetMockCarts()
  fillMockCart(BUYER, [
    { productId: 1, quantity: 2 },
    { productId: 2, quantity: 1 },
  ])
  signIn(BUYER)
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('로그인하지 않은 호출', () => {
  beforeEach(() => signIn(null))

  it('조회를 저절로 보내지 않고, 직접 부르면 mock을 부르지 않고 UNAUTHORIZED로 끝난다', async () => {
    const { result } = renderCart()
    await advance(10_000)
    expect(result.current.cart.fetchStatus).toBe('idle')

    await act(async () => {
      await result.current.cart.refetch()
    })

    expect(result.current.cart.error).toEqual(new CartError('UNAUTHORIZED'))
    expect(result.current.cart.failure).toEqual({ kind: 'unauthorized' })
    expect(result.current.itemCount).toBeUndefined()
    expect(getCart).not.toHaveBeenCalled()
  })

  it.each(REQUESTS)('$name은 mock을 부르지 않고 로그인 필요로 끝난다', async ({ mock, request }) => {
    const rendered = renderCart()

    const sent = await send(rendered, request)

    expect(sent.outcome).toEqual({ kind: 'unauthorized' })
    expect(mock).not.toHaveBeenCalled()
  })
})

describe('장바구니 조회', () => {
  it('조회와 헤더의 수를 함께 써도 한 번만 조회한다', async () => {
    const { result } = renderCart()
    await advance(0)

    expect(getCart).toHaveBeenCalledTimes(1)
    expect(getCart).toHaveBeenCalledWith(BUYER)
    expect(result.current.cart.data?.items.map(({ productId }) => productId)).toEqual([2, 1])
    expect(result.current.itemCount).toBe(2)
  })

  it.each([
    ['응답 없음', LOST()],
    ['INTERNAL_ERROR', new CartError('INTERNAL_ERROR')],
    ['code가 빈 오류 응답', new CartError('')],
  ])('%s이면 3초 간격으로 3번 다시 부른 뒤 실패로 끝난다', async (_, error) => {
    getCart.mockRejectedValue(error)
    const { result } = renderCart()

    await advance(8_999)
    expect(getCart).toHaveBeenCalledTimes(3)
    expect(result.current.cart.isPending).toBe(true)

    await advance(1)
    expect(getCart).toHaveBeenCalledTimes(4)
    expect(result.current.cart.failure).toEqual({ kind: 'failed' })

    await advance(60_000)
    expect(getCart).toHaveBeenCalledTimes(4)
  })

  it('오프라인에서도 바로 조회하고, 계속 실패하면 3번 다시 부른 뒤 실패로 끝난다', async () => {
    onlineManager.setOnline(false)
    getCart.mockRejectedValue(LOST())
    const { result } = renderCart()

    await advance(0)
    expect(getCart).toHaveBeenCalledTimes(1)
    await advance(9_000)

    expect(getCart).toHaveBeenCalledTimes(4)
    expect(result.current.cart.failure).toEqual({ kind: 'failed' })
    expect(result.current.cart.fetchStatus).toBe('idle')
  })

  it('UNAUTHORIZED는 다시 부르지 않고 console에 남기지 않는다', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getCart.mockRejectedValue(new CartError('UNAUTHORIZED'))
    const { result } = renderCart()
    await advance(60_000)

    expect(getCart).toHaveBeenCalledTimes(1)
    expect(result.current.cart.failure).toEqual({ kind: 'unauthorized' })
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each([
    ['계약에 없는 code', () => Promise.reject(new CartError('CART_FULL'))],
    ['모양이 어긋난 응답', () => Promise.resolve({ items: null } as unknown as Cart)],
  ])('%s는 다시 부르지 않고 console에 남긴다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getCart.mockImplementation(respond)
    const { result } = renderCart()
    await advance(60_000)

    expect(getCart).toHaveBeenCalledTimes(1)
    expect(result.current.cart.failure).toEqual({ kind: 'other' })
    expect(consoleError).toHaveBeenCalledTimes(1)
  })
})

describe('수량 변경과 삭제', () => {
  it('보낸 회원과 값으로 한 번 보내고, 다시 조회까지 끝나면 성공으로 끝난다', async () => {
    const rendered = renderCart()
    await advance(0)

    const changed = await send(rendered, ({ change }) => change({ productId: 1, quantity: 3 }))
    expect(changeQuantity).toHaveBeenCalledExactlyOnceWith(BUYER, 1, { quantity: 3 })
    expect(changed.outcome).toEqual({ kind: 'succeeded', itemCount: 2 })
    expect(rendered.result.current.cart.data?.items[1].quantity).toBe(3)

    const removed = await send(rendered, ({ remove }) => remove([1, 2]))
    expect(removeItems).toHaveBeenCalledExactlyOnceWith(BUYER, [1, 2])
    expect(removed.outcome).toEqual({ kind: 'succeeded', itemCount: 0 })
    expect(rendered.result.current.itemCount).toBe(0)
    expect(getCart).toHaveBeenCalledTimes(3)
  })

  it.each([
    ['INVALID_REQUEST', { kind: 'rejected', code: 'INVALID_REQUEST' }],
    ['CART_QUANTITY_OUT_OF_RANGE', { kind: 'rejected', code: 'CART_QUANTITY_OUT_OF_RANGE' }],
    ['CART_ITEM_NOT_FOUND', { kind: 'rejected', code: 'CART_ITEM_NOT_FOUND' }],
    ['UNAUTHORIZED', { kind: 'unauthorized' }],
    ['INTERNAL_ERROR', { kind: 'unknown' }],
  ])('수량 변경이 %s를 받으면 다시 보내지 않고 다시 조회한 뒤 그 결과로 끝난다', async (code, outcome) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    changeQuantity.mockRejectedValue(new CartError(code))
    const rendered = renderCart()
    await advance(0)

    const sent = await send(rendered, ({ change }) => change({ productId: 1, quantity: 3 }))
    await advance(60_000)

    expect(sent.outcome).toEqual(outcome)
    expect(changeQuantity).toHaveBeenCalledTimes(1)
    expect(getCart).toHaveBeenCalledTimes(2)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each([
    ['계약에 없는 code', () => Promise.reject(new CartError('CART_FULL'))],
    ['모양이 어긋난 응답', () => Promise.resolve({ itemCount: -1 } as unknown as CartItemChange & CartItemCount)],
  ])('%s를 받으면 결과를 모름으로 끝나고 console에 남긴다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    changeQuantity.mockImplementation(respond)
    removeItems.mockImplementation(respond)
    const rendered = renderCart()
    await advance(0)

    for (const { mock, request } of REQUESTS) {
      consoleError.mockClear()
      const sent = await send(rendered, request)
      expect(sent.outcome).toEqual({ kind: 'unknown' })
      expect(mock).toHaveBeenCalledTimes(1)
      expect(consoleError).toHaveBeenCalledTimes(1)
    }
  })

  it.each(REQUESTS)('$name을 응답 전에 다시 부르거나 다른 요청을 부르면 보내지 않는다', async ({ mock, request }) => {
    const rendered = renderCart()
    await advance(0)
    const outcomes: AnyOutcome[] = []

    await act(async () => {
      const hooks = rendered.result.current
      const calls = [request(hooks), request(hooks), hooks.change({ productId: 2, quantity: 9 }), hooks.remove([2])]
      outcomes.push(...(await Promise.all(calls)))
    })

    expect(outcomes.map(({ kind }) => kind)).toEqual(['succeeded', 'notSent', 'notSent', 'notSent'])
    expect(changeQuantity.mock.calls.length + removeItems.mock.calls.length).toBe(1)
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it('응답과 이어서 하는 조회가 다시 부르는 것까지 끝나야 남은 요청이 없다', async () => {
    const response = deferred<CartItemChange>()
    changeQuantity.mockReturnValueOnce(response.promise)
    const rendered = renderCart()
    await advance(0)
    expect(rendered.result.current.isChanging).toBe(false)

    const sent = await send(rendered, ({ change }) => change({ productId: 1, quantity: 3 }))
    expect(rendered.result.current.isChanging).toBe(true)

    getCart.mockRejectedValue(LOST())
    response.resolve({ productId: 1, quantity: 3, itemCount: 2 })
    await advance(8_999)
    expect(rendered.result.current.isChanging).toBe(true)
    expect(sent.outcome).toBeUndefined()

    await advance(1)
    expect(rendered.result.current.isChanging).toBe(false)
    expect(sent.outcome).toEqual({ kind: 'succeeded', itemCount: 2 })
  })

  it.each(REQUESTS)('오프라인에서 $name은 바로 나가고, 연결이 돌아와도 다시 나가지 않는다', async ({ mock, request }) => {
    const rendered = renderCart()
    await advance(0)
    onlineManager.setOnline(false)
    mock.mockRejectedValueOnce(LOST())

    const sent = await send(rendered, request)
    expect(mock).toHaveBeenCalledTimes(1)
    expect(sent.outcome).toEqual({ kind: 'unknown' })

    act(() => onlineManager.setOnline(true))
    await advance(60_000)
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it('오프라인에서 수량을 바꾸면 다시 조회가 끝난 뒤에야 바뀐 수량으로 남은 요청이 없어진다', async () => {
    const rendered = renderCart()
    await advance(0)
    onlineManager.setOnline(false)
    getCart.mockRejectedValueOnce(LOST())

    await send(rendered, ({ change }) => change({ productId: 1, quantity: 3 }))
    await advance(2_999)
    expect(rendered.result.current.isChanging).toBe(true)
    expect(rendered.result.current.cart.data?.items[1].quantity).toBe(2)

    await advance(1)
    expect(rendered.result.current.isChanging).toBe(false)
    expect(rendered.result.current.cart.data?.items[1].quantity).toBe(3)
  })

  it('응답 전에 회원이 바뀌면 새 회원의 요청은 막지 않고, 응답은 새 회원의 장바구니와 수를 바꾸지 않는다', async () => {
    fillMockCart(OTHER_BUYER, [{ productId: 3, quantity: 1 }])
    const response = deferred<CartItemCount>()
    removeItems.mockReturnValueOnce(response.promise)
    const rendered = renderCart()
    await advance(0)
    await send(rendered, ({ remove }) => remove([1]))

    act(() => signIn(OTHER_BUYER))
    await advance(0)
    expect(rendered.result.current.isChanging).toBe(false)
    expect(rendered.result.current.itemCount).toBe(1)
    const calls = getCart.mock.calls.length

    response.resolve({ itemCount: 7 })
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)
    expect(getCart).toHaveBeenCalledTimes(calls)
  })
})

describe('헤더에 보일 수', () => {
  it('요청보다 먼저 나간 조회의 답이 다시 조회가 끝나기 전에 늦게 와도 응답의 수다', async () => {
    const rendered = renderCart()
    await advance(0)
    const early = deferred<Cart>()
    const response = deferred<CartItemCount>()
    const refetched = deferred<Cart>()
    getCart.mockReturnValueOnce(early.promise).mockReturnValueOnce(refetched.promise)
    removeItems.mockReturnValueOnce(response.promise)

    act(() => {
      void rendered.result.current.cart.refetch()
    })
    await send(rendered, ({ remove }) => remove([1]))
    response.resolve({ itemCount: 1 })
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)

    early.resolve(cartOf(2))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)

    refetched.resolve(cartOf(5))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(5)
  })

  it('처음 조회의 답을 받기 전에 바꾸면 그 답을 쓰지 않고 새로 조회한다', async () => {
    const early = deferred<Cart>()
    const refetched = deferred<Cart>()
    getCart.mockReturnValueOnce(early.promise).mockReturnValueOnce(refetched.promise)
    removeItems.mockResolvedValueOnce({ itemCount: 1 })
    const rendered = renderCart()

    await send(rendered, ({ remove }) => remove([1]))
    expect(getCart).toHaveBeenCalledTimes(2)
    early.resolve(cartOf(2))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)
    expect(rendered.result.current.cart.isPending).toBe(true)
    expect(rendered.result.current.isChanging).toBe(true)

    refetched.resolve(cartOf(1))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)
    expect(rendered.result.current.isChanging).toBe(false)
  })

  it('다시 조회가 실패하면 응답의 수가 남고, 그 뒤 조회가 성공하면 조회한 수다', async () => {
    const rendered = renderCart()
    await advance(0)
    getCart.mockRejectedValue(LOST())

    await send(rendered, ({ remove }) => remove([1]))
    await advance(9_000)
    expect(rendered.result.current.cart.isError).toBe(true)
    expect(rendered.result.current.itemCount).toBe(1)

    getCart.mockResolvedValue(cartOf(4))
    await act(async () => {
      await rendered.result.current.cart.refetch()
    })
    expect(rendered.result.current.itemCount).toBe(4)
  })

  it('다시 조회한 장바구니가 앞서 받은 것과 같으면 그 장바구니의 수다', async () => {
    getCart.mockImplementation(async () => cartOf(2))
    const rendered = renderCart()
    await advance(0)
    const refetched = deferred<Cart>()
    getCart.mockReturnValueOnce(refetched.promise)
    removeItems.mockResolvedValueOnce({ itemCount: 1 })

    await send(rendered, ({ remove }) => remove([1]))
    expect(rendered.result.current.itemCount).toBe(1)

    refetched.resolve(cartOf(2))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(2)
  })
})

describe('담기', () => {
  /** 셔츠 3개를 담고, 먼저 알린 응답과 끝난 뒤의 결과를 담을 자리를 돌려준다. */
  const sendAdd = async ({ result }: Rendered) => {
    const sent: { response?: CartChangeResponse<'add'>; result?: CartAddResult } = {}
    await act(async () => {
      void result.current
        .add({ productId: 1, quantity: 3 }, (response) => {
          sent.response = response
        })
        .then((value) => {
          sent.result = value
        })
      await vi.advanceTimersByTimeAsync(0)
    })
    return sent
  }

  it('로그인하지 않았으면 mock을 부르지 않고 로그인 필요로 끝난다', async () => {
    signIn(null)
    const sent = await sendAdd(renderCart())

    expect(sent.response).toEqual({ kind: 'unauthorized' })
    expect(sent.result).toEqual({ outcome: { kind: 'unauthorized' }, refetchedQuantity: undefined })
    expect(addItem).not.toHaveBeenCalled()
  })

  it('보낸 회원과 값으로 한 번 보내고, 다시 조회가 끝나기 전에 응답과 헤더의 수를 알리되 그때까지 남은 요청으로 본다', async () => {
    const rendered = renderCart()
    await advance(0)
    const refetched = deferred<Cart>()
    getCart.mockReturnValueOnce(refetched.promise)
    addItem.mockResolvedValueOnce({ productId: 1, quantity: 5, itemCount: 7 })

    const sent = await sendAdd(rendered)
    expect(addItem).toHaveBeenCalledExactlyOnceWith(BUYER, { productId: 1, quantity: 3 })
    expect(sent.response).toEqual({ kind: 'succeeded', itemCount: 7 })
    expect(sent.result).toBeUndefined()
    expect(rendered.result.current.itemCount).toBe(7)
    expect(rendered.result.current.isChanging).toBe(true)

    const second = await sendAdd(rendered)
    expect(second.response).toBeUndefined()
    expect(second.result?.outcome).toEqual({ kind: 'notSent' })
    for (const { mock, request } of REQUESTS) {
      expect((await send(rendered, request)).outcome).toEqual({ kind: 'notSent' })
      expect(mock).not.toHaveBeenCalled()
    }
    expect(addItem).toHaveBeenCalledTimes(1)

    refetched.resolve(cartOf(8))
    await advance(0)
    expect(sent.result?.outcome).toEqual({ kind: 'succeeded', itemCount: 7 })
    expect(rendered.result.current.itemCount).toBe(8)
    expect(rendered.result.current.isChanging).toBe(false)
  })

  it.each([
    ['INVALID_REQUEST', { kind: 'rejected', code: 'INVALID_REQUEST' }],
    ['CART_QUANTITY_OUT_OF_RANGE', { kind: 'rejected', code: 'CART_QUANTITY_OUT_OF_RANGE' }],
    ['CART_PRODUCT_NOT_FOR_SALE', { kind: 'rejected', code: 'CART_PRODUCT_NOT_FOR_SALE' }],
    ['CART_PRODUCT_SOLD_OUT', { kind: 'rejected', code: 'CART_PRODUCT_SOLD_OUT' }],
    ['CART_FULL', { kind: 'rejected', code: 'CART_FULL' }],
    ['UNAUTHORIZED', { kind: 'unauthorized' }],
    ['INTERNAL_ERROR', { kind: 'unknown' }],
  ])('%s를 받으면 다시 보내지 않고 다시 조회한다', async (code, response) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    addItem.mockRejectedValueOnce(new CartError(code))
    const rendered = renderCart()
    await advance(0)

    const sent = await sendAdd(rendered)
    await advance(60_000)

    expect(sent.response).toEqual(response)
    expect(sent.result).toEqual({ outcome: response, refetchedQuantity: 2 })
    expect(addItem).toHaveBeenCalledTimes(1)
    expect(getCart).toHaveBeenCalledTimes(2)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each([
    ['계약에 없는 code', () => Promise.reject(new CartError('CART_ITEM_NOT_FOUND'))],
    ['다른 상품 번호가 온 응답', () => Promise.resolve({ productId: 2, quantity: 3, itemCount: 2 })],
  ])('%s를 받으면 결과를 모름이고 console에 남긴다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    addItem.mockImplementationOnce(respond)
    const rendered = renderCart()
    await advance(0)

    const sent = await sendAdd(rendered)

    expect(sent.response).toEqual({ kind: 'unknown' })
    expect(consoleError).toHaveBeenCalledTimes(1)
  })

  it('다시 조회한 장바구니에 그 상품이 없으면 수량이 0이고, 다시 조회가 실패하면 앞서 받은 장바구니가 있어도 수량이 없다', async () => {
    addItem.mockRejectedValue(new CartError('CART_QUANTITY_OUT_OF_RANGE'))
    const rendered = renderCart()
    await advance(0)

    fillMockCart(BUYER, [{ productId: 2, quantity: 1 }])
    expect((await sendAdd(rendered)).result?.refetchedQuantity).toBe(0)

    getCart.mockRejectedValue(LOST())
    const sent = await sendAdd(rendered)
    expect(sent.response).toEqual({ kind: 'rejected', code: 'CART_QUANTITY_OUT_OF_RANGE' })
    await advance(9_000)
    expect(rendered.result.current.cart.data).toBeDefined()
    expect(sent.result).toEqual({
      outcome: { kind: 'rejected', code: 'CART_QUANTITY_OUT_OF_RANGE' },
      refetchedQuantity: undefined,
    })
  })

  it('오프라인에서도 바로 나가고, 연결이 돌아와도 다시 나가지 않는다', async () => {
    const rendered = renderCart()
    await advance(0)
    onlineManager.setOnline(false)
    addItem.mockRejectedValueOnce(LOST())

    const sent = await sendAdd(rendered)
    expect(addItem).toHaveBeenCalledTimes(1)
    expect(sent.response).toEqual({ kind: 'unknown' })

    act(() => onlineManager.setOnline(true))
    await advance(60_000)
    expect(addItem).toHaveBeenCalledTimes(1)
  })

  it('먼저 나간 조회의 늦은 답이 다시 조회 전에 와도 헤더의 수는 응답의 수이고, 다시 조회가 실패해도 남는다', async () => {
    const early = deferred<Cart>()
    getCart.mockReturnValueOnce(early.promise).mockRejectedValue(LOST())
    addItem.mockResolvedValueOnce({ productId: 1, quantity: 5, itemCount: 3 })
    const rendered = renderCart()

    await sendAdd(rendered)
    early.resolve(cartOf(2))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(3)
    expect(rendered.result.current.isChanging).toBe(true)

    await advance(9_000)
    expect(rendered.result.current.cart.isError).toBe(true)
    expect(rendered.result.current.isChanging).toBe(false)
    expect(rendered.result.current.itemCount).toBe(3)
  })
})
