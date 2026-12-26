import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetMockProducts } from '../mocks/products'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../test/authServer'
import {
  ADD_CART_ITEM,
  CHANGE_CART_ITEM_QUANTITY,
  GET_CART,
  REMOVE_CART_ITEMS,
  addedCartItemAnswer,
  cartAnswer,
  cartErrorAnswer,
  cartLinesOf,
  cartRequests,
  fillCart,
  holdNext,
  removedCartItemsAnswer,
  runCartServer,
  sentAdditions,
  sentQuantityChanges,
  sentRemovals,
} from '../test/cart'
import { signIn, signOut } from '../test/member'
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

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const REISSUE = '/auth/reissue'
const UNAUTHORIZED = cartErrorAnswer('UNAUTHORIZED')
const REISSUE_REJECTED: Answer = { status: 401, body: { code: 'REFRESH_TOKEN_REJECTED' } }

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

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

const emptyCartAnswer = (itemCount: number) => cartAnswer({ items: [], itemCount })

const REQUESTS = [
  {
    name: '수량 변경',
    path: CHANGE_CART_ITEM_QUANTITY,
    sent: sentQuantityChanges,
    request: ({ change }: Rendered['result']['current']) => change({ productId: 1, quantity: 3 }),
  },
  {
    name: '삭제',
    path: REMOVE_CART_ITEMS,
    sent: sentRemovals,
    request: ({ remove }: Rendered['result']['current']) => remove([1]),
  },
]

