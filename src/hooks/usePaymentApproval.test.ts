import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager, type QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { type Payment, type PaymentApproveRequest } from '../api/payments'
import { createQueryClient } from '../queryClient'
import { useAuthStore } from '../store/authStore'
import { usePaymentApprovalStore, type ApprovalRecord } from '../store/paymentApprovalStore'
import { answerWith, disconnect, handleWith, type Answer, type Handler } from '../test/authServer'
import { answerAsMember, loginAnswer, signIn } from '../test/member'
import {
  APPROVE_PAYMENT,
  GET_PAYMENT,
  approvals,
  approveRequests,
  paymentAnswer,
  paymentErrorAnswer,
  paymentNumberOf,
  paymentRequests,
  queriedNumbers,
} from '../test/orders'
import { renderHookWithProviders } from '../test/render'
import { paymentQueryKey, usePaymentApproval } from './usePayments'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const STORAGE_KEY = 'paymentApprovalRecords'
const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const ORDER = 1
const PAYMENT = 'pay_1'
const OTHER_PAYMENT = 'pay_2'
const REQUEST: PaymentApproveRequest = { paymentKey: 'mock.SUCCEEDED.SUCCEEDED.key-1', amount: 15000 }
const OTHER_REQUEST: PaymentApproveRequest = { paymentKey: 'mock.SUCCEEDED.SUCCEEDED.key-2', amount: 9000 }
const READY: Payment = { paymentNumber: PAYMENT, status: 'READY' }
const SUCCEEDED: Payment = { paymentNumber: PAYMENT, status: 'SUCCEEDED' }
const FAILED: Payment = { paymentNumber: PAYMENT, status: 'FAILED' }

/** 요청한 결제 번호의 결제가 `status`라고 답한다. */
const answerStatus =
  (status: Payment['status']): Handler =>
  async ({ url }) =>
    paymentAnswer({ paymentNumber: paymentNumberOf(url), status })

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

const recordOf = (paymentNumber = PAYMENT) => usePaymentApprovalStore.getState().getRecord(paymentNumber)
const markToSend = (paymentNumber = PAYMENT) => usePaymentApprovalStore.getState().markToSend(paymentNumber, ORDER)

/** 다른 탭이 바꾼 것처럼 store를 거치지 않고 저장소를 바꾼다. */
function writeRecord(paymentNumber: string, record: ApprovalRecord | null) {
  const map = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, ApprovalRecord>
  if (record) map[paymentNumber] = record
  else delete map[paymentNumber]
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
}

const unknownRecord = (requestId = 'earlier-request'): Extract<ApprovalRecord, { requestId: string }> => ({
  state: 'UNKNOWN',
  requestId,
  writtenAt: Date.now(),
  ...REQUEST,
})

let setItemSpy: MockInstance<Storage['setItem']> | undefined

/** 조건에 맞는 값을 쓸 때 저장소 쓰기가 실패한다. */
function failWrites(when: (value: string) => boolean = () => true) {
  const setItem = Storage.prototype.setItem
  setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (when(value)) throw new DOMException('저장 공간이 부족합니다', 'QuotaExceededError')
    setItem.call(this, key, value)
  })
}

const restoreWrites = () => {
  setItemSpy?.mockRestore()
  setItemSpy = undefined
}

/** 인자를 바꿔 다시 그릴 수 있게 그린다. 새로고침과 다른 탭은 `queryClient`를 생략해 새로 만든다. */
function renderApproval(
  initial: { paymentNumber?: string; request?: PaymentApproveRequest | null; queryClient?: QueryClient } = {},
) {
  const { queryClient, ...rest } = initial
  let props = { paymentNumber: PAYMENT, request: null as PaymentApproveRequest | null, ...rest }
  const rendered = renderHookWithProviders(() => usePaymentApproval(props.paymentNumber, props.request), {
    queryClient: queryClient ?? createQueryClient(),
  })
  const update = (next: Partial<typeof props>) => {
    props = { ...props, ...next }
    rendered.rerender()
  }
  const resend = () =>
    act(() => {
      rendered.result.current.resend()
    })
  return { ...rendered, update, resend }
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  signIn(BUYER)
  answerAsMember()
})

