import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  OrderError,
  type AbandonedOrder,
  type CreateOrderRequest,
  type CreatedOrder,
  type InProgressOrder,
  type OrderList,
} from '../api/orders'
import { abandonMockOrder, createMockOrder, getMockInProgressOrder, getMockOrders } from '../mocks/orders'
import { useAuthStore } from '../store/authStore'
import { renderHookWithProviders } from '../test/render'
import { useAbandonOrder, useCreateOrder, useInProgressOrder, useOrders, type CreateOrderVariables } from './useOrders'

vi.mock('../mocks/orders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../mocks/orders')>()),
  getMockInProgressOrder: vi.fn(),
  getMockOrders: vi.fn(),
  createMockOrder: vi.fn(),
  abandonMockOrder: vi.fn(),
}))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getInProgressOrder = vi.mocked(getMockInProgressOrder)
const getOrders = vi.mocked(getMockOrders)
const createOrder = vi.mocked(createMockOrder)
const abandonOrder = vi.mocked(abandonMockOrder)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const ORDER: InProgressOrder = {
  orderId: 7,
  totalPrice: 15000,
  orderSource: 'DIRECT',
  items: [{ productId: 1, productName: '상품', unitPrice: 15000, quantity: 1 }],
}
const OTHER_ORDER: InProgressOrder = { ...ORDER, orderId: 8 }
const EMPTY_LIST: OrderList = { orders: [], nextCursor: null }
const NO_RESPONSE = new Error('응답을 받지 못했습니다')
const CREATE_BODY: CreateOrderRequest = {
  items: [{ productId: 1, quantity: 2 }],
  expectedAmount: 30000,
  orderSource: 'DIRECT',
}
const CREATE_VARIABLES: CreateOrderVariables = { body: CREATE_BODY, idempotencyKey: 'order-key-1' }
const CREATED: CreatedOrder = { orderId: 7, totalPrice: 30000, status: 'INIT' }
const ABANDONED: AbandonedOrder = { orderId: 7, status: 'CANCELED' }

const signIn = (email: string) => useAuthStore.setState({ user: { email, role: 'USER' } })

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

/** 주문이 바뀌면 다시 불러야 할 query를 미리 채운다. */
const seedOrderRelatedQueries = (queryClient: QueryClient): QueryKey[] => {
  const keys: QueryKey[] = [
    ['product', 1],
    ['products', undefined, undefined],
    ['orders', BUYER, 'list'],
    ['orders', BUYER, 'inProgress'],
  ]
  keys.forEach((key) => queryClient.setQueryData(key, {}))
  return keys
}

const isInvalidated = (queryClient: QueryClient, key: QueryKey) => queryClient.getQueryState(key)?.isInvalidated

