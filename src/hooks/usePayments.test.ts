import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PaymentError, type Payment, type PaymentStart } from '../api/payments'
import { MOCK_CHECKOUT_CASES, getMockPayment, startMockPayment } from '../mocks/payments'
import { useAuthStore } from '../store/authStore'
import { renderHookWithProviders } from '../test/render'
import { paymentQueryKey, useMockCheckout, usePayment, useStartPayment } from './usePayments'

vi.mock('../mocks/payments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../mocks/payments')>()),
  getMockPayment: vi.fn(),
  startMockPayment: vi.fn(),
}))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getPayment = vi.mocked(getMockPayment)
const startPayment = vi.mocked(startMockPayment)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const PAYMENT = 'pay_1'
const READY: Payment = { paymentNumber: PAYMENT, status: 'READY' }
const PENDING: Payment = { paymentNumber: PAYMENT, status: 'PENDING' }
const SUCCEEDED: Payment = { paymentNumber: PAYMENT, status: 'SUCCEEDED' }
const START: PaymentStart = { paymentNumber: PAYMENT, status: 'READY', amount: 15000 }
const START_VARIABLES = { orderId: 7, provider: 'TOSSPAYMENTS', idempotencyKey: 'idem-1' } as const

/** 결제 상태 조회의 계약에 없는 응답이다. */
const OUTSIDE_CONTRACT: [string, () => Promise<Payment>][] = [
  ['계약에 없는 code', () => Promise.reject(new PaymentError('ORDER_ALREADY_PAID'))],
  ['결제 번호가 다른 응답', () => Promise.resolve({ ...READY, paymentNumber: 'pay_other' })],
  ['계약에 없는 상태', () => Promise.resolve({ paymentNumber: PAYMENT, status: 'DONE' } as unknown as Payment)],
  ['돌려줄 금액이 없는 받아들이지 않음', () => Promise.resolve({ paymentNumber: PAYMENT, status: 'REJECTED' } as Payment)],
]

const signIn = (email: string) => useAuthStore.setState({ user: { email, role: 'USER' } })

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** 인자를 바꿔 다시 그릴 수 있게 그린다. */
function renderPayment(initial: { enabled?: boolean; pollRound?: number | null } = {}) {
  let props = { enabled: true, pollRound: null as number | null, ...initial }
  const rendered = renderHookWithProviders(() => usePayment(PAYMENT, props.enabled, props.pollRound))
  const update = (next: Partial<typeof props>) => {
    props = { ...props, ...next }
    rendered.rerender()
  }
  return { ...rendered, update }
}