afterEach(() => {
  restoreWrites()
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

describe('usePaymentApproval: 저절로 한 번 보내기', () => {
  it('개발 모드에서 두 번 그려져도 승인 요청은 한 번만 나가고 그 답으로 결과를 건넨다', async () => {
    markToSend()
    const answer = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => answer.promise)
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { result } = renderApproval({ request: REQUEST })

    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(approvals()).toContainEqual([PAYMENT, REQUEST])
    expect(paymentRequests()).toHaveLength(0)
    expect(result.current.isSending).toBe(true)
    expect(recordOf()?.state).toBe('UNKNOWN')

    answer.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)

    expect(result.current.isSending).toBe(false)
    expect(result.current.payment.data).toEqual(SUCCEEDED)
    expect(result.current.shouldRemoveRequestFromUrl).toBe(true)
    expect(recordOf()).toBeNull()
    await advance(60_000)
    expect(approveRequests()).toHaveLength(1)
  })

  it('승인 요청 중에 떠났다 돌아온 화면은 보내는 중을 이어 받고 다시 보내기와 조회를 막으며 그 답으로 결과를 건넨다', async () => {
    markToSend()
    const answer = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => answer.promise)
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const first = renderApproval({ request: REQUEST })
    await advance(0)
    first.unmount()

    const second = renderApproval({ request: REQUEST, queryClient: first.queryClient })
    await advance(10_000)
    expect(second.result.current.isSending).toBe(true)
    await second.resend()
    await advance(10_000)
    expect(approveRequests()).toHaveLength(1)
    expect(paymentRequests()).toHaveLength(0)

    answer.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)

    expect(second.result.current.payment.data).toEqual(SUCCEEDED)
    expect(approveRequests()).toHaveLength(1)
  })

  it('결제 번호가 바뀌면 바뀐 결제의 기록대로 다시 판단한다', async () => {
    markToSend(PAYMENT)
    markToSend(OTHER_PAYMENT)
    handleWith(APPROVE_PAYMENT, answerStatus('SUCCEEDED'))
    handleWith(GET_PAYMENT, answerStatus('SUCCEEDED'))
    const { result, update } = renderApproval({ request: REQUEST })
    await advance(0)

    update({ paymentNumber: OTHER_PAYMENT, request: OTHER_REQUEST })
    await advance(0)

    expect(approvals()).toEqual([
      [PAYMENT, REQUEST],
      [OTHER_PAYMENT, OTHER_REQUEST],
    ])
    expect(result.current.payment.data).toEqual({ paymentNumber: OTHER_PAYMENT, status: 'SUCCEEDED' })
  })

  it('바뀐 결제 번호에 보낼 차례 기록이 없으면 보내지 않고 그 결제를 조회한다', async () => {
    markToSend(PAYMENT)
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    handleWith(GET_PAYMENT, answerStatus('READY'))
    const { update } = renderApproval({ request: REQUEST })
    await advance(0)

    update({ paymentNumber: OTHER_PAYMENT, request: OTHER_REQUEST })
    await advance(0)

    expect(approveRequests()).toHaveLength(1)
    expect(queriedNumbers().at(-1)).toBe(OTHER_PAYMENT)
  })

  it.each<[string, ApprovalRecord | null]>([
    ['기록이 없으면', null],
    ['기록이 결과를 모름이면', unknownRecord()],
    ['기록이 결제사 장애면', { ...unknownRecord(), state: 'PG_UNAVAILABLE' }],
    ['기록이 처리되지 않음이면', { ...unknownRecord(), state: 'NOT_PROCESSED' }],
    [
      '쓴 지 24시간이 지난 보낼 차례면',
      { state: 'TO_SEND', requestId: null, writtenAt: Date.now() - 24 * 60 * 60 * 1000 - 1, orderId: ORDER },
    ],
  ])('%s 결제 키가 있는 주소를 열어도 보내지 않고 결제 상태를 조회한다', async (_, record) => {
    writeRecord(PAYMENT, record)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderApproval({ request: REQUEST })

    await advance(0)

    expect(approveRequests()).toHaveLength(0)
    expect(paymentRequests()).toHaveLength(1)
    expect(result.current.canResend).toBe(true)
    expect(result.current.isResultUnknown).toBe(record?.state !== 'PG_UNAVAILABLE' && record?.state !== 'NOT_PROCESSED')
  })

  it('새로고침하거나 다른 탭에서 같은 주소를 다시 열면 보내지 않는다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    renderApproval({ request: REQUEST })
    await advance(0)
    expect(approveRequests()).toHaveLength(1)

    const reopened = renderApproval({ request: REQUEST })
    await advance(0)

    expect(approveRequests()).toHaveLength(1)
    expect(reopened.result.current.isResultUnknown).toBe(true)
    expect(reopened.result.current.canResend).toBe(true)
  })

  it('보낸 뒤 화면을 떠나도 늦게 온 답을 기록에 반영한다', async () => {
    markToSend()
    const answer = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => answer.promise)
    const { unmount } = renderApproval({ request: REQUEST })
    await advance(0)
    unmount()

    answer.resolve(paymentAnswer(FAILED))
    await advance(0)

    expect(recordOf()).toBeNull()
  })
})

