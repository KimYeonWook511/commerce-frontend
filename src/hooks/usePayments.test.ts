import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Payment, type PaymentStart } from '../api/payments'
import { MOCK_CHECKOUT_CASES } from '../mocks/payments'
import { useAuthStore } from '../store/authStore'
import { answerWith, disconnect, handleWith, type Answer, type Handler } from '../test/authServer'
import { answerAsMember, loginAnswer, signIn } from '../test/member'
import {
  GET_PAYMENT,
  START_PAYMENT,
  paymentAnswer,
  paymentErrorAnswer,
  paymentKeys,
  paymentRequests,
  startRequests,
} from '../test/orders'
import { renderHookWithProviders } from '../test/render'
import { paymentQueryKey, useMockCheckout, usePayment, useStartPayment } from './usePayments'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const PAYMENT = 'pay_1'
const READY: Payment = { paymentNumber: PAYMENT, status: 'READY' }
const PENDING: Payment = { paymentNumber: PAYMENT, status: 'PENDING' }
const SUCCEEDED: Payment = { paymentNumber: PAYMENT, status: 'SUCCEEDED' }
const START: PaymentStart = { paymentNumber: PAYMENT, status: 'READY', amount: 15000 }
const START_VARIABLES = { orderId: 7, provider: 'TOSSPAYMENTS', idempotencyKey: 'idem-1' } as const

/** 결제 상태 조회의 계약에 없는 응답이다. */
const OUTSIDE_CONTRACT: [string, Handler][] = [
  ['계약에 없는 code', async () => paymentErrorAnswer('ORDER_ALREADY_PAID')],
  ['결제 번호가 다른 응답', async () => paymentAnswer({ ...READY, paymentNumber: 'pay_other' })],
  ['계약에 없는 상태', async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'DONE' })],
  ['돌려줄 금액이 없는 받아들이지 않음', async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'REJECTED' })],
]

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
  localStorage.clear()
  signIn(BUYER)
  answerAsMember()
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

describe('usePayment: 확인 중', () => {
  it('앞 조회가 끝나고 3초 뒤 다시 조회하고 확인 중이 아닌 값을 받으면 멈춘다', async () => {
    answerWith(GET_PAYMENT, paymentAnswer(PENDING))
    answerWith(GET_PAYMENT, paymentAnswer(PENDING))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { result } = renderPayment()

    await advance(0)
    expect(paymentRequests()).toHaveLength(1)
    expect(result.current.data).toEqual(PENDING)

    await advance(2_999)
    expect(paymentRequests()).toHaveLength(1)
    await advance(1)
    expect(paymentRequests()).toHaveLength(2)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(3)
    expect(result.current.data).toEqual(SUCCEEDED)

    await advance(60_000)
    expect(paymentRequests()).toHaveLength(3)
  })

  it('3초는 앞 조회를 보낸 때가 아니라 끝난 때부터 센다', async () => {
    const slow = deferred<Answer>()
    answerWith(GET_PAYMENT, paymentAnswer(PENDING))
    answerWith(GET_PAYMENT, () => slow.promise)
    handleWith(GET_PAYMENT, async () => paymentAnswer(PENDING))
    renderPayment()
    await advance(3_000)
    expect(paymentRequests()).toHaveLength(2)

    await advance(5_000)
    expect(paymentRequests()).toHaveLength(2)

    slow.resolve(paymentAnswer(PENDING))
    await advance(2_999)
    expect(paymentRequests()).toHaveLength(2)
    await advance(1)
    expect(paymentRequests()).toHaveLength(3)
  })

  it('조회가 실패해도 확인 중을 그대로 두고 3초 간격으로 이어 조회한다', async () => {
    answerWith(GET_PAYMENT, paymentAnswer(PENDING))
    handleWith(GET_PAYMENT, disconnect)
    const { result } = renderPayment()
    await advance(0)

    await advance(3_000 * 6)
    expect(paymentRequests()).toHaveLength(7)
    expect(result.current.data).toEqual(PENDING)

    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    await advance(3_000)
    expect(paymentRequests()).toHaveLength(8)
    expect(result.current.data).toEqual(SUCCEEDED)

    await advance(60_000)
    expect(paymentRequests()).toHaveLength(8)
  })

  it('화면을 떠나면 다시 조회하지 않는다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(PENDING))
    const { unmount } = renderPayment()
    await advance(0)

    unmount()
    await advance(60_000)

    expect(paymentRequests()).toHaveLength(1)
  })

  it('다시 부르기를 기다리는 동안 화면을 떠나면 다시 부르지 않는다', async () => {
    answerWith(GET_PAYMENT, paymentAnswer(PENDING))
    handleWith(GET_PAYMENT, disconnect)
    const { unmount } = renderPayment()
    await advance(3_000)
    expect(paymentRequests()).toHaveLength(2)

    unmount()
    await advance(60_000)

    expect(paymentRequests()).toHaveLength(2)
  })

  it('조회하지 않게 되면 예약한 다음 조회도 지운다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(PENDING))
    const { update } = renderPayment()
    await advance(0)

    update({ enabled: false })
    await advance(60_000)

    expect(paymentRequests()).toHaveLength(1)
  })
})

