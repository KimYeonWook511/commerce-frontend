import { act } from '@testing-library/react'
import { focusManager, notifyManager } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type InProgressOrder, type OrderList } from '../api/orders'
import { getMockInProgressOrder, getMockOrders } from '../mocks/orders'
import { useAuthStore } from '../store/authStore'
import { renderHookWithProviders } from '../test/render'
import { useInProgressOrder, useOrders } from './useOrders'

vi.mock('../mocks/orders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../mocks/orders')>()),
  getMockInProgressOrder: vi.fn(),
  getMockOrders: vi.fn(),
}))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getInProgressOrder = vi.mocked(getMockInProgressOrder)
const getOrders = vi.mocked(getMockOrders)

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

const signIn = (email: string) => useAuthStore.setState({ user: { email, role: 'USER' } })

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

beforeEach(() => {
  vi.useFakeTimers()
  getInProgressOrder.mockReset()
  getOrders.mockReset()
  signIn(BUYER)
})

afterEach(() => {
  focusManager.setFocused(undefined)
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
