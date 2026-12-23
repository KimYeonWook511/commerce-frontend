import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePaymentApprovalStore } from './paymentApprovalStore'

const STORAGE_KEY = 'paymentApprovalRecords'
const DAY_MS = 24 * 60 * 60 * 1000
const PAYMENT = 'pay_1'
const ORDER = 7
const OTHER_ORDER = 8
const REQUEST = { paymentKey: 'key_1', amount: 15000 }

const store = () => usePaymentApprovalStore.getState()
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, Record<string, unknown>>

const failWrites = () =>
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('quota exceeded', 'QuotaExceededError')
  })

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-04T09:00:00Z'))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('기록 값', () => {
  it('보낼 차례는 요청 id 없이 쓴 때, 주문 번호와 함께 쓴다', () => {
    expect(store().markToSend(PAYMENT, ORDER)).toBe(true)

    expect(store().getRecord(PAYMENT)).toEqual({
      state: 'TO_SEND',
      requestId: null,
      writtenAt: Date.now(),
      orderId: ORDER,
    })
  })

  it('결과를 모름은 새 요청 id, 결제 키, 결제창 금액과 함께 쓰고 바꾸기 직전 기록을 돌려준다', () => {
    store().markToSend(PAYMENT, ORDER)
    const toSend = store().getRecord(PAYMENT)

    const result = store().markUnknown(PAYMENT, REQUEST)

    expect(result.previous).toEqual(toSend)
    expect(result.written).toBe(true)
    expect(result.requestId).toMatch(/^[0-9a-f-]{36}$/)
    expect(store().getRecord(PAYMENT)).toEqual({
      state: 'UNKNOWN',
      requestId: result.requestId,
      writtenAt: Date.now(),
      ...REQUEST,
    })
  })

  it('기록이 없을 때 결과를 모름으로 바꾸면 직전 기록은 없음이다', () => {
    expect(store().markUnknown(PAYMENT, REQUEST).previous).toBeNull()
  })

  it('요청 id가 같으면 결제사 장애로 바꾸고 결제 키와 금액을 남긴다', () => {
    const { requestId } = store().markUnknown(PAYMENT, REQUEST)

    expect(store().markPgUnavailable(PAYMENT, requestId)).toBe('done')
    expect(store().getRecord(PAYMENT)).toEqual({
      state: 'PG_UNAVAILABLE',
      requestId,
      writtenAt: Date.now(),
      ...REQUEST,
    })
  })

  it('요청 id가 같으면 처리되지 않음으로 바꾸고 결제 키와 금액을 남긴다', () => {
    const { requestId } = store().markUnknown(PAYMENT, REQUEST)

    expect(store().markNotProcessed(PAYMENT, requestId)).toBe('done')
    expect(store().getRecord(PAYMENT)).toEqual({
      state: 'NOT_PROCESSED',
      requestId,
      writtenAt: Date.now(),
      ...REQUEST,
    })
  })

  it('처리되지 않은 결제의 승인 요청을 다시 보내면 결과를 모름이 되고 직전 기록은 처리되지 않음이다', () => {
    const first = store().markUnknown(PAYMENT, REQUEST)
    store().markNotProcessed(PAYMENT, first.requestId)

    const second = store().markUnknown(PAYMENT, REQUEST)

    expect(second.previous).toMatchObject({ state: 'NOT_PROCESSED', requestId: first.requestId })
    expect(store().getRecord(PAYMENT)).toMatchObject({ state: 'UNKNOWN', requestId: second.requestId })
  })

  it('요청 id와 상관없이 지운다', () => {
    store().markUnknown(PAYMENT, REQUEST)

    expect(store().clear(PAYMENT)).toBe(true)
    expect(store().getRecord(PAYMENT)).toBeNull()
  })

  it('결제 번호마다 따로 둔다', () => {
    store().markToSend('pay_a', ORDER)
    store().markUnknown('pay_b', REQUEST)
    store().clear('pay_a')

    expect(store().getRecord('pay_a')).toBeNull()
    expect(store().getRecord('pay_b')?.state).toBe('UNKNOWN')
  })

  it('기록에는 결제 번호별 기록 값, 요청 id, 쓴 때, 결제 키, 결제창 금액만 둔다', () => {
    store().markUnknown(PAYMENT, REQUEST)

    expect(Object.keys(localStorage)).toEqual([STORAGE_KEY])
    expect(Object.keys(stored()[PAYMENT]).sort()).toEqual(['amount', 'paymentKey', 'requestId', 'state', 'writtenAt'])
  })
})