describe('usePayment: 결제 대기', () => {
  it('다시 조회할 회차가 없으면 다시 조회하지 않는다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderPayment()

    await advance(60_000)

    expect(paymentRequests()).toHaveLength(1)
    expect(result.current.data).toEqual(READY)
  })

  it('다시 조회할 회차가 있으면 첫 조회부터 30초 동안 앞 조회가 끝나고 3초 뒤에 다시 조회한다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderPayment({ pollRound: 1 })

    await advance(0)
    expect(paymentRequests()).toHaveLength(1)
    await advance(27_000)
    expect(paymentRequests()).toHaveLength(10)

    await advance(60_000)
    expect(paymentRequests()).toHaveLength(10)
  })

  it('다시 조회할 회차가 바뀌면 곧바로 조회하고 30초를 새로 센다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { update } = renderPayment({ pollRound: 1 })
    await advance(60_000)
    expect(paymentRequests()).toHaveLength(10)

    update({ pollRound: 2 })
    await advance(0)
    expect(paymentRequests()).toHaveLength(11)

    await advance(27_000)
    expect(paymentRequests()).toHaveLength(20)
    await advance(60_000)
    expect(paymentRequests()).toHaveLength(20)
  })

  it('조회하지 않는 동안 회차가 바뀌면 다시 조회할 때 30초를 새로 센다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { update } = renderPayment({ pollRound: 1 })
    await advance(60_000)

    update({ enabled: false, pollRound: 2 })
    await advance(10_000)
    expect(paymentRequests()).toHaveLength(10)

    update({ enabled: true })
    await advance(0)
    expect(paymentRequests()).toHaveLength(11)
    await advance(27_000)
    expect(paymentRequests()).toHaveLength(20)
    await advance(60_000)
    expect(paymentRequests()).toHaveLength(20)
  })

  it('30초 직전에 나간 조회의 답은 30초가 지나 와도 쓴다', async () => {
    const last = deferred<Answer>()
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderPayment({ pollRound: 1 })
    await advance(24_000)
    answerWith(GET_PAYMENT, () => last.promise)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(10)
    await advance(10_000)

    last.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)

    expect(result.current.data).toEqual(SUCCEEDED)
    expect(paymentRequests()).toHaveLength(10)
  })

  it('실패한 조회를 다시 부르는 것도 30초 안에서 끝난다', async () => {
    handleWith(GET_PAYMENT, disconnect)
    const { result } = renderPayment({ pollRound: 1 })

    await advance(27_000)
    expect(paymentRequests()).toHaveLength(10)

    await advance(60_000)
    expect(paymentRequests()).toHaveLength(10)
    expect(result.current.isError).toBe(true)
  })

  it('조회가 끝내 실패해도 30초 동안 이어 조회해 바뀐 상태를 받는다', async () => {
    handleWith(GET_PAYMENT, disconnect)
    const { result } = renderPayment({ pollRound: 1 })
    await advance(9_000)
    expect(result.current.isError).toBe(true)

    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    await advance(3_000)

    expect(result.current.data).toEqual(SUCCEEDED)
    await advance(60_000)
    expect(paymentRequests()).toHaveLength(5)
  })

  it('탭이 가려진 동안에도 이어 조회하고 실패한 조회도 다시 부른다', async () => {
    focusManager.setFocused(false)
    answerWith(GET_PAYMENT, disconnect)
    answerWith(GET_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderPayment({ pollRound: 1 })

    await advance(27_000)

    expect(paymentRequests()).toHaveLength(10)
  })

  it('탭으로 돌아와 하는 조회는 30초를 늘리지 않는다', async () => {
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderPayment({ pollRound: 1 })
    await advance(10_000)
    const beforeFocus = paymentRequests().length

    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await advance(0)
    expect(paymentRequests().length).toBe(beforeFocus + 1)

    await advance(20_000)
    const atWindowEnd = paymentRequests().length
    await advance(60_000)

    expect(paymentRequests().length).toBe(atWindowEnd)
  })
})