beforeEach(() => {
  vi.useFakeTimers()
  getInProgressOrder.mockReset()
  getOrders.mockReset()
  createOrder.mockReset()
  abandonOrder.mockReset()
  signIn(BUYER)
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

describe('useInProgressOrder', () => {
  it('조회할지가 거짓이면 조회하지 않는다', async () => {
    getInProgressOrder.mockResolvedValue(ORDER)
    renderHookWithProviders(() => useInProgressOrder(false))

    await advance(10_000)

    expect(getInProgressOrder).not.toHaveBeenCalled()
  })

  it('진행 중인 주문이 없으면 null을 건넨다', async () => {
    getInProgressOrder.mockResolvedValue(null)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(0)

    expect(result.current.isFetchedAfterMount).toBe(true)
    expect(result.current.data).toBeNull()
  })

  it('앞서 받은 결과가 cache에 있어도 이 화면을 연 뒤의 조회가 끝나야 끝났다고 건넨다', async () => {
    getInProgressOrder.mockResolvedValueOnce({ ...ORDER, pendingPaymentNumber: 'pay_1' }).mockResolvedValue(ORDER)
    const first = renderHookWithProviders(() => useInProgressOrder(true))
    await advance(0)
    first.unmount()

    const { result } = renderHookWithProviders(() => useInProgressOrder(true), { queryClient: first.queryClient })
    expect(result.current.data).toEqual({ ...ORDER, pendingPaymentNumber: 'pay_1' })
    expect(result.current.isFetchedAfterMount).toBe(false)

    await advance(0)
    expect(getInProgressOrder).toHaveBeenCalledTimes(2)
    expect(result.current.isFetchedAfterMount).toBe(true)
    expect(result.current.data).toEqual(ORDER)
  })

  it('조회가 실패하면 3초 간격으로 최대 3번 다시 부르고 그래도 실패하면 실패를 건넨다', async () => {
    getInProgressOrder.mockRejectedValue(new Error('응답을 받지 못했습니다'))
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(0)
    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
    await advance(2_999)
    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(getInProgressOrder).toHaveBeenCalledTimes(2)
    await advance(3_000)
    expect(result.current.isError).toBe(false)

    await advance(3_000)
    expect(getInProgressOrder).toHaveBeenCalledTimes(4)
    expect(result.current.isError).toBe(true)

    await advance(60_000)
    expect(getInProgressOrder).toHaveBeenCalledTimes(4)
  })

  it('4xx 응답은 다시 부르지 않고 실패를 건넨다', async () => {
    const config = { headers: new AxiosHeaders() }
    getInProgressOrder.mockRejectedValue(
      new AxiosError('Request failed with status code 403', AxiosError.ERR_BAD_REQUEST, config, undefined, {
        status: 403,
        statusText: 'Forbidden',
        data: null,
        headers: {},
        config,
      }),
    )
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(60_000)

    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
    expect(result.current.isError).toBe(true)
  })

  it('다시 부른 조회가 답을 받으면 멈춘다', async () => {
    getInProgressOrder.mockRejectedValueOnce(new Error('응답을 받지 못했습니다')).mockResolvedValue(ORDER)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true))

    await advance(60_000)

    expect(getInProgressOrder).toHaveBeenCalledTimes(2)
    expect(result.current.data).toEqual(ORDER)
  })

  it('탭으로 돌아와도 다시 조회하지 않는다', async () => {
    getInProgressOrder.mockResolvedValue(ORDER)
    renderHookWithProviders(() => useInProgressOrder(true))
    await advance(0)

    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await advance(0)

    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
  })

  it('회원이 바뀌면 앞 회원 key의 cache를 읽지 않고 새 회원의 이메일로 다시 조회한다', async () => {
    getInProgressOrder.mockResolvedValueOnce(ORDER).mockResolvedValue(OTHER_ORDER)
    const { result, queryClient } = renderHookWithProviders(() => useInProgressOrder(true))
    await advance(0)
    expect(result.current.data).toEqual(ORDER)

    act(() => signIn(OTHER_BUYER))
    expect(result.current.data).toBeUndefined()

    await advance(0)
    expect(getInProgressOrder.mock.calls).toEqual([[BUYER], [OTHER_BUYER]])
    expect(result.current.data).toEqual(OTHER_ORDER)
    expect(queryClient.getQueryData(['orders', BUYER, 'inProgress'])).toEqual(ORDER)
  })
})

describe('useInProgressOrder 재시도 선택', () => {
  it('none이면 조회가 실패해도 다시 부르지 않고 실패를 건넨다', async () => {
    getInProgressOrder.mockRejectedValue(NO_RESPONSE)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'none'))

    await advance(0)
    expect(result.current.isError).toBe(true)
    expect(result.current.isOther).toBe(false)

    await advance(60_000)
    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
  })

  it('requery면 3초 간격으로 3번 다시 부르고 그래도 실패하면 실패를 건넨다', async () => {
    getInProgressOrder.mockRejectedValue(new OrderError('INTERNAL_ERROR'))
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'requery'))

    await advance(0)
    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
    await advance(2_999)
    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(getInProgressOrder).toHaveBeenCalledTimes(2)
    await advance(6_000)
    expect(getInProgressOrder).toHaveBeenCalledTimes(4)
    expect(result.current.isError).toBe(true)

    await advance(60_000)
    expect(getInProgressOrder).toHaveBeenCalledTimes(4)
  })

  it('requery여도 계약에 없는 code는 다시 부르지 않고 그 밖으로 건넨다', async () => {
    getInProgressOrder.mockRejectedValue(new OrderError('SOMETHING_NEW'))
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'requery'))

    await advance(60_000)

    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
    expect(result.current.isOther).toBe(true)
  })

  it('주문 경로가 계약에 없는 응답은 그 밖으로 건넨다', async () => {
    getInProgressOrder.mockResolvedValue({ ...ORDER, orderSource: 'GIFT' } as unknown as InProgressOrder)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'none'))

    await advance(0)

    expect(result.current.isError).toBe(true)
    expect(result.current.isOther).toBe(true)
  })

  it('none은 오프라인이어도 미루지 않고 바로 부른다', async () => {
    onlineManager.setOnline(false)
    getInProgressOrder.mockResolvedValue(ORDER)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'none'))

    await advance(0)

    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
    expect(result.current.data).toEqual(ORDER)
  })

  it('requery는 오프라인이어도 미루지 않고 바로 부르고 다시 부른다', async () => {
    onlineManager.setOnline(false)
    getInProgressOrder.mockRejectedValueOnce(NO_RESPONSE).mockResolvedValue(ORDER)
    const { result } = renderHookWithProviders(() => useInProgressOrder(true, 'requery'))

    await advance(0)
    expect(getInProgressOrder).toHaveBeenCalledTimes(1)
    await advance(3_000)

    expect(getInProgressOrder).toHaveBeenCalledTimes(2)
    expect(result.current.data).toEqual(ORDER)
  })

  it('requery로 다시 부르기를 기다리던 화면이 사라지면 남은 재시도를 보내지 않는다', async () => {
    getInProgressOrder.mockRejectedValue(NO_RESPONSE)
    const { unmount } = renderHookWithProviders(() => useInProgressOrder(true, 'requery'))
    await advance(3_000)
    expect(getInProgressOrder).toHaveBeenCalledTimes(2)

    unmount()
    await advance(60_000)

    expect(getInProgressOrder).toHaveBeenCalledTimes(2)
  })
})