beforeEach(() => {
  vi.useFakeTimers()
  getPayment.mockReset()
  startPayment.mockReset()
  signIn(BUYER)
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

describe('usePayment: 확인 중', () => {
  it('앞 조회가 끝나고 3초 뒤 다시 조회하고 확인 중이 아닌 값을 받으면 멈춘다', async () => {
    getPayment.mockResolvedValueOnce(PENDING).mockResolvedValueOnce(PENDING).mockResolvedValue(SUCCEEDED)
    const { result } = renderPayment()

    await advance(0)
    expect(getPayment).toHaveBeenCalledTimes(1)
    expect(result.current.data).toEqual(PENDING)

    await advance(2_999)
    expect(getPayment).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(getPayment).toHaveBeenCalledTimes(2)

    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(3)
    expect(result.current.data).toEqual(SUCCEEDED)

    await advance(60_000)
    expect(getPayment).toHaveBeenCalledTimes(3)
  })

  it('3초는 앞 조회를 보낸 때가 아니라 끝난 때부터 센다', async () => {
    const slow = deferred<Payment>()
    getPayment.mockResolvedValueOnce(PENDING).mockReturnValueOnce(slow.promise).mockResolvedValue(PENDING)
    renderPayment()
    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(2)

    await advance(5_000)
    expect(getPayment).toHaveBeenCalledTimes(2)

    slow.resolve(PENDING)
    await advance(2_999)
    expect(getPayment).toHaveBeenCalledTimes(2)
    await advance(1)
    expect(getPayment).toHaveBeenCalledTimes(3)
  })

  it('조회가 실패해도 확인 중을 그대로 두고 3초 간격으로 이어 조회한다', async () => {
    getPayment.mockResolvedValueOnce(PENDING).mockRejectedValue(new Error('응답을 받지 못했습니다'))
    const { result } = renderPayment()
    await advance(0)

    await advance(3_000 * 6)
    expect(getPayment).toHaveBeenCalledTimes(7)
    expect(result.current.data).toEqual(PENDING)

    getPayment.mockResolvedValue(SUCCEEDED)
    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(8)
    expect(result.current.data).toEqual(SUCCEEDED)

    await advance(60_000)
    expect(getPayment).toHaveBeenCalledTimes(8)
  })

  it('화면을 떠나면 다시 조회하지 않는다', async () => {
    getPayment.mockResolvedValue(PENDING)
    const { unmount } = renderPayment()
    await advance(0)

    unmount()
    await advance(60_000)

    expect(getPayment).toHaveBeenCalledTimes(1)
  })

  it('다시 부르기를 기다리는 동안 화면을 떠나면 다시 부르지 않는다', async () => {
    getPayment.mockResolvedValueOnce(PENDING).mockRejectedValue(new Error('응답을 받지 못했습니다'))
    const { unmount } = renderPayment()
    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(2)

    unmount()
    await advance(60_000)

    expect(getPayment).toHaveBeenCalledTimes(2)
  })

  it('조회하지 않게 되면 예약한 다음 조회도 지운다', async () => {
    getPayment.mockResolvedValue(PENDING)
    const { update } = renderPayment()
    await advance(0)

    update({ enabled: false })
    await advance(60_000)

    expect(getPayment).toHaveBeenCalledTimes(1)
  })
})

describe('usePayment: 결제 대기', () => {
  it('다시 조회할 회차가 없으면 다시 조회하지 않는다', async () => {
    getPayment.mockResolvedValue(READY)
    const { result } = renderPayment()

    await advance(60_000)

    expect(getPayment).toHaveBeenCalledTimes(1)
    expect(result.current.data).toEqual(READY)
  })

  it('다시 조회할 회차가 있으면 첫 조회부터 30초 동안 앞 조회가 끝나고 3초 뒤에 다시 조회한다', async () => {
    getPayment.mockResolvedValue(READY)
    renderPayment({ pollRound: 1 })

    await advance(0)
    expect(getPayment).toHaveBeenCalledTimes(1)
    await advance(27_000)
    expect(getPayment).toHaveBeenCalledTimes(10)

    await advance(60_000)
    expect(getPayment).toHaveBeenCalledTimes(10)
  })

  it('다시 조회할 회차가 바뀌면 곧바로 조회하고 30초를 새로 센다', async () => {
    getPayment.mockResolvedValue(READY)
    const { update } = renderPayment({ pollRound: 1 })
    await advance(60_000)
    expect(getPayment).toHaveBeenCalledTimes(10)

    update({ pollRound: 2 })
    await advance(0)
    expect(getPayment).toHaveBeenCalledTimes(11)

    await advance(27_000)
    expect(getPayment).toHaveBeenCalledTimes(20)
    await advance(60_000)
    expect(getPayment).toHaveBeenCalledTimes(20)
  })

  it('조회하지 않는 동안 회차가 바뀌면 다시 조회할 때 30초를 새로 센다', async () => {
    getPayment.mockResolvedValue(READY)
    const { update } = renderPayment({ pollRound: 1 })
    await advance(60_000)

    update({ enabled: false, pollRound: 2 })
    await advance(10_000)
    expect(getPayment).toHaveBeenCalledTimes(10)

    update({ enabled: true })
    await advance(0)
    expect(getPayment).toHaveBeenCalledTimes(11)
    await advance(27_000)
    expect(getPayment).toHaveBeenCalledTimes(20)
    await advance(60_000)
    expect(getPayment).toHaveBeenCalledTimes(20)
  })

  it('30초 직전에 나간 조회의 답은 30초가 지나 와도 쓴다', async () => {
    const last = deferred<Payment>()
    getPayment.mockResolvedValue(READY)
    const { result } = renderPayment({ pollRound: 1 })
    await advance(24_000)
    getPayment.mockReturnValueOnce(last.promise)

    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(10)
    await advance(10_000)

    last.resolve(SUCCEEDED)
    await advance(0)

    expect(result.current.data).toEqual(SUCCEEDED)
    expect(getPayment).toHaveBeenCalledTimes(10)
  })

  it('실패한 조회를 다시 부르는 것도 30초 안에서 끝난다', async () => {
    getPayment.mockRejectedValue(new Error('응답을 받지 못했습니다'))
    const { result } = renderPayment({ pollRound: 1 })

    await advance(27_000)
    expect(getPayment).toHaveBeenCalledTimes(10)

    await advance(60_000)
    expect(getPayment).toHaveBeenCalledTimes(10)
    expect(result.current.isError).toBe(true)
  })

  it('조회가 끝내 실패해도 30초 동안 이어 조회해 바뀐 상태를 받는다', async () => {
    getPayment.mockRejectedValue(new Error('응답을 받지 못했습니다'))
    const { result } = renderPayment({ pollRound: 1 })
    await advance(9_000)
    expect(result.current.isError).toBe(true)

    getPayment.mockResolvedValue(SUCCEEDED)
    await advance(3_000)

    expect(result.current.data).toEqual(SUCCEEDED)
    await advance(60_000)
    expect(getPayment).toHaveBeenCalledTimes(5)
  })

  it('탭이 가려진 동안에도 이어 조회하고 실패한 조회도 다시 부른다', async () => {
    focusManager.setFocused(false)
    getPayment
      .mockRejectedValueOnce(new Error('응답을 받지 못했습니다'))
      .mockRejectedValueOnce(new Error('응답을 받지 못했습니다'))
      .mockResolvedValue(READY)
    renderPayment({ pollRound: 1 })

    await advance(27_000)

    expect(getPayment).toHaveBeenCalledTimes(10)
  })

  it('탭으로 돌아와 하는 조회는 30초를 늘리지 않는다', async () => {
    getPayment.mockResolvedValue(READY)
    renderPayment({ pollRound: 1 })
    await advance(10_000)
    const beforeFocus = getPayment.mock.calls.length

    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await advance(0)
    expect(getPayment.mock.calls.length).toBe(beforeFocus + 1)

    await advance(20_000)
    const atWindowEnd = getPayment.mock.calls.length
    await advance(60_000)

    expect(getPayment.mock.calls.length).toBe(atWindowEnd)
  })
})

describe('usePayment: 조회 실패', () => {
  it.each([
    ['응답을 못 받음', () => Promise.reject(new Error('응답을 받지 못했습니다'))],
    ['서버 오류', () => Promise.reject(new PaymentError('INTERNAL_ERROR'))],
  ])('%s이면 3초 간격으로 최대 3번 다시 부르고 그래도 실패하면 실패를 건넨다', async (_, respond) => {
    getPayment.mockImplementation(respond)
    const { result } = renderPayment()

    await advance(0)
    expect(getPayment).toHaveBeenCalledTimes(1)
    await advance(6_000)
    expect(getPayment).toHaveBeenCalledTimes(3)
    expect(result.current.isFetchedAfterMount).toBe(false)

    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(4)
    expect(result.current.isError).toBe(true)
    expect(result.current.isFetchedAfterMount).toBe(true)

    await advance(60_000)
    expect(getPayment).toHaveBeenCalledTimes(4)
  })

  it('다시 부른 조회가 답을 받으면 멈춘다', async () => {
    getPayment.mockRejectedValueOnce(new Error('응답을 받지 못했습니다')).mockResolvedValue(READY)
    const { result } = renderPayment()

    await advance(60_000)

    expect(getPayment).toHaveBeenCalledTimes(2)
    expect(result.current.data).toEqual(READY)
    expect(result.current.isError).toBe(false)
  })

  it.each(OUTSIDE_CONTRACT)('%s이면 다시 부르지 않고 실패를 건네며 console에 남긴다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getPayment.mockImplementation(respond)
    const { result } = renderPayment()

    await advance(60_000)

    expect(getPayment).toHaveBeenCalledTimes(1)
    expect(result.current.isError).toBe(true)
    expect(result.current.isFetchedAfterMount).toBe(true)
    expect(consoleError).toHaveBeenCalledTimes(1)
    consoleError.mockRestore()
  })

  it.each(OUTSIDE_CONTRACT)('확인 중이던 결제의 다음 조회 응답이 %s이어도 확인 중을 두고 이어 조회해 바뀐 상태를 받는다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getPayment.mockResolvedValueOnce(PENDING).mockImplementationOnce(respond).mockResolvedValue(SUCCEEDED)
    const { result } = renderPayment()
    await advance(0)

    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(2)
    expect(result.current.isError).toBe(true)
    expect(result.current.data).toEqual(PENDING)

    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(3)
    expect(result.current.data).toEqual(SUCCEEDED)
    consoleError.mockRestore()
  })

  it.each(OUTSIDE_CONTRACT)('다시 조회할 회차가 있는 결제 대기는 조회 응답이 %s이어도 30초 동안 이어 조회한다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    getPayment.mockImplementationOnce(respond).mockResolvedValue(READY)
    const { result } = renderPayment({ pollRound: 1 })
    await advance(0)
    expect(result.current.isError).toBe(true)

    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(2)
    expect(result.current.data).toEqual(READY)
    consoleError.mockRestore()
  })

  it('결제를 찾을 수 없다는 거절은 다시 부르지 않는다', async () => {
    getPayment.mockRejectedValue(new PaymentError('PAYMENT_NOT_FOUND'))
    const { result } = renderPayment({ pollRound: 1 })

    await advance(60_000)

    expect(getPayment).toHaveBeenCalledTimes(1)
    expect(result.current.isError).toBe(true)
  })
})