beforeEach(() => {
  vi.useFakeTimers()
  resetMockProducts()
  runCartServer()
  fillCart(BUYER, [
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
  beforeEach(() => signOut())

  it('조회를 저절로 보내지 않고, 직접 불러도 서버로 보내지 않고 로그인이 끝났다는 오류로 끝난다', async () => {
    const { result } = renderCart()
    await advance(10_000)
    expect(result.current.cart.fetchStatus).toBe('idle')

    await act(async () => {
      await result.current.cart.refetch()
    })

    expect(result.current.cart.error).toMatchObject({ name: 'LoginError', reason: 'ended' })
    expect(result.current.cart.failure).toEqual({ kind: 'failed' })
    expect(result.current.itemCount).toBeUndefined()
    expect(sentRequests()).toHaveLength(0)
  })

  it.each(REQUESTS)('$name은 서버로 보내지 않고 로그인이 끝난 것으로 끝난다', async ({ request }) => {
    const rendered = renderCart()

    const sent = await send(rendered, request)

    expect(sent.outcome).toEqual({ kind: 'loginEnded' })
    expect(sentRequests()).toHaveLength(0)
  })
})

describe('장바구니 조회', () => {
  it('조회와 헤더의 수를 함께 써도 한 번만 조회한다', async () => {
    const { result } = renderCart()
    await advance(0)

    expect(cartRequests()).toHaveLength(1)
    expect(result.current.cart.data?.items.map(({ productId }) => productId)).toEqual([2, 1])
    expect(result.current.itemCount).toBe(2)
  })

  it.each<[string, Answer | Handler]>([
    ['끊긴 연결', disconnect],
    ['INTERNAL_ERROR', cartErrorAnswer('INTERNAL_ERROR')],
    ['code가 빈 오류 응답', cartErrorAnswer('')],
    ['code가 없는 오류 응답', { status: 502, body: '<!doctype html>' }],
  ])('%s이면 3초 간격으로 3번 다시 부른 뒤 실패로 끝난다', async (_, answer) => {
    handleWith(GET_CART, typeof answer === 'function' ? answer : async () => answer)
    const { result } = renderCart()

    await advance(8_999)
    expect(cartRequests()).toHaveLength(3)
    expect(result.current.cart.isPending).toBe(true)

    await advance(1)
    expect(cartRequests()).toHaveLength(4)
    expect(result.current.cart.failure).toEqual({ kind: 'failed' })

    await advance(60_000)
    expect(cartRequests()).toHaveLength(4)
  })

  it('오프라인에서도 바로 조회하고, 계속 실패하면 3번 다시 부른 뒤 실패로 끝난다', async () => {
    onlineManager.setOnline(false)
    handleWith(GET_CART, disconnect)
    const { result } = renderCart()

    await advance(0)
    expect(cartRequests()).toHaveLength(1)
    await advance(9_000)

    expect(cartRequests()).toHaveLength(4)
    expect(result.current.cart.failure).toEqual({ kind: 'failed' })
    expect(result.current.cart.fetchStatus).toBe('idle')
  })

  it('로그인 필요 응답을 받고 재발급의 답을 받지 못하면 다시 부르지 않고 실패로 끝나며 console에 남기지 않는다', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(GET_CART, async () => UNAUTHORIZED)
    handleWith(REISSUE, async () => NO_ANSWER)
    const { result } = renderCart()
    await advance(120_000)

    expect(cartRequests()).toHaveLength(1)
    expect(result.current.cart.error).toMatchObject({ name: 'LoginError', reason: 'unavailable' })
    expect(result.current.cart.failure).toEqual({ kind: 'failed' })
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('로그인 필요 응답을 받고 재발급이 거부되면 다시 부르지 않고 console에 남기지 않는다', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(GET_CART, async () => UNAUTHORIZED)
    handleWith(REISSUE, async () => REISSUE_REJECTED)
    const { result } = renderCart()
    await advance(60_000)

    expect(cartRequests()).toHaveLength(1)
    expect(result.current.cart.fetchStatus).toBe('idle')
    expect(result.current.itemCount).toBeUndefined()
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('로그인 필요 응답을 받고 다른 회원으로 바뀌면 앞 회원의 조회를 다시 보내지 않고 바뀐 회원의 장바구니를 조회한다', async () => {
    fillCart(OTHER_BUYER, [{ productId: 3, quantity: 1 }])
    answerWith(GET_CART, UNAUTHORIZED)
    handleWith(REISSUE, async () => {
      signIn(OTHER_BUYER)
      return REISSUE_REJECTED
    })
    const { result } = renderCart()
    await advance(60_000)

    expect(cartRequests()).toHaveLength(2)
    expect(result.current.cart.data?.items.map(({ productId }) => productId)).toEqual([3])
  })

  it.each([
    ['계약에 없는 code', cartErrorAnswer('CART_FULL')],
    ['모양이 어긋난 응답', cartAnswer({ items: null })],
  ])('%s는 다시 부르지 않고 console에 남긴다', async (_, answer) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(GET_CART, async () => answer)
    const { result } = renderCart()
    await advance(60_000)

    expect(cartRequests()).toHaveLength(1)
    expect(result.current.cart.failure).toEqual({ kind: 'other' })
    expect(consoleError).toHaveBeenCalledTimes(1)
  })
})

describe('수량 변경과 삭제', () => {
  it('보낸 회원과 값으로 한 번 보내고, 다시 조회까지 끝나면 성공으로 끝난다', async () => {
    const rendered = renderCart()
    await advance(0)

    const changed = await send(rendered, ({ change }) => change({ productId: 1, quantity: 3 }))
    expect(sentQuantityChanges()).toEqual([[1, { quantity: 3 }]])
    expect(changed.outcome).toEqual({ kind: 'succeeded', itemCount: 2 })
    expect(rendered.result.current.cart.data?.items[1].quantity).toBe(3)

    const removed = await send(rendered, ({ remove }) => remove([1, 2]))
    expect(sentRemovals()).toEqual([[1, 2]])
    expect(cartLinesOf(BUYER)).toEqual([])
    expect(removed.outcome).toEqual({ kind: 'succeeded', itemCount: 0 })
    expect(rendered.result.current.itemCount).toBe(0)
    expect(cartRequests()).toHaveLength(3)
  })

  it.each([
    ['INVALID_REQUEST', { kind: 'rejected', code: 'INVALID_REQUEST' }],
    ['CART_QUANTITY_OUT_OF_RANGE', { kind: 'rejected', code: 'CART_QUANTITY_OUT_OF_RANGE' }],
    ['CART_ITEM_NOT_FOUND', { kind: 'rejected', code: 'CART_ITEM_NOT_FOUND' }],
    ['INTERNAL_ERROR', { kind: 'unknown' }],
  ])('수량 변경이 %s를 받으면 다시 보내지 않고 다시 조회한 뒤 그 결과로 끝난다', async (code, outcome) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(CHANGE_CART_ITEM_QUANTITY, async () => cartErrorAnswer(code))
    const rendered = renderCart()
    await advance(0)

    const sent = await send(rendered, ({ change }) => change({ productId: 1, quantity: 3 }))
    await advance(60_000)

    expect(sent.outcome).toEqual(outcome)
    expect(sentQuantityChanges()).toHaveLength(1)
    expect(cartRequests()).toHaveLength(2)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each(REQUESTS)('$name이 로그인 필요 응답을 받고 재발급이 거부되면 로그인이 끝난 것으로 끝나고 다시 보내지 않는다', async ({ path, sent: sentOf, request }) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const rendered = renderCart()
    await advance(0)
    answerWith(path, UNAUTHORIZED)
    handleWith(REISSUE, async () => REISSUE_REJECTED)

    const sent = await send(rendered, request)
    await advance(60_000)

    expect(sent.outcome).toEqual({ kind: 'loginEnded' })
    expect(sentOf()).toHaveLength(1)
    expect(cartRequests()).toHaveLength(1)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each(REQUESTS)('$name이 로그인 필요 응답을 받고 재발급의 답을 받지 못하면 결과를 모름으로 끝나고 다시 보내지 않는다', async ({ path, sent: sentOf, request }) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const rendered = renderCart()
    await advance(0)
    answerWith(path, UNAUTHORIZED)
    handleWith(REISSUE, async () => NO_ANSWER)

    const sent = await send(rendered, request)
    await advance(120_000)

    expect(sent.outcome).toEqual({ kind: 'unknown' })
    expect(sentOf()).toHaveLength(1)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each([
    ['계약에 없는 code', cartErrorAnswer('CART_FULL')],
    ['모양이 어긋난 응답', removedCartItemsAnswer({ itemCount: -1 })],
  ])('%s를 받으면 결과를 모름으로 끝나고 console에 남긴다', async (_, answer) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const { path } of REQUESTS) handleWith(path, async () => answer)
    const rendered = renderCart()
    await advance(0)

    for (const { sent: sentOf, request } of REQUESTS) {
      consoleError.mockClear()
      const sent = await send(rendered, request)
      expect(sent.outcome).toEqual({ kind: 'unknown' })
      expect(sentOf()).toHaveLength(1)
      expect(consoleError).toHaveBeenCalledTimes(1)
    }
  })

  it.each(REQUESTS)('$name을 응답 전에 다시 부르거나 다른 요청을 부르면 보내지 않는다', async ({ sent, request }) => {
    const rendered = renderCart()
    await advance(0)
    const outcomes: AnyOutcome[] = []

    await act(async () => {
      const hooks = rendered.result.current
      const calls = [request(hooks), request(hooks), hooks.change({ productId: 2, quantity: 9 }), hooks.remove([2])]
      void Promise.all(calls).then((settled) => outcomes.push(...settled))
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(outcomes.map(({ kind }) => kind)).toEqual(['succeeded', 'notSent', 'notSent', 'notSent'])
    expect(sentQuantityChanges().length + sentRemovals().length).toBe(1)
    expect(sent()).toHaveLength(1)
  })

  it('응답과 이어서 하는 조회가 다시 부르는 것까지 끝나야 남은 요청이 없다', async () => {
    const release = holdNext(CHANGE_CART_ITEM_QUANTITY)
    const rendered = renderCart()
    await advance(0)
    expect(rendered.result.current.isChanging).toBe(false)

    const sent = await send(rendered, ({ change }) => change({ productId: 1, quantity: 3 }))
    expect(rendered.result.current.isChanging).toBe(true)

    handleWith(GET_CART, disconnect)
    release()
    await advance(8_999)
    expect(rendered.result.current.isChanging).toBe(true)
    expect(sent.outcome).toBeUndefined()

    await advance(1)
    expect(rendered.result.current.isChanging).toBe(false)
    expect(sent.outcome).toEqual({ kind: 'succeeded', itemCount: 2 })
  })

  it.each(REQUESTS)('오프라인에서 $name은 바로 나가고, 연결이 돌아와도 다시 나가지 않는다', async ({ path, sent: sentOf, request }) => {
    const rendered = renderCart()
    await advance(0)
    onlineManager.setOnline(false)
    answerWith(path, disconnect)

    const sent = await send(rendered, request)
    expect(sentOf()).toHaveLength(1)
    expect(sent.outcome).toEqual({ kind: 'unknown' })

    act(() => onlineManager.setOnline(true))
    await advance(60_000)
    expect(sentOf()).toHaveLength(1)
  })

  it('오프라인에서 수량을 바꾸면 다시 조회가 끝난 뒤에야 바뀐 수량으로 남은 요청이 없어진다', async () => {
    const rendered = renderCart()
    await advance(0)
    onlineManager.setOnline(false)
    answerWith(GET_CART, disconnect)

    await send(rendered, ({ change }) => change({ productId: 1, quantity: 3 }))
    await advance(2_999)
    expect(rendered.result.current.isChanging).toBe(true)
    expect(rendered.result.current.cart.data?.items[1].quantity).toBe(2)

    await advance(1)
    expect(rendered.result.current.isChanging).toBe(false)
    expect(rendered.result.current.cart.data?.items[1].quantity).toBe(3)
  })

  it('응답 전에 회원이 바뀌면 새 회원의 요청은 막지 않고, 응답은 새 회원의 장바구니와 수를 바꾸지 않는다', async () => {
    fillCart(OTHER_BUYER, [{ productId: 3, quantity: 1 }])
    const release = holdNext(REMOVE_CART_ITEMS)
    const rendered = renderCart()
    await advance(0)
    await send(rendered, ({ remove }) => remove([1]))

    act(() => signIn(OTHER_BUYER))
    await advance(0)
    expect(rendered.result.current.isChanging).toBe(false)
    expect(rendered.result.current.itemCount).toBe(1)
    const requests = cartRequests().length

    release(removedCartItemsAnswer({ itemCount: 7 }))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)
    expect(cartRequests()).toHaveLength(requests)
  })
})

describe('헤더에 보일 수', () => {
  it('요청보다 먼저 나간 조회의 답이 다시 조회가 끝나기 전에 늦게 와도 응답의 수다', async () => {
    const rendered = renderCart()
    await advance(0)
    const releaseEarly = holdNext(GET_CART)
    const releaseRefetched = holdNext(GET_CART)
    const releaseRemoval = holdNext(REMOVE_CART_ITEMS)

    act(() => {
      void rendered.result.current.cart.refetch()
    })
    await send(rendered, ({ remove }) => remove([1]))
    releaseRemoval()
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)

    releaseEarly(emptyCartAnswer(2))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)

    releaseRefetched(emptyCartAnswer(5))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(5)
  })

  it('처음 조회의 답을 받기 전에 바꾸면 그 답을 쓰지 않고 새로 조회한다', async () => {
    const releaseEarly = holdNext(GET_CART)
    const releaseRefetched = holdNext(GET_CART)
    const rendered = renderCart()

    await send(rendered, ({ remove }) => remove([1]))
    expect(cartRequests()).toHaveLength(2)
    releaseEarly(emptyCartAnswer(2))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)
    expect(rendered.result.current.cart.isPending).toBe(true)
    expect(rendered.result.current.isChanging).toBe(true)

    releaseRefetched()
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(1)
    expect(rendered.result.current.isChanging).toBe(false)
  })

  it('다시 조회가 실패하면 응답의 수가 남고, 그 뒤 조회가 성공하면 조회한 수다', async () => {
    const rendered = renderCart()
    await advance(0)
    handleWith(GET_CART, disconnect)

    await send(rendered, ({ remove }) => remove([1]))
    await advance(9_000)
    expect(rendered.result.current.cart.isError).toBe(true)
    expect(rendered.result.current.itemCount).toBe(1)

    answerWith(GET_CART, emptyCartAnswer(4))
    await act(async () => {
      await rendered.result.current.cart.refetch()
    })
    expect(rendered.result.current.itemCount).toBe(4)
  })

  it('다시 조회한 장바구니가 앞서 받은 것과 같으면 그 장바구니의 수다', async () => {
    answerWith(GET_CART, emptyCartAnswer(2))
    const rendered = renderCart()
    await advance(0)
    const releaseRefetched = holdNext(GET_CART)

    await send(rendered, ({ remove }) => remove([1]))
    expect(rendered.result.current.itemCount).toBe(1)

    releaseRefetched(emptyCartAnswer(2))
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

  it('로그인하지 않았으면 서버로 보내지 않고 로그인이 끝난 것으로 끝난다', async () => {
    signOut()
    const sent = await sendAdd(renderCart())

    expect(sent.response).toEqual({ kind: 'loginEnded' })
    expect(sent.result).toEqual({ outcome: { kind: 'loginEnded' }, refetchedQuantity: undefined })
    expect(sentRequests()).toHaveLength(0)
  })

  it('보낸 회원과 값으로 한 번 보내고, 다시 조회가 끝나기 전에 응답과 헤더의 수를 알리되 그때까지 남은 요청으로 본다', async () => {
    const rendered = renderCart()
    await advance(0)
    const releaseRefetched = holdNext(GET_CART)
    answerWith(ADD_CART_ITEM, addedCartItemAnswer({ productId: 1, quantity: 5, itemCount: 7 }))

    const sent = await sendAdd(rendered)
    expect(sentAdditions()).toEqual([{ productId: 1, quantity: 3 }])
    expect(sent.response).toEqual({ kind: 'succeeded', itemCount: 7 })
    expect(sent.result).toBeUndefined()
    expect(rendered.result.current.itemCount).toBe(7)
    expect(rendered.result.current.isChanging).toBe(true)

    const second = await sendAdd(rendered)
    expect(second.response).toBeUndefined()
    expect(second.result?.outcome).toEqual({ kind: 'notSent' })
    for (const { sent: sentOf, request } of REQUESTS) {
      expect((await send(rendered, request)).outcome).toEqual({ kind: 'notSent' })
      expect(sentOf()).toHaveLength(0)
    }
    expect(sentAdditions()).toHaveLength(1)

    releaseRefetched(emptyCartAnswer(8))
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
    ['INTERNAL_ERROR', { kind: 'unknown' }],
  ])('%s를 받으면 다시 보내지 않고 다시 조회한다', async (code, response) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    answerWith(ADD_CART_ITEM, cartErrorAnswer(code))
    const rendered = renderCart()
    await advance(0)

    const sent = await sendAdd(rendered)
    await advance(60_000)

    expect(sent.response).toEqual(response)
    expect(sent.result).toEqual({ outcome: response, refetchedQuantity: 2 })
    expect(sentAdditions()).toHaveLength(1)
    expect(cartRequests()).toHaveLength(2)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each([
    ['계약에 없는 code', cartErrorAnswer('CART_ITEM_NOT_FOUND')],
    ['다른 상품 번호가 온 응답', addedCartItemAnswer({ productId: 2, quantity: 3, itemCount: 2 })],
  ])('%s를 받으면 결과를 모름이고 console에 남긴다', async (_, answer) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    answerWith(ADD_CART_ITEM, answer)
    const rendered = renderCart()
    await advance(0)

    const sent = await sendAdd(rendered)

    expect(sent.response).toEqual({ kind: 'unknown' })
    expect(consoleError).toHaveBeenCalledTimes(1)
  })

  it('다시 조회한 장바구니에 그 상품이 없으면 수량이 0이고, 다시 조회가 실패하면 앞서 받은 장바구니가 있어도 수량이 없다', async () => {
    handleWith(ADD_CART_ITEM, async () => cartErrorAnswer('CART_QUANTITY_OUT_OF_RANGE'))
    const rendered = renderCart()
    await advance(0)

    fillCart(BUYER, [{ productId: 2, quantity: 1 }])
    expect((await sendAdd(rendered)).result?.refetchedQuantity).toBe(0)

    handleWith(GET_CART, disconnect)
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
    answerWith(ADD_CART_ITEM, disconnect)

    const sent = await sendAdd(rendered)
    expect(sentAdditions()).toHaveLength(1)
    expect(sent.response).toEqual({ kind: 'unknown' })

    act(() => onlineManager.setOnline(true))
    await advance(60_000)
    expect(sentAdditions()).toHaveLength(1)
  })

  it('먼저 나간 조회의 늦은 답이 다시 조회 전에 와도 헤더의 수는 응답의 수이고, 다시 조회가 실패해도 남는다', async () => {
    const releaseEarly = holdNext(GET_CART)
    handleWith(GET_CART, disconnect)
    answerWith(ADD_CART_ITEM, addedCartItemAnswer({ productId: 1, quantity: 5, itemCount: 3 }))
    const rendered = renderCart()

    await sendAdd(rendered)
    releaseEarly(emptyCartAnswer(2))
    await advance(0)
    expect(rendered.result.current.itemCount).toBe(3)
    expect(rendered.result.current.isChanging).toBe(true)

    await advance(9_000)
    expect(rendered.result.current.cart.isError).toBe(true)
    expect(rendered.result.current.isChanging).toBe(false)
    expect(rendered.result.current.itemCount).toBe(3)
  })
})