describe('usePaymentApproval: 상태를 받음', () => {
  it('승인 요청으로 결제 대기가 아닌 상태를 받으면 기록을 지우고 다시 열어도 보내지 않는다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(FAILED))
    handleWith(GET_PAYMENT, async () => paymentAnswer(FAILED))
    const { result } = renderApproval({ request: REQUEST })
    await advance(0)

    expect(recordOf()).toBeNull()
    expect(result.current.payment.data).toEqual(FAILED)
    expect(result.current.shouldRemoveRequestFromUrl).toBe(true)

    renderApproval({ request: REQUEST })
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
  })

  it('결제 상태 조회로 결제 대기가 아닌 상태를 받아도 기록을 지운다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { result } = renderApproval()

    await advance(0)

    expect(recordOf()).toBeNull()
    expect(result.current.record).toBeNull()
    expect(result.current.shouldRemoveRequestFromUrl).toBe(true)
  })
})

describe('usePaymentApproval: 기록을 쓰지 못함', () => {
  it('결과를 모름 쓰기에 실패하면 저절로 보내지 않고, 다시 보내기는 기록을 지운 채 한 번 보낸다', async () => {
    markToSend()
    failWrites((value) => value.includes('"UNKNOWN"'))
    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result, resend } = renderApproval({ request: REQUEST })
    await advance(0)

    expect(approveRequests()).toHaveLength(0)
    expect(paymentRequests()).toHaveLength(1)
    expect(result.current.isResultUnknown).toBe(true)
    expect(result.current.canResend).toBe(true)

    await resend()
    await advance(0)

    expect(approveRequests()).toHaveLength(1)
    expect(approvals()).toContainEqual([PAYMENT, REQUEST])
    expect(recordOf()).toBeNull()
    expect(result.current.isResultUnknown).toBe(true)
    expect(result.current.resendFailed).toBe(false)

    restoreWrites()
    const reopened = renderApproval({ request: REQUEST })
    await advance(0)

    expect(approveRequests()).toHaveLength(1)
    expect(reopened.result.current.record).toBeNull()
  })

  it('기록을 지우지도 못하면 다시 보내기를 보내지 못했다고 건넨다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    failWrites()
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result, resend } = renderApproval()
    await advance(0)

    await resend()
    await advance(0)

    expect(approveRequests()).toHaveLength(0)
    expect(result.current.resendFailed).toBe(true)
  })

  it('결제 키 없는 주소에서 기록을 지운 채 보낸 다시 보내기의 응답을 잃으면 다른 화면에 갔다 와도 같은 결제 키로 다시 보낸다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    failWrites((value) => value.includes('"UNKNOWN"'))
    handleWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const first = renderApproval()
    await advance(0)

    await first.resend()
    await advance(0)

    expect(approvals().at(-1)).toEqual([PAYMENT, REQUEST])
    expect(recordOf()).toBeNull()
    expect(first.result.current.payment.data).toEqual(READY)
    expect(first.result.current.isResultUnknown).toBe(true)
    expect(first.result.current.canResend).toBe(true)

    first.unmount()
    await advance(5 * 60_000)
    const second = renderApproval({ queryClient: first.queryClient })
    await advance(0)

    expect(second.result.current.isResultUnknown).toBe(true)
    expect(second.result.current.canResend).toBe(true)
    await second.resend()
    await advance(0)
    expect(approveRequests()).toHaveLength(2)
    expect(approvals().at(-1)).toEqual([PAYMENT, REQUEST])
  })

  it('결제 키를 주소, 기록, 이 탭의 승인 요청 어디서도 찾지 못하면 보내지 않고 다시 보내기를 건네지 않는다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result, resend } = renderApproval()
    await advance(0)
    expect(result.current.canResend).toBe(true)

    writeRecord(PAYMENT, null)
    await resend()
    await advance(0)

    expect(approveRequests()).toHaveLength(0)
    expect(result.current.canResend).toBe(false)
  })
})