describe('요청 id', () => {
  it('결과를 모름으로 바꿀 때마다 새 요청 id를 만든다', () => {
    const first = store().markUnknown(PAYMENT, REQUEST)
    const second = store().markUnknown(PAYMENT, REQUEST)

    expect(second.requestId).not.toBe(first.requestId)
    expect(second.previous).toMatchObject({ state: 'UNKNOWN', requestId: first.requestId })
  })

  it('요청 id가 다른 응답은 기록을 결제사 장애나 처리되지 않음으로 바꾸지도 지우지도 않는다', () => {
    const first = store().markUnknown(PAYMENT, REQUEST)
    const second = store().markUnknown(PAYMENT, REQUEST)

    expect(store().markPgUnavailable(PAYMENT, first.requestId)).toBe('skipped')
    expect(store().markNotProcessed(PAYMENT, first.requestId)).toBe('skipped')
    expect(store().clearForRequest(PAYMENT, first.requestId)).toBe('skipped')
    expect(store().getRecord(PAYMENT)).toMatchObject({ state: 'UNKNOWN', requestId: second.requestId })
  })

  it('요청 id가 같은 응답만 기록을 지운다', () => {
    const { requestId } = store().markUnknown(PAYMENT, REQUEST)

    expect(store().clearForRequest(PAYMENT, requestId)).toBe('done')
    expect(store().getRecord(PAYMENT)).toBeNull()
  })

  it('보낼 차례 기록은 어느 요청의 응답으로도 결제사 장애나 처리되지 않음이 되거나 지워지지 않는다', () => {
    const { requestId } = store().markUnknown(PAYMENT, REQUEST)
    store().markToSend(PAYMENT, ORDER)

    expect(store().markPgUnavailable(PAYMENT, requestId)).toBe('skipped')
    expect(store().markNotProcessed(PAYMENT, requestId)).toBe('skipped')
    expect(store().clearForRequest(PAYMENT, requestId)).toBe('skipped')
    expect(store().getRecord(PAYMENT)?.state).toBe('TO_SEND')
  })

  it('기록이 지워졌다 다시 쓰여도 앞 요청의 id와 맞지 않는다', () => {
    const earlier = store().markUnknown(PAYMENT, REQUEST)
    store().clear(PAYMENT)
    store().markToSend(PAYMENT, ORDER)
    const later = store().markUnknown(PAYMENT, REQUEST)

    expect(later.requestId).not.toBe(earlier.requestId)
    expect(store().markPgUnavailable(PAYMENT, earlier.requestId)).toBe('skipped')
    expect(store().markNotProcessed(PAYMENT, earlier.requestId)).toBe('skipped')
    expect(store().clearForRequest(PAYMENT, earlier.requestId)).toBe('skipped')
    expect(store().getRecord(PAYMENT)).toMatchObject({ state: 'UNKNOWN', requestId: later.requestId })
  })

  it('기록이 없으면 요청 id로 바꾸거나 지우지 않는다', () => {
    const { requestId } = store().markUnknown(PAYMENT, REQUEST)
    store().clear(PAYMENT)

    expect(store().markPgUnavailable(PAYMENT, requestId)).toBe('skipped')
    expect(store().markNotProcessed(PAYMENT, requestId)).toBe('skipped')
    expect(store().getRecord(PAYMENT)).toBeNull()
  })
})