describe('usePayment: 회원', () => {
  it('회원이 바뀌면 앞 회원 key의 cache를 읽지 않고 새 회원 key로 다시 조회한다', async () => {
    getPayment.mockResolvedValueOnce(READY).mockResolvedValue(SUCCEEDED)
    const { result, queryClient } = renderPayment()
    await advance(0)
    expect(result.current.data).toEqual(READY)

    act(() => signIn(OTHER_BUYER))
    expect(result.current.data).toBeUndefined()

    await advance(0)
    expect(getPayment).toHaveBeenCalledTimes(2)
    expect(result.current.data).toEqual(SUCCEEDED)
    expect(queryClient.getQueryData(paymentQueryKey(BUYER, PAYMENT))).toBeUndefined()
    expect(queryClient.getQueryData(paymentQueryKey(OTHER_BUYER, PAYMENT))).toEqual(SUCCEEDED)
  })
})

describe('useStartPayment', () => {
  const start = (result: { current: ReturnType<typeof useStartPayment> }) =>
    act(() => {
      result.current.mutate(START_VARIABLES)
    })

  it.each([
    ['응답을 못 받으면', () => Promise.reject(new Error('응답을 받지 못했습니다'))],
    ['INTERNAL_ERROR면', () => Promise.reject(new PaymentError('INTERNAL_ERROR'))],
    ['다른 요청에만 있는 code면', () => Promise.reject(new PaymentError('PAYMENT_PG_UNAVAILABLE'))],
    ['계약에 없는 code면', () => Promise.reject(new PaymentError('SOMETHING_NEW'))],
    ['결제 번호가 없는 응답이면', () => Promise.resolve({ ...START, paymentNumber: '' })],
    ['결제 금액이 양수가 아닌 응답이면', () => Promise.resolve({ ...START, amount: 0 })],
    ['계약에 없는 상태면', () => Promise.resolve({ ...START, status: 'DONE' } as unknown as PaymentStart)],
  ])('%s 같은 결제 멱등 키로 3초 간격으로 최대 3번 다시 보내고 키를 유지하게 한다', async (_, respond) => {
    startPayment.mockImplementation(respond)
    const { result } = renderHookWithProviders(() => useStartPayment())

    start(result)
    await advance(0)
    expect(startPayment).toHaveBeenCalledTimes(1)
    await advance(2_999)
    expect(startPayment).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(startPayment).toHaveBeenCalledTimes(2)
    await advance(6_000)
    expect(startPayment).toHaveBeenCalledTimes(4)
    await advance(60_000)
    expect(startPayment).toHaveBeenCalledTimes(4)

    for (const call of startPayment.mock.calls) {
      expect(call).toEqual([BUYER, { orderId: 7, provider: 'TOSSPAYMENTS' }, 'idem-1'])
    }
    expect(result.current.data).toBeUndefined()
    expect(result.current.isResultUnknown).toBe(true)
    expect(result.current.keepIdempotencyKey).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
  })

  it('다시 보낸 결제 시작이 응답을 받으면 그 자리에서 멈추고 키를 버리게 한다', async () => {
    startPayment.mockRejectedValueOnce(new Error('응답을 받지 못했습니다')).mockResolvedValue(START)
    const { result } = renderHookWithProviders(() => useStartPayment())

    start(result)
    await advance(60_000)

    expect(startPayment).toHaveBeenCalledTimes(2)
    expect(result.current.data).toEqual(START)
    expect(result.current.isResultUnknown).toBe(false)
    expect(result.current.keepIdempotencyKey).toBe(false)
  })

  it('거절 code는 다시 보내지 않고 건넨다', async () => {
    startPayment.mockRejectedValue(new PaymentError('ORDER_ALREADY_PAID'))
    const { result } = renderHookWithProviders(() => useStartPayment())

    start(result)
    await advance(60_000)

    expect(startPayment).toHaveBeenCalledTimes(1)
    expect(result.current.rejectedCode).toBe('ORDER_ALREADY_PAID')
    expect(result.current.isResultUnknown).toBe(false)
    expect(result.current.keepIdempotencyKey).toBe(false)
  })

  it('오프라인이어도 미루지 않고 보낸다', async () => {
    onlineManager.setOnline(false)
    startPayment.mockResolvedValue(START)
    const { result } = renderHookWithProviders(() => useStartPayment())

    start(result)
    await advance(0)

    expect(startPayment).toHaveBeenCalledTimes(1)
    expect(result.current.data).toEqual(START)
  })

  it('응답을 기다리는 동안 화면이 사라지면 남은 재시도가 나가지 않는다', async () => {
    const first = deferred<PaymentStart>()
    startPayment.mockReturnValueOnce(first.promise).mockRejectedValue(new Error('응답을 받지 못했습니다'))
    const { result, unmount } = renderHookWithProviders(() => useStartPayment())
    start(result)
    await advance(0)

    unmount()
    first.reject(new Error('응답을 받지 못했습니다'))
    await advance(60_000)

    expect(startPayment).toHaveBeenCalledTimes(1)
  })

  it('다시 보내기를 기다리는 동안 화면이 사라지면 남은 재시도가 나가지 않는다', async () => {
    startPayment.mockRejectedValue(new Error('응답을 받지 못했습니다'))
    const { result, unmount } = renderHookWithProviders(() => useStartPayment())
    start(result)
    await advance(4_500)
    expect(startPayment).toHaveBeenCalledTimes(2)

    unmount()
    await advance(60_000)

    expect(startPayment).toHaveBeenCalledTimes(2)
  })
})

describe('useMockCheckout', () => {
  it('mock 결제창의 경우 목록과 고른 경우를 담은 결제 키 만들기를 건넨다', () => {
    const { result } = renderHookWithProviders(() => useMockCheckout())

    expect(result.current.cases).toBe(MOCK_CHECKOUT_CASES)
    expect(result.current.createPaymentKey('PENDING', 'FAILED')).toMatch(/^mock\.PENDING\.FAILED\./)
  })
})