describe('usePaymentApproval: 결과를 모름', () => {
  it.each([
    ['응답을 못 받으면', disconnect],
    ['INTERNAL_ERROR면', async () => paymentErrorAnswer('INTERNAL_ERROR')],
    ['계약에 없는 code면', async () => paymentErrorAnswer('SOMETHING_NEW')],
    ['다른 요청에만 있는 code면', async () => paymentErrorAnswer('ORDER_ALREADY_PAID')],
    ['계약에 없는 상태면', async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'DONE' })],
    ['돌려줄 금액이 없는 받아들이지 않음이면', async () => paymentAnswer({ paymentNumber: PAYMENT, status: 'REJECTED' })],
    ['결제 번호가 다른 응답이면', async () => paymentAnswer({ ...SUCCEEDED, paymentNumber: 'pay_other' })],
    ['결제 대기면', async () => paymentAnswer(READY)],
  ])('%s 다시 보내지 않고 기록과 결제 키를 둔 채 결제 상태를 조회한다', async (_, respond) => {
    markToSend()
    handleWith(APPROVE_PAYMENT, respond)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderApproval({ request: REQUEST })

    await advance(60_000)

    expect(approveRequests()).toHaveLength(1)
    expect(paymentRequests().length).toBeGreaterThan(0)
    expect(recordOf()).toMatchObject({ state: 'UNKNOWN', ...REQUEST })
    expect(result.current.isResultUnknown).toBe(true)
    expect(result.current.canResend).toBe(true)
    expect(result.current.rejectedCode).toBeNull()
    expect(result.current.shouldRemoveRequestFromUrl).toBe(false)
  })

  it('결과를 모르게 된 승인 요청마다 첫 조회부터 30초 동안 앞 조회가 끝나고 3초 뒤에 조회한다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { resend } = renderApproval({ request: REQUEST })

    await advance(0)
    expect(paymentRequests()).toHaveLength(1)
    await advance(27_000)
    expect(paymentRequests()).toHaveLength(10)
    await advance(60_000)
    expect(paymentRequests()).toHaveLength(10)

    await resend()
    await advance(0)
    expect(approveRequests()).toHaveLength(2)
    expect(approvals().at(-1)).toEqual([PAYMENT, REQUEST])
    expect(paymentRequests()).toHaveLength(11)
    await advance(27_000)
    expect(paymentRequests()).toHaveLength(20)
    await advance(60_000)
    expect(paymentRequests()).toHaveLength(20)
  })

  it('결제사 장애를 받았지만 직전 기록이 결과를 모름이었으면 기록을 결과를 모름으로 두고 30초를 새로 센다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result, resend } = renderApproval()
    await advance(60_000)
    expect(paymentRequests()).toHaveLength(10)

    await resend()
    await advance(0)
    expect(paymentRequests()).toHaveLength(11)
    await advance(60_000)

    expect(paymentRequests()).toHaveLength(20)
    expect(recordOf()?.state).toBe('UNKNOWN')
    expect(result.current.isResultUnknown).toBe(true)
  })

  it('오프라인이면 곧바로 결과를 모름으로 끝나고 연결이 돌아와도 보내지 않는다', async () => {
    onlineManager.setOnline(false)
    markToSend()
    handleWith(APPROVE_PAYMENT, disconnect)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result, resend, unmount } = renderApproval({ request: REQUEST })

    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(result.current.isSending).toBe(false)
    expect(result.current.isResultUnknown).toBe(true)

    await resend()
    await advance(0)
    expect(approveRequests()).toHaveLength(2)
    expect(result.current.isSending).toBe(false)

    unmount()
    act(() => onlineManager.setOnline(true))
    await advance(60_000)

    expect(approveRequests()).toHaveLength(2)
  })
})