describe('주문의 보낼 차례 지우기', () => {
  it('그 주문의 보낼 차례만 지우고 다른 주문의 것은 남긴다', () => {
    store().markToSend('pay_a', ORDER)
    store().markToSend('pay_b', ORDER)
    store().markToSend('pay_other', OTHER_ORDER)

    expect(store().clearToSendOfOrder(ORDER)).toBe(true)

    expect(Object.keys(stored())).toEqual(['pay_other'])
  })

  it('이미 보낸 승인 요청의 기록은 남긴다', () => {
    for (const paymentNumber of ['pay_unknown', 'pay_pg', 'pay_not_processed']) store().markToSend(paymentNumber, ORDER)
    store().markUnknown('pay_unknown', REQUEST)
    store().markPgUnavailable('pay_pg', store().markUnknown('pay_pg', REQUEST).requestId)
    store().markNotProcessed('pay_not_processed', store().markUnknown('pay_not_processed', REQUEST).requestId)
    store().markToSend(PAYMENT, ORDER)

    expect(store().clearToSendOfOrder(ORDER)).toBe(true)

    expect(store().getRecord(PAYMENT)).toBeNull()
    expect(store().getRecord('pay_unknown')?.state).toBe('UNKNOWN')
    expect(store().getRecord('pay_pg')?.state).toBe('PG_UNAVAILABLE')
    expect(store().getRecord('pay_not_processed')?.state).toBe('NOT_PROCESSED')
  })

  it('지울 것이 없으면 쓰지 않고, 지우지 못하면 실패를 돌려준다', () => {
    store().markToSend(PAYMENT, ORDER)
    failWrites()

    expect(store().clearToSendOfOrder(OTHER_ORDER)).toBe(true)
    expect(store().clearToSendOfOrder(ORDER)).toBe(false)
    expect(store().getRecord(PAYMENT)?.state).toBe('TO_SEND')
  })
})

describe('다른 탭이 바꾼 기록', () => {
  it('읽을 때마다 localStorage를 다시 읽는다', () => {
    store().markToSend(PAYMENT, ORDER)
    localStorage.removeItem(STORAGE_KEY)

    expect(store().getRecord(PAYMENT)).toBeNull()

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ [PAYMENT]: { state: 'UNKNOWN', requestId: 'other-tab', writtenAt: Date.now(), ...REQUEST } }),
    )
    expect(store().getRecord(PAYMENT)).toMatchObject({ state: 'UNKNOWN', requestId: 'other-tab' })
  })

  it('결과를 모름으로 바꿀 때 직전 기록은 다른 탭이 쓴 값이다', () => {
    store().markToSend(PAYMENT, ORDER)
    const otherTab = { state: 'UNKNOWN', requestId: 'other-tab', writtenAt: Date.now(), ...REQUEST }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ [PAYMENT]: otherTab }))

    expect(store().markUnknown(PAYMENT, REQUEST).previous).toEqual(otherTab)
  })

  it('다른 탭이 새 요청 id로 바꾼 뒤 온 이 탭 요청의 응답은 기록을 바꾸지 않는다', () => {
    const { requestId } = store().markUnknown(PAYMENT, REQUEST)
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ [PAYMENT]: { state: 'UNKNOWN', requestId: 'other-tab', writtenAt: Date.now(), ...REQUEST } }),
    )

    expect(store().markPgUnavailable(PAYMENT, requestId)).toBe('skipped')
    expect(store().markNotProcessed(PAYMENT, requestId)).toBe('skipped')
    expect(store().clearForRequest(PAYMENT, requestId)).toBe('skipped')
    expect(store().getRecord(PAYMENT)).toMatchObject({ state: 'UNKNOWN', requestId: 'other-tab' })
  })

  it('다른 탭이 지운 다른 결제의 기록을 되살리지 않는다', () => {
    store().markToSend('pay_a', ORDER)
    localStorage.setItem(STORAGE_KEY, JSON.stringify({}))

    store().markToSend('pay_b', ORDER)

    expect(store().getRecord('pay_a')).toBeNull()
  })
})