describe('usePayment: 조회 실패', () => {
  it.each([
    ['응답을 못 받음', disconnect],
    ['서버 오류', async () => paymentErrorAnswer('INTERNAL_ERROR')],
  ])('%s이면 3초 간격으로 최대 3번 다시 부르고 그래도 실패하면 실패를 건넨다', async (_, respond) => {
    handleWith(GET_PAYMENT, respond)
    const { result } = renderPayment()

    await advance(0)
    expect(paymentRequests()).toHaveLength(1)
    await advance(6_000)
    expect(paymentRequests()).toHaveLength(3)
    expect(result.current.isFetchedAfterMount).toBe(false)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(4)
    expect(result.current.isError).toBe(true)
    expect(result.current.isFetchedAfterMount).toBe(true)

    await advance(60_000)
    expect(paymentRequests()).toHaveLength(4)
  })

  it('다시 부른 조회가 답을 받으면 멈춘다', async () => {
    answerWith(GET_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderPayment()

    await advance(60_000)

    expect(paymentRequests()).toHaveLength(2)
    expect(result.current.data).toEqual(READY)
    expect(result.current.isError).toBe(false)
  })

  it.each(OUTSIDE_CONTRACT)('%s이면 다시 부르지 않고 실패를 건네며 console에 남긴다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(GET_PAYMENT, respond)
    const { result } = renderPayment()

    await advance(60_000)

    expect(paymentRequests()).toHaveLength(1)
    expect(result.current.isError).toBe(true)
    expect(result.current.isFetchedAfterMount).toBe(true)
    expect(consoleError).toHaveBeenCalledTimes(1)
    consoleError.mockRestore()
  })

  it.each(OUTSIDE_CONTRACT)('확인 중이던 결제의 다음 조회 응답이 %s이어도 확인 중을 두고 이어 조회해 바뀐 상태를 받는다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    answerWith(GET_PAYMENT, paymentAnswer(PENDING))
    answerWith(GET_PAYMENT, respond)
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { result } = renderPayment()
    await advance(0)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(2)
    expect(result.current.isError).toBe(true)
    expect(result.current.data).toEqual(PENDING)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(3)
    expect(result.current.data).toEqual(SUCCEEDED)
    consoleError.mockRestore()
  })

  it.each(OUTSIDE_CONTRACT)('다시 조회할 회차가 있는 결제 대기는 조회 응답이 %s이어도 30초 동안 이어 조회한다', async (_, respond) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    answerWith(GET_PAYMENT, respond)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderPayment({ pollRound: 1 })
    await advance(0)
    expect(result.current.isError).toBe(true)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(2)
    expect(result.current.data).toEqual(READY)
    consoleError.mockRestore()
  })

  it('결제를 찾을 수 없다는 거절은 다시 부르지 않는다', async () => {
    handleWith(GET_PAYMENT, async () => paymentErrorAnswer('PAYMENT_NOT_FOUND'))
    const { result } = renderPayment({ pollRound: 1 })

    await advance(60_000)

    expect(paymentRequests()).toHaveLength(1)
    expect(result.current.isError).toBe(true)
  })
})