describe('useCreateOrder', () => {
  const send = (result: { current: ReturnType<typeof useCreateOrder> }) =>
    act(() => {
      result.current.mutate(CREATE_VARIABLES)
    })

  it('로그인한 이메일과 요청 본문, 주문 멱등 키를 mock에 넘기고 만든 주문을 건넨다', async () => {
    createOrder.mockResolvedValue(CREATED)
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(0)

    expect(createOrder.mock.calls).toEqual([[BUYER, CREATE_BODY, 'order-key-1']])
    expect(result.current.data).toEqual(CREATED)
    expect(result.current.isResultUnknown).toBe(false)
  })

  it('응답을 못 받으면 같은 키와 본문으로 3초 간격으로 최대 3번 다시 보내고 그래도 모르면 결과를 모른다고 건넨다', async () => {
    createOrder.mockRejectedValue(NO_RESPONSE)
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(0)
    expect(createOrder).toHaveBeenCalledTimes(1)
    await advance(2_999)
    expect(createOrder).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(createOrder).toHaveBeenCalledTimes(2)
    expect(result.current.isPending).toBe(true)

    await advance(6_000)
    expect(createOrder).toHaveBeenCalledTimes(4)
    expect(createOrder.mock.calls.every((call) => call[1] === CREATE_BODY && call[2] === 'order-key-1')).toBe(true)
    expect(result.current.isResultUnknown).toBe(true)
    expect(result.current.rejectedCode).toBeNull()

    await advance(60_000)
    expect(createOrder).toHaveBeenCalledTimes(4)
  })

  it('INTERNAL_ERROR 뒤 다시 보낸 요청이 답을 받으면 그 주문을 건넨다', async () => {
    createOrder.mockRejectedValueOnce(new OrderError('INTERNAL_ERROR')).mockResolvedValue(CREATED)
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(3_000)

    expect(createOrder).toHaveBeenCalledTimes(2)
    expect(result.current.data).toEqual(CREATED)
  })

  it('계약의 거부는 다시 보내지 않고 거절 코드를 건넨다', async () => {
    createOrder.mockRejectedValue(new OrderError('ORDER_OUT_OF_STOCK'))
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(60_000)

    expect(createOrder).toHaveBeenCalledTimes(1)
    expect(result.current.rejectedCode).toBe('ORDER_OUT_OF_STOCK')
    expect(result.current.isResultUnknown).toBe(false)
    expect(result.current.isOther).toBe(false)
  })

  it('계약에 없는 code나 주문 상태는 다시 보내지 않고 그 밖으로 건넨다', async () => {
    createOrder.mockRejectedValueOnce(new OrderError('PAYMENT_NOT_FOUND'))
    const unknownCode = renderHookWithProviders(() => useCreateOrder())
    send(unknownCode.result)
    await advance(60_000)
    expect(unknownCode.result.current.isOther).toBe(true)

    createOrder.mockResolvedValueOnce({ ...CREATED, status: 'RECEIVED' } as unknown as CreatedOrder)
    const unknownStatus = renderHookWithProviders(() => useCreateOrder())
    send(unknownStatus.result)
    await advance(60_000)
    expect(unknownStatus.result.current.isOther).toBe(true)
    expect(unknownStatus.result.current.data).toBeUndefined()

    expect(createOrder).toHaveBeenCalledTimes(2)
  })

  it('오프라인이어도 미루지 않고 바로 보내고 다시 보낸다', async () => {
    onlineManager.setOnline(false)
    createOrder.mockRejectedValueOnce(NO_RESPONSE).mockResolvedValue(CREATED)
    const { result } = renderHookWithProviders(() => useCreateOrder())

    send(result)
    await advance(0)
    expect(createOrder).toHaveBeenCalledTimes(1)
    await advance(3_000)

    expect(createOrder).toHaveBeenCalledTimes(2)
    expect(result.current.data).toEqual(CREATED)
  })

  it('다시 보내기를 기다리던 화면이 사라지면 남은 재시도를 보내지 않는다', async () => {
    createOrder.mockRejectedValue(NO_RESPONSE)
    const { result, unmount } = renderHookWithProviders(() => useCreateOrder())
    send(result)
    await advance(3_000)
    expect(createOrder).toHaveBeenCalledTimes(2)

    unmount()
    await advance(60_000)

    expect(createOrder).toHaveBeenCalledTimes(2)
  })

  it('주문 생성 뒤 상품과 회원의 주문을 새로 부르게 한다', async () => {
    createOrder.mockResolvedValue(CREATED)
    const { result, queryClient } = renderHookWithProviders(() => useCreateOrder())
    const keys = seedOrderRelatedQueries(queryClient)

    send(result)
    await advance(0)

    expect(keys.map((key) => isInvalidated(queryClient, key))).toEqual([true, true, true, true])
  })
})