describe('usePaymentApproval: 결제사 장애', () => {
  it('보낼 차례였던 결제가 결제사 장애를 받으면 기록을 결제사 장애로 바꾸고 다시 보내지도 30초 조회도 하지 않는다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderApproval({ request: REQUEST })

    await advance(60_000)

    expect(approveRequests()).toHaveLength(1)
    expect(paymentRequests()).toHaveLength(1)
    expect(recordOf()).toMatchObject({ state: 'PG_UNAVAILABLE', ...REQUEST })
    expect(result.current.isResultUnknown).toBe(false)
    expect(result.current.canResend).toBe(true)
    expect(result.current.shouldRemoveRequestFromUrl).toBe(false)

    const reopened = renderApproval({ request: REQUEST })
    await advance(0)
    expect(approveRequests()).toHaveLength(1)
    expect(reopened.result.current.record?.state).toBe('PG_UNAVAILABLE')
  })

  it('직전 기록이 없었으면 결제사 장애를 받아도 결과를 모름으로 둔다', async () => {
    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result, resend } = renderApproval({ request: REQUEST })
    await advance(0)

    await resend()
    await advance(0)

    expect(approveRequests()).toHaveLength(1)
    expect(recordOf()?.state).toBe('UNKNOWN')
    expect(result.current.isResultUnknown).toBe(true)
  })
})