describe('usePayment: 로그인이 이어지지 않음', () => {
  it('조회가 로그인을 확인하지 못하면 그 조회 안에서 다시 부르지 않고 실패를 건넨다', async () => {
    handleWith(GET_PAYMENT, async () => paymentErrorAnswer('UNAUTHORIZED'))
    const { result } = renderPayment()

    await advance(60_000)

    // 재발급한 뒤 한 번 다시 보낸 것까지 둘이다.
    expect(paymentRequests()).toHaveLength(2)
    expect(result.current.isError).toBe(true)
  })

  it.each([
    ['확인 중이면', PENDING, null],
    ['다시 조회할 회차가 있는 결제 대기면', READY, 1],
  ])('%s 조회 하나가 로그인을 확인하지 못해 실패해도 3초 뒤 이어 조회한다', async (_, before, pollRound) => {
    answerWith(GET_PAYMENT, paymentAnswer(before), paymentErrorAnswer('UNAUTHORIZED'), paymentErrorAnswer('UNAUTHORIZED'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { result } = renderPayment({ pollRound })
    await advance(3_000)
    expect(result.current.isError).toBe(true)
    expect(result.current.data).toEqual(before)

    await advance(3_000)

    expect(paymentRequests()).toHaveLength(4)
    expect(result.current.data).toEqual(SUCCEEDED)
  })
})

describe('usePayment: 오프라인', () => {
  it('미루지 않고 조회해 답을 받지 못하면 실패를 건넨다', async () => {
    onlineManager.setOnline(false)
    handleWith(GET_PAYMENT, disconnect)
    const { result } = renderPayment()

    await advance(9_000)

    expect(paymentRequests()).toHaveLength(4)
    expect(result.current.isError).toBe(true)
  })
})

describe('usePayment: 회원', () => {
  it('회원이 바뀌면 앞 회원 key의 cache를 읽지 않고 새 회원 key로 다시 조회한다', async () => {
    answerWith(GET_PAYMENT, paymentAnswer(READY))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { result, queryClient } = renderPayment()
    await advance(0)
    expect(result.current.data).toEqual(READY)

    act(() => signIn(OTHER_BUYER))
    expect(result.current.data).toBeUndefined()

    await advance(0)
    expect(paymentRequests()).toHaveLength(2)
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
    ['응답을 못 받으면', disconnect],
    ['INTERNAL_ERROR면', async () => paymentErrorAnswer('INTERNAL_ERROR')],
    ['다른 요청에만 있는 code면', async () => paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE')],
    ['계약에 없는 code면', async () => paymentErrorAnswer('SOMETHING_NEW')],
    ['결제 번호가 없는 응답이면', async () => paymentAnswer({ ...START, paymentNumber: '' })],
    ['결제 금액이 양수가 아닌 응답이면', async () => paymentAnswer({ ...START, amount: 0 })],
    ['계약에 없는 상태면', async () => paymentAnswer({ ...START, status: 'DONE' })],
  ])('%s 같은 결제 멱등 키로 3초 간격으로 최대 3번 다시 보내고 키를 유지하게 한다', async (_, respond) => {
    handleWith(START_PAYMENT, respond)
    const { result } = renderHookWithProviders(() => useStartPayment())

    start(result)
    await advance(0)
    expect(startRequests()).toHaveLength(1)
    await advance(2_999)
    expect(startRequests()).toHaveLength(1)
    await advance(1)
    expect(startRequests()).toHaveLength(2)
    await advance(6_000)
    expect(startRequests()).toHaveLength(4)
    await advance(60_000)
    expect(startRequests()).toHaveLength(4)

    for (const { body, headers } of startRequests()) {
      expect(body).toEqual({ orderId: 7, provider: 'TOSSPAYMENTS' })
      expect(headers['idempotency-key']).toBe('idem-1')
    }
    expect(result.current.data).toBeUndefined()
    expect(result.current.isResultUnknown).toBe(true)
    expect(result.current.keepIdempotencyKey).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
  })

  it('다시 보낸 결제 시작이 응답을 받으면 그 자리에서 멈추고 키를 버리게 한다', async () => {
    answerWith(START_PAYMENT, disconnect)
    handleWith(START_PAYMENT, async () => paymentAnswer(START))
    const { result } = renderHookWithProviders(() => useStartPayment())

    start(result)
    await advance(60_000)

    expect(startRequests()).toHaveLength(2)
    expect(result.current.data).toEqual(START)
    expect(result.current.isResultUnknown).toBe(false)
    expect(result.current.keepIdempotencyKey).toBe(false)
  })

  it('거절 code는 다시 보내지 않고 건넨다', async () => {
    handleWith(START_PAYMENT, async () => paymentErrorAnswer('ORDER_ALREADY_PAID'))
    const { result } = renderHookWithProviders(() => useStartPayment())

    start(result)
    await advance(60_000)

    expect(startRequests()).toHaveLength(1)
    expect(result.current.rejectedCode).toBe('ORDER_ALREADY_PAID')
    expect(result.current.isResultUnknown).toBe(false)
    expect(result.current.keepIdempotencyKey).toBe(false)
  })

  it('로그인이 이어지지 않으면 저절로 다시 보내지 않고 결과를 모름으로 건네며 키를 유지하게 한다', async () => {
    handleWith(START_PAYMENT, async () => paymentErrorAnswer('UNAUTHORIZED'))
    const { result } = renderHookWithProviders(() => useStartPayment())

    start(result)
    await advance(60_000)

    // 재발급한 뒤 한 번 다시 보낸 것까지 둘이다.
    expect(paymentKeys()).toEqual(['idem-1', 'idem-1'])
    expect(result.current.isResultUnknown).toBe(true)
    expect(result.current.keepIdempotencyKey).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
  })

  it('재발급을 기다리는 동안 화면이 사라지면 결제 시작이 나가지 않는다', async () => {
    useAuthStore.setState({ accessTokenExpiresAt: 0 })
    const reissued = deferred<Answer>()
    handleWith('/auth/reissue', () => reissued.promise)
    const { result, unmount } = renderHookWithProviders(() => useStartPayment())
    start(result)
    await advance(0)

    unmount()
    reissued.resolve(loginAnswer(BUYER))
    await advance(60_000)

    expect(startRequests()).toHaveLength(0)
  })

  it('오프라인이어도 미루지 않고 보낸다', async () => {
    onlineManager.setOnline(false)
    handleWith(START_PAYMENT, async () => paymentAnswer(START))
    const { result } = renderHookWithProviders(() => useStartPayment())

    start(result)
    await advance(0)

    expect(startRequests()).toHaveLength(1)
    expect(result.current.data).toEqual(START)
  })

  it('응답을 기다리는 동안 화면이 사라지면 남은 재시도가 나가지 않는다', async () => {
    const first = deferred<Answer>()
    answerWith(START_PAYMENT, () => first.promise)
    handleWith(START_PAYMENT, disconnect)
    const { result, unmount } = renderHookWithProviders(() => useStartPayment())
    start(result)
    await advance(0)

    unmount()
    first.resolve(paymentErrorAnswer('INTERNAL_ERROR'))
    await advance(60_000)

    expect(startRequests()).toHaveLength(1)
  })

  it('다시 보내기를 기다리는 동안 화면이 사라지면 남은 재시도가 나가지 않는다', async () => {
    handleWith(START_PAYMENT, disconnect)
    const { result, unmount } = renderHookWithProviders(() => useStartPayment())
    start(result)
    await advance(4_500)
    expect(startRequests()).toHaveLength(2)

    unmount()
    await advance(60_000)

    expect(startRequests()).toHaveLength(2)
  })
})

describe('useMockCheckout', () => {
  it('mock 결제창의 경우 목록과 고른 경우를 담은 결제 키 만들기를 건넨다', () => {
    const { result } = renderHookWithProviders(() => useMockCheckout())

    expect(result.current.cases).toBe(MOCK_CHECKOUT_CASES)
    expect(result.current.createPaymentKey('PENDING', 'FAILED')).toMatch(/^mock\.PENDING\.FAILED\./)
  })
})
