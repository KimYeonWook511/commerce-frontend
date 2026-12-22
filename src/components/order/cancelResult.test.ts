import { describe, expect, it } from 'vitest'
import { cancelResultPath, parseCancelResultState } from './cancelResult'

const VISIT_ID = '3f0c1c52-6f0e-4b0a-9d6e-0f5b1f1c2a34'
const RESULT = { orderId: 14, status: 'CANCELED', refundStatus: 'PENDING', refundedAmount: 257000, remainingAmount: 0 }

describe('취소 결과 화면의 주소와 방문 기록의 state', () => {
  it('주문 번호로 취소 결과 화면의 주소를 만든다', () => {
    expect(cancelResultPath(14)).toBe('/orders/14/cancel-result')
  })

  it('방문 값과 취소 응답을 읽고, 응답이 지워졌으면 방문 값만 읽는다', () => {
    expect(parseCancelResultState({ visitId: VISIT_ID, result: RESULT }, 14)).toEqual({
      visitId: VISIT_ID,
      result: RESULT,
    })
    expect(parseCancelResultState({ visitId: VISIT_ID }, 14)).toEqual({ visitId: VISIT_ID })
  })

  it.each([
    ['다른 주문의 응답', { ...RESULT, orderId: 15 }],
    ['계약에 없는 환불 상태', { ...RESULT, refundStatus: 'FAILED' }],
    ['계약에 없는 주문 상태', { ...RESULT, status: 'REFUNDED' }],
    ['숫자가 아닌 환불 금액', { ...RESULT, refundedAmount: '257000' }],
    ['객체가 아닌 응답', 'CANCELED'],
  ])('취소 응답이 %s이면 응답은 없는 것으로 본다', (_, result) => {
    expect(parseCancelResultState({ visitId: VISIT_ID, result }, 14)).toEqual({ visitId: VISIT_ID })
  })

  it.each([
    ['state가 없으면', null],
    ['state가 객체가 아니면', 'visit'],
    ['방문 값이 없으면', { result: RESULT }],
    ['방문 값이 UUID가 아니면', { visitId: '1', result: RESULT }],
  ])('%s 응답이 있어도 없는 것으로 본다', (_, state) => {
    expect(parseCancelResultState(state, 14)).toBeNull()
  })
})