describe('usePaymentApproval: 처리되지 않음', () => {
  it('보낼 차례였던 결제의 승인 요청이 처리되지 않았으면 다시 보내지 않고 기록을 처리되지 않음으로 바꾼다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer('UNAUTHORIZED'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderApproval({ request: REQUEST })

    await advance(60_000)

    expect(approveRequests()).toHaveLength(1)
    expect(recordOf()).toMatchObject({ state: 'NOT_PROCESSED', ...REQUEST })
    expect(result.current.isResultUnknown).toBe(false)
    expect(result.current.canResend).toBe(true)
    expect(result.current.shouldRemoveRequestFromUrl).toBe(false)
  })

  it('처리되지 않음으로 끝난 승인 요청마다 30초 동안 조회하고, 30초가 지난 뒤 다시 보내 또 처리되지 않아도 새로 센다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer('UNAUTHORIZED'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result, resend } = renderApproval({ request: REQUEST })

    await advance(0)
    expect(paymentRequests()).toHaveLength(1)
    await advance(27_000)
    expect(paymentRequests()).toHaveLength(10)
    await advance(60_000)
    expect(paymentRequests()).toHaveLength(10)

    for (const [sent, queried] of [
      [2, 10],
      [3, 20],
    ]) {
      await resend()
      await advance(0)
      expect(approveRequests()).toHaveLength(sent)
      expect(recordOf()?.state).toBe('NOT_PROCESSED')
      expect(result.current.isResultUnknown).toBe(false)
      expect(paymentRequests()).toHaveLength(queried + 1)
      await advance(27_000)
      expect(paymentRequests()).toHaveLength(queried + 10)
      await advance(60_000)
      expect(paymentRequests()).toHaveLength(queried + 10)
    }
  })

  it('기록이 처리되지 않음인 결제를 다시 열면 30초 동안 조회해 바뀐 상태를 받는다', async () => {
    writeRecord(PAYMENT, { ...unknownRecord(), state: 'NOT_PROCESSED' })
    answerWith(GET_PAYMENT, paymentAnswer(READY))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { result } = renderApproval()
    await advance(0)
    expect(result.current.payment.data).toEqual(READY)

    await advance(3_000)

    expect(result.current.payment.data).toEqual(SUCCEEDED)
    expect(recordOf()).toBeNull()
    expect(approveRequests()).toHaveLength(0)
  })

  it('재발급을 기다리는 동안 보내는 중이고, 끝내 답을 받지 못하면 승인 요청을 보내지 않은 채 처리되지 않음으로 바꾼다', async () => {
    markToSend()
    useAuthStore.setState({ accessTokenExpiresAt: 0 })
    handleWith('/auth/reissue', disconnect)
    const { result } = renderApproval({ request: REQUEST })

    await advance(8_999)
    expect(result.current.isSending).toBe(true)
    await advance(1)

    expect(result.current.isSending).toBe(false)
    expect(recordOf()?.state).toBe('NOT_PROCESSED')
    expect(approveRequests()).toHaveLength(0)
  })

  it('재발급을 기다리는 동안 다른 회원으로 바뀌면 승인 요청이 나가지 않는다', async () => {
    markToSend()
    useAuthStore.setState({ accessTokenExpiresAt: 0 })
    handleWith('/auth/reissue', async () => {
      signIn(OTHER_BUYER)
      return loginAnswer(BUYER)
    })
    handleWith(GET_PAYMENT, async () => paymentErrorAnswer('PAYMENT_NOT_FOUND'))
    renderApproval({ request: REQUEST })

    await advance(60_000)

    expect(approveRequests()).toHaveLength(0)
    expect(recordOf()?.state).toBe('NOT_PROCESSED')
  })

  it.each([
    ['PG_UNAVAILABLE', 'UNAUTHORIZED', 'NOT_PROCESSED'],
    ['NOT_PROCESSED', 'UNAUTHORIZED', 'NOT_PROCESSED'],
    ['NOT_PROCESSED', 'PAYMENT_PG_UNAVAILABLE', 'PG_UNAVAILABLE'],
    ['UNKNOWN', 'UNAUTHORIZED', 'UNKNOWN'],
    [null, 'UNAUTHORIZED', 'UNKNOWN'],
  ] as const)('직전 기록이 %s일 때 다시 보내 %s을 받으면 기록은 %s이다', async (previous, code, next) => {
    writeRecord(PAYMENT, previous && { ...unknownRecord(), state: previous })
    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer(code))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { resend } = renderApproval({ request: REQUEST })
    await advance(0)

    await resend()
    await advance(0)

    expect(approveRequests()).toHaveLength(1)
    expect(recordOf()?.state).toBe(next)
  })
})