describe('쓰기·지우기 실패', () => {
  it('예외를 던지지 않고 실패를 돌려준다', () => {
    store().markToSend(PAYMENT, ORDER)
    failWrites()

    expect(store().markToSend('pay_other', ORDER)).toBe(false)
    const result = store().markUnknown(PAYMENT, REQUEST)
    expect(result.written).toBe(false)
    expect(result.previous?.state).toBe('TO_SEND')
    expect(result.requestId).toMatch(/^[0-9a-f-]{36}$/)
    expect(store().clear(PAYMENT)).toBe(false)
    expect(store().getRecord(PAYMENT)?.state).toBe('TO_SEND')
  })

  it('요청 id가 같아도 쓰지 못하면 결제사 장애나 처리되지 않음으로 바꾸기와 지우기가 실패한다', () => {
    const { requestId } = store().markUnknown(PAYMENT, REQUEST)
    failWrites()

    expect(store().markPgUnavailable(PAYMENT, requestId)).toBe('failed')
    expect(store().markNotProcessed(PAYMENT, requestId)).toBe('failed')
    expect(store().clearForRequest(PAYMENT, requestId)).toBe('failed')
    expect(store().getRecord(PAYMENT)).toMatchObject({ state: 'UNKNOWN', requestId })
  })

  it('읽지 못하면 기록이 없는 것으로 본다', () => {
    store().markToSend(PAYMENT, ORDER)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })

    expect(store().getRecord(PAYMENT)).toBeNull()
  })

  it('알아볼 수 없는 값은 기록이 없는 것으로 본다', () => {
    localStorage.setItem(STORAGE_KEY, '{broken')
    expect(store().getRecord(PAYMENT)).toBeNull()

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ [PAYMENT]: { state: 'UNKNOWN', writtenAt: Date.now() } }))
    expect(store().getRecord(PAYMENT)).toBeNull()

    expect(store().markToSend(PAYMENT, ORDER)).toBe(true)
    expect(store().getRecord(PAYMENT)?.state).toBe('TO_SEND')
  })
})

describe('저장된 값 읽기', () => {
  it.each([undefined, null, '7', 0, -7, 1.5])('주문 번호가 양의 정수가 아닌(%s) 보낼 차례는 없는 것으로 본다', (orderId) => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ [PAYMENT]: { state: 'TO_SEND', requestId: null, writtenAt: Date.now(), orderId } }),
    )

    expect(store().getRecord(PAYMENT)).toBeNull()
  })

  it.each(['UNKNOWN', 'PG_UNAVAILABLE', 'NOT_PROCESSED'])('주문 번호가 없는 %s은 그대로 읽는다', (state) => {
    const record = { state, requestId: 'request-1', writtenAt: Date.now(), ...REQUEST }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ [PAYMENT]: record }))

    expect(store().getRecord(PAYMENT)).toEqual(record)
  })

  it('결제 키나 요청 id가 없는 처리되지 않음은 없는 것으로 본다', () => {
    for (const missing of [{ requestId: null }, { paymentKey: undefined }]) {
      const record = { state: 'NOT_PROCESSED', requestId: 'request-1', writtenAt: Date.now(), ...REQUEST, ...missing }
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ [PAYMENT]: record }))

      expect(store().getRecord(PAYMENT)).toBeNull()
    }
  })
})

describe('24시간이 지난 기록', () => {
  it('24시간이 지나지 않은 기록은 남는다', () => {
    store().markToSend(PAYMENT, ORDER)
    vi.advanceTimersByTime(DAY_MS)

    expect(store().getRecord(PAYMENT)?.state).toBe('TO_SEND')
  })

  it('읽을 때 없는 것으로 보고 지난 기록을 모두 지운다', () => {
    store().markToSend('pay_a', ORDER)
    store().markUnknown('pay_b', REQUEST)
    vi.advanceTimersByTime(DAY_MS - 1000)
    store().markToSend('pay_c', ORDER)
    vi.advanceTimersByTime(1001)

    expect(store().getRecord('pay_a')).toBeNull()
    expect(Object.keys(stored())).toEqual(['pay_c'])
  })

  it('쓸 때 지난 기록을 모두 지우고 직전 기록도 없는 것으로 본다', () => {
    store().markToSend(PAYMENT, ORDER)
    store().markToSend('pay_other', ORDER)
    vi.advanceTimersByTime(DAY_MS + 1)

    const result = store().markUnknown(PAYMENT, REQUEST)

    expect(result.previous).toBeNull()
    expect(Object.keys(stored())).toEqual([PAYMENT])
  })

  it('지난 기록은 요청 id가 같아도 결제사 장애나 처리되지 않음으로 바꾸지 않는다', () => {
    const { requestId } = store().markUnknown(PAYMENT, REQUEST)
    vi.advanceTimersByTime(DAY_MS + 1)

    expect(store().markPgUnavailable(PAYMENT, requestId)).toBe('skipped')
    expect(store().markNotProcessed(PAYMENT, requestId)).toBe('skipped')
    expect(stored()).toEqual({})
  })
})