describe('useAbandonOrder', () => {
  const send = (result: { current: ReturnType<typeof useAbandonOrder> }) =>
    act(() => {
      result.current.mutate(7)
    })

  it('로그인한 이메일과 주문 번호를 mock에 넘기고 포기한 주문을 건넨다', async () => {
    abandonOrder.mockResolvedValue(ABANDONED)
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(0)

    expect(abandonOrder.mock.calls).toEqual([[BUYER, 7]])
    expect(result.current.data).toEqual(ABANDONED)
  })

  it('응답을 못 받으면 같은 주문 번호로 3초 간격으로 최대 3번 다시 보내고 그래도 모르면 결과를 모른다고 건넨다', async () => {
    abandonOrder.mockRejectedValue(new OrderError('INTERNAL_ERROR'))
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(0)
    expect(abandonOrder).toHaveBeenCalledTimes(1)
    await advance(2_999)
    expect(abandonOrder).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(abandonOrder).toHaveBeenCalledTimes(2)

    await advance(6_000)
    expect(abandonOrder.mock.calls).toEqual([
      [BUYER, 7],
      [BUYER, 7],
      [BUYER, 7],
      [BUYER, 7],
    ])
    expect(result.current.isResultUnknown).toBe(true)

    await advance(60_000)
    expect(abandonOrder).toHaveBeenCalledTimes(4)
  })

  it('계약의 거부는 다시 보내지 않고 거절 코드를 건넨다', async () => {
    abandonOrder.mockRejectedValue(new OrderError('PAYMENT_RESULT_PENDING'))
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(60_000)

    expect(abandonOrder).toHaveBeenCalledTimes(1)
    expect(result.current.rejectedCode).toBe('PAYMENT_RESULT_PENDING')
  })

  it('요청한 것과 다른 주문 번호의 응답은 그 밖으로 건넨다', async () => {
    abandonOrder.mockResolvedValue({ ...ABANDONED, orderId: 8 })
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(60_000)

    expect(abandonOrder).toHaveBeenCalledTimes(1)
    expect(result.current.isOther).toBe(true)
    expect(result.current.data).toBeUndefined()
  })

  it('오프라인이어도 미루지 않고 바로 보낸다', async () => {
    onlineManager.setOnline(false)
    abandonOrder.mockResolvedValue(ABANDONED)
    const { result } = renderHookWithProviders(() => useAbandonOrder())

    send(result)
    await advance(0)

    expect(abandonOrder).toHaveBeenCalledTimes(1)
    expect(result.current.data).toEqual(ABANDONED)
  })

  it('다시 보내기를 기다리던 화면이 사라지면 남은 재시도를 보내지 않는다', async () => {
    abandonOrder.mockRejectedValue(NO_RESPONSE)
    const { result, unmount } = renderHookWithProviders(() => useAbandonOrder())
    send(result)
    await advance(0)
    expect(abandonOrder).toHaveBeenCalledTimes(1)

    unmount()
    await advance(60_000)

    expect(abandonOrder).toHaveBeenCalledTimes(1)
  })

  it('포기 뒤 상품과 회원의 주문을 새로 부르게 한다', async () => {
    abandonOrder.mockResolvedValue(ABANDONED)
    const { result, queryClient } = renderHookWithProviders(() => useAbandonOrder())
    const keys = seedOrderRelatedQueries(queryClient)

    send(result)
    await advance(0)

    expect(keys.map((key) => isInvalidated(queryClient, key))).toEqual([true, true, true, true])
  })
})

describe('useOrders', () => {
  it('회원이 바뀌면 앞 회원 key의 주문 내역을 읽지 않고 새 회원의 이메일로 다시 조회한다', async () => {
    getOrders.mockResolvedValue(EMPTY_LIST)
    const { result } = renderHookWithProviders(() => useOrders())
    await advance(0)
    expect(result.current.data?.pages).toEqual([EMPTY_LIST])

    act(() => signIn(OTHER_BUYER))
    expect(result.current.data).toBeUndefined()

    await advance(0)
    expect(getOrders.mock.calls).toEqual([
      [BUYER, null],
      [OTHER_BUYER, null],
    ])
    expect(result.current.data?.pages).toEqual([EMPTY_LIST])
  })
})