describe('usePaymentApproval: 그 밖의 거절', () => {
  it('결제를 찾을 수 없다는 거절은 건네되 기록을 그대로 둔다', async () => {
    markToSend()
    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer('PAYMENT_NOT_FOUND'))
    handleWith(GET_PAYMENT, async () => paymentErrorAnswer('PAYMENT_NOT_FOUND'))
    const { result } = renderApproval({ request: REQUEST })

    await advance(0)

    expect(result.current.rejectedCode).toBe('PAYMENT_NOT_FOUND')
    expect(recordOf()).toMatchObject({ state: 'UNKNOWN', ...REQUEST })
    expect(result.current.shouldRemoveRequestFromUrl).toBe(true)
  })

  it.each(['INVALID_REQUEST', 'ORDER_NOT_PAYABLE', 'PAYMENT_ATTEMPT_CLOSED'])(
    '%s는 건네고 기록을 지운다',
    async (code) => {
      markToSend()
      handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer(code))
      handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
      const { result } = renderApproval({ request: REQUEST })

      await advance(60_000)

      expect(approveRequests()).toHaveLength(1)
      expect(result.current.rejectedCode).toBe(code)
      expect(recordOf()).toBeNull()
      expect(result.current.shouldRemoveRequestFromUrl).toBe(true)
    },
  )

  it('거절을 받고 기록을 지우지 못해도 거절을 건네고 결제 상태를 다시 조회하지 않는다', async () => {
    markToSend()
    failWrites((value) => !value.includes('"UNKNOWN"'))
    handleWith(APPROVE_PAYMENT, async () => paymentErrorAnswer('ORDER_NOT_PAYABLE'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderApproval({ request: REQUEST })
    await advance(0)
    expect(result.current.rejectedCode).toBe('ORDER_NOT_PAYABLE')
    expect(recordOf()).toMatchObject({ state: 'UNKNOWN' })
    const calls = paymentRequests().length

    await advance(60_000)

    expect(paymentRequests()).toHaveLength(calls)
    expect(result.current.isResultUnknown).toBe(false)
  })
})

describe('usePaymentApproval: 조회와 승인 요청이 겹칠 때', () => {
  it('승인 요청을 보내면 진행 중인 조회의 응답을 쓰지 않는다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    const inFlight = deferred<Answer>()
    answerWith(GET_PAYMENT, () => inFlight.promise)
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    handleWith(APPROVE_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { result, resend } = renderApproval()
    await advance(0)
    expect(paymentRequests()).toHaveLength(1)

    await resend()
    await advance(0)
    expect(result.current.payment.data).toEqual(SUCCEEDED)

    inFlight.resolve(paymentAnswer(READY))
    await advance(0)

    expect(result.current.payment.data).toEqual(SUCCEEDED)
  })

  it('조회가 결제 대기를 받은 뒤 보낸 다시 보내기는 응답 전에 3초가 넘게 지나도 조회를 부르지 않고 그 답으로 결과를 건넨다', async () => {
    writeRecord(PAYMENT, unknownRecord())
    const answer = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => answer.promise)
    answerWith(GET_PAYMENT, paymentAnswer(READY))
    handleWith(GET_PAYMENT, async () => paymentAnswer(SUCCEEDED))
    const { result, resend } = renderApproval()
    await advance(0)
    expect(result.current.payment.data).toEqual(READY)
    expect(result.current.isResultUnknown).toBe(true)

    await resend()
    await advance(10_000)
    expect(paymentRequests()).toHaveLength(1)
    expect(result.current.isSending).toBe(true)

    answer.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)

    expect(result.current.payment.data).toEqual(SUCCEEDED)
  })

  it.each([
    ['결제사 장애', 'PAYMENT_PG_UNAVAILABLE'],
    ['처리되지 않음', 'UNAUTHORIZED'],
    ['그 밖의 거절', 'ORDER_NOT_PAYABLE'],
  ])('다른 탭이 앞서 보낸 요청의 %s 응답이 늦게 오면 이 탭이 쓴 기록과 화면을 바꾸지 않는다', async (_, code) => {
    markToSend()
    const earlier = deferred<Answer>()
    const later = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => earlier.promise)
    answerWith(APPROVE_PAYMENT, () => later.promise)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const otherTab = renderApproval({ request: REQUEST })
    await advance(0)

    const thisTab = renderApproval()
    await advance(0)
    await thisTab.resend()
    await advance(0)
    const written = recordOf()
    expect(written?.state).toBe('UNKNOWN')

    earlier.resolve(paymentErrorAnswer(code))
    await advance(0)

    expect(recordOf()).toEqual(written)
    expect(thisTab.result.current.isSending).toBe(true)
    expect(otherTab.result.current.rejectedCode).toBeNull()
    expect(otherTab.result.current.isResultUnknown).toBe(true)
  })

  it('기록이 지워졌다 다시 쓰인 뒤 늦게 온 앞 요청의 결제사 장애는 기록을 바꾸지 않는다', async () => {
    markToSend()
    const earlier = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => earlier.promise)
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const { result } = renderApproval({ request: REQUEST })
    await advance(0)

    writeRecord(PAYMENT, null)
    writeRecord(PAYMENT, unknownRecord('rewritten-request'))
    earlier.resolve(paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    await advance(0)

    expect(recordOf()).toMatchObject({ state: 'UNKNOWN', requestId: 'rewritten-request' })
    expect(result.current.isResultUnknown).toBe(true)
  })
})

describe('usePaymentApproval: 다른 탭이 바꾼 기록', () => {
  const showPgUnavailable = async () => {
    markToSend()
    answerWith(APPROVE_PAYMENT, paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))
    handleWith(GET_PAYMENT, async () => paymentAnswer(READY))
    const thisTab = renderApproval({ request: REQUEST })
    await advance(0)
    expect(thisTab.result.current.record?.state).toBe('PG_UNAVAILABLE')
    expect(thisTab.result.current.isResultUnknown).toBe(false)

    answerWith(APPROVE_PAYMENT, () => new Promise(() => {}))
    const otherTab = renderApproval({ request: REQUEST })
    await advance(0)
    await otherTab.resend()
    await advance(0)
    expect(recordOf()?.state).toBe('UNKNOWN')
    return thisTab
  }

  it('다른 탭에서 다시 보내 결과를 모르게 되면 탭으로 돌아올 때 기록을 다시 읽어 결과를 모름으로 건넨다', async () => {
    const thisTab = await showPgUnavailable()

    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await advance(0)

    expect(thisTab.result.current.record?.state).toBe('UNKNOWN')
    expect(thisTab.result.current.isResultUnknown).toBe(true)
  })

  it('탭을 가리지 않은 채 다시 보내기를 눌러도 기록을 다시 읽어 결제사 장애로 바꾸지 않는다', async () => {
    const thisTab = await showPgUnavailable()
    answerWith(APPROVE_PAYMENT, paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE'))

    await thisTab.resend()
    await advance(0)

    expect(approveRequests()).toHaveLength(3)
    expect(recordOf()?.state).toBe('UNKNOWN')
    expect(thisTab.result.current.isResultUnknown).toBe(true)
  })
})

describe('usePaymentApproval: 회원', () => {
  it('응답 전에 회원이 바뀌면 답은 보낸 때의 회원 key에만 들어가고 다시 그린 화면은 새 회원 key로 조회한다', async () => {
    markToSend()
    const answer = deferred<Answer>()
    answerWith(APPROVE_PAYMENT, () => answer.promise)
    handleWith(GET_PAYMENT, async () => paymentErrorAnswer('PAYMENT_NOT_FOUND'))
    const first = renderApproval({ request: REQUEST })
    await advance(0)

    const { queryClient } = first
    const setQueryData = vi.spyOn(queryClient, 'setQueryData')
    act(() => signIn(OTHER_BUYER))
    answer.resolve(paymentAnswer(SUCCEEDED))
    await advance(0)

    expect(setQueryData.mock.calls.map(([key, data]) => [key, data])).toEqual([
      [paymentQueryKey(BUYER, PAYMENT), SUCCEEDED],
    ])
    expect(queryClient.getQueryData(paymentQueryKey(OTHER_BUYER, PAYMENT))).toBeUndefined()

    first.unmount()
    const queried = paymentRequests().length
    const second = renderApproval({ queryClient })
    await advance(0)

    expect(paymentRequests()).toHaveLength(queried + 1)
    expect(second.result.current.payment.data).toBeUndefined()
    expect(second.result.current.payment.isError).toBe(true)
    expect(second.result.current.isSending).toBe(false)
    expect(queryClient.getQueryData(paymentQueryKey(OTHER_BUYER, PAYMENT))).toBeUndefined()
  })
})
