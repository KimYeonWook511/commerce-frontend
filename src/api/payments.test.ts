import { describe, expect, it } from 'vitest'
import {
  PAYMENT_ERROR_CODES,
  PaymentError,
  classifyApprovalData,
  classifyApprovalError,
  classifyPaymentQueryError,
  classifyStartError,
  isContractErrorCode,
  parsePayment,
  parsePaymentStart,
  toPaymentError,
} from './payments'

const PAYMENT_NUMBER = 'pay_123456'

describe('요청별 오류 코드', () => {
  it('결제 시작은 계약 오류 표에서 결제 시작에 오는 코드만 계약 오류로 본다', () => {
    expect([...PAYMENT_ERROR_CODES.start].sort()).toEqual(
      [
        'UNAUTHORIZED',
        'INVALID_REQUEST',
        'PAYMENT_PG_NOT_SUPPORTED',
        'ORDER_NOT_FOUND',
        'PAYMENT_IDEMPOTENCY_KEY_CONFLICT',
        'ORDER_ALREADY_PAID',
        'PAYMENT_RESULT_PENDING',
        'ORDER_NOT_PAYABLE',
        'INTERNAL_ERROR',
      ].sort(),
    )
  })

  it('승인 요청은 계약 오류 표에서 승인 요청에 오는 코드만 계약 오류로 본다', () => {
    expect([...PAYMENT_ERROR_CODES.approve].sort()).toEqual(
      [
        'UNAUTHORIZED',
        'INVALID_REQUEST',
        'PAYMENT_NOT_FOUND',
        'ORDER_NOT_PAYABLE',
        'PAYMENT_ATTEMPT_CLOSED',
        'PAYMENT_PG_UNAVAILABLE',
        'INTERNAL_ERROR',
      ].sort(),
    )
  })

  it('결제 상태 조회는 계약 오류 표에서 결제 상태 조회에 오는 코드만 계약 오류로 본다', () => {
    expect([...PAYMENT_ERROR_CODES.get].sort()).toEqual(
      ['UNAUTHORIZED', 'PAYMENT_NOT_FOUND', 'INTERNAL_ERROR'].sort(),
    )
  })

  it.each([
    ['start', 'PAYMENT_PG_UNAVAILABLE'],
    ['start', 'PAYMENT_ATTEMPT_CLOSED'],
    ['start', 'PAYMENT_NOT_FOUND'],
    ['approve', 'ORDER_ALREADY_PAID'],
    ['approve', 'PAYMENT_RESULT_PENDING'],
    ['approve', 'ORDER_NOT_FOUND'],
    ['get', 'INVALID_REQUEST'],
    ['get', 'ORDER_NOT_PAYABLE'],
  ] as const)('%s 요청에 다른 요청에만 있는 %s가 오면 계약에 없는 code다', (request, code) => {
    expect(isContractErrorCode(request, code)).toBe(false)
  })

  it('어느 요청의 계약에도 없는 code는 계약에 없는 code다', () => {
    expect(isContractErrorCode('start', 'PRODUCT_NOT_FOUND')).toBe(false)
    expect(isContractErrorCode('approve', 'SOMETHING_NEW')).toBe(false)
    expect(isContractErrorCode('get', 'FORBIDDEN')).toBe(false)
  })
})

describe('toPaymentError', () => {
  it('오류 응답 본문의 code와 message로 PaymentError를 만든다', () => {
    const error = toPaymentError({ code: 'ORDER_NOT_FOUND', message: '주문이 없습니다', data: null })

    expect(error).toBeInstanceOf(PaymentError)
    expect(error?.code).toBe('ORDER_NOT_FOUND')
    expect(error?.message).toBe('주문이 없습니다')
  })

  it.each([
    ['HTML 본문', '<html>502 Bad Gateway</html>'],
    ['빈 본문', undefined],
    ['null', null],
    ['code가 없는 객체', { message: 'oops' }],
    ['code가 문자열이 아님', { code: 502 }],
    ['code가 빈 문자열', { code: '' }],
  ])('%s처럼 code를 싣지 않은 오류 응답은 응답을 못 받은 것으로 보고 null을 돌려준다', (_, body) => {
    expect(toPaymentError(body)).toBeNull()
  })
})

describe('parsePaymentStart', () => {
  it('결제 번호, 양수인 결제 금액, 계약의 상태가 있으면 그 값을 돌려준다', () => {
    expect(parsePaymentStart({ paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: 15000 })).toEqual({
      paymentNumber: PAYMENT_NUMBER,
      status: 'READY',
      amount: 15000,
    })
  })

  it.each(['READY', 'PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED'])('상태 %s를 받아들인다', (status) => {
    expect(parsePaymentStart({ paymentNumber: PAYMENT_NUMBER, status, amount: 1 })?.status).toBe(status)
  })

  it('REJECTED는 돌려줄 금액과 함께 받아들인다', () => {
    expect(
      parsePaymentStart({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', amount: 1000, refundAmount: 1000 }),
    ).toEqual({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', amount: 1000, refundAmount: 1000 })
  })

  it.each([
    ['결제 번호가 없다', { status: 'READY', amount: 1000 }],
    ['결제 번호가 빈 문자열이다', { paymentNumber: '', status: 'READY', amount: 1000 }],
    ['결제 번호가 문자열이 아니다', { paymentNumber: 123456, status: 'READY', amount: 1000 }],
    ['결제 금액이 없다', { paymentNumber: PAYMENT_NUMBER, status: 'READY' }],
    ['결제 금액이 0이다', { paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: 0 }],
    ['결제 금액이 음수다', { paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: -1000 }],
    ['결제 금액이 정수가 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: 10.5 }],
    ['결제 금액이 문자열이다', { paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: '1000' }],
    ['상태가 계약의 값이 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'CANCELED', amount: 1000 }],
    ['상태가 없다', { paymentNumber: PAYMENT_NUMBER, amount: 1000 }],
    ['REJECTED인데 돌려줄 금액이 없다', { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', amount: 1000 }],
    ['본문이 객체가 아니다', 'READY'],
    ['본문이 없다', null],
  ])('%s면 모양이 어긋난 성공 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parsePaymentStart(data)).toBeNull()
  })
})

describe('classifyStartError', () => {
  it('응답을 못 받았으면 같은 결제 멱등 키로 다시 보낼 수 있다', () => {
    expect(classifyStartError(new Error('Network Error'))).toEqual({ kind: 'retryable' })
  })

  it('INTERNAL_ERROR면 같은 결제 멱등 키로 다시 보낼 수 있다', () => {
    expect(classifyStartError(new PaymentError('INTERNAL_ERROR'))).toEqual({ kind: 'retryable' })
  })

  it.each([
    'UNAUTHORIZED',
    'INVALID_REQUEST',
    'PAYMENT_PG_NOT_SUPPORTED',
    'ORDER_NOT_FOUND',
    'PAYMENT_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_ALREADY_PAID',
    'PAYMENT_RESULT_PENDING',
    'ORDER_NOT_PAYABLE',
  ])('계약의 %s는 그 code의 거절이다', (code) => {
    expect(classifyStartError(new PaymentError(code))).toEqual({ kind: 'rejected', code })
  })

  it.each(['PAYMENT_PG_UNAVAILABLE', 'PAYMENT_ATTEMPT_CLOSED', 'PAYMENT_NOT_FOUND', 'SOMETHING_NEW'])(
    '계약에 없는 %s는 다시 보내지 않는 결과를 모름이다',
    (code) => {
      expect(classifyStartError(new PaymentError(code))).toEqual({ kind: 'unknown' })
    },
  )
})

describe('parsePayment', () => {
  it.each(['READY', 'PENDING', 'SUCCEEDED', 'EXPIRED'])('결제 번호가 같고 상태가 %s면 그 결제를 돌려준다', (status) => {
    expect(parsePayment({ paymentNumber: PAYMENT_NUMBER, status }, PAYMENT_NUMBER)).toEqual({
      paymentNumber: PAYMENT_NUMBER,
      status,
    })
  })

  it('FAILED는 거절 사유가 있으면 함께 돌려준다', () => {
    expect(
      parsePayment({ paymentNumber: PAYMENT_NUMBER, status: 'FAILED', failureReason: '한도 초과' }, PAYMENT_NUMBER),
    ).toEqual({ paymentNumber: PAYMENT_NUMBER, status: 'FAILED', failureReason: '한도 초과' })
  })

  it('FAILED는 거절 사유가 없어도 받아들인다', () => {
    expect(parsePayment({ paymentNumber: PAYMENT_NUMBER, status: 'FAILED' }, PAYMENT_NUMBER)).toEqual({
      paymentNumber: PAYMENT_NUMBER,
      status: 'FAILED',
    })
  })

  it('REJECTED는 돌려줄 금액을 함께 돌려준다', () => {
    expect(
      parsePayment({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: 15000 }, PAYMENT_NUMBER),
    ).toEqual({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: 15000 })
  })

  it('다른 상태에 실려 온 거절 사유와 돌려줄 금액은 버린다', () => {
    expect(
      parsePayment(
        { paymentNumber: PAYMENT_NUMBER, status: 'SUCCEEDED', failureReason: 'x', refundAmount: 1 },
        PAYMENT_NUMBER,
      ),
    ).toEqual({ paymentNumber: PAYMENT_NUMBER, status: 'SUCCEEDED' })
  })

  it.each([
    ['상태가 계약의 값이 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'DONE' }],
    ['상태가 없다', { paymentNumber: PAYMENT_NUMBER }],
    ['REJECTED인데 돌려줄 금액이 없다', { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED' }],
    ['REJECTED인데 돌려줄 금액이 숫자가 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: '1000' }],
    ['결제 번호가 요청한 것과 다르다', { paymentNumber: 'pay_other1', status: 'SUCCEEDED' }],
    ['결제 번호가 없다', { status: 'SUCCEEDED' }],
    ['본문이 없다', undefined],
  ])('%s면 결제 상태 조회가 실패한 것으로 보고 null을 돌려준다', (_, data) => {
    expect(parsePayment(data, PAYMENT_NUMBER)).toBeNull()
  })
})

describe('classifyPaymentQueryError', () => {
  it.each(['UNAUTHORIZED', 'PAYMENT_NOT_FOUND'])('계약의 %s는 그 code의 거절이다', (code) => {
    expect(classifyPaymentQueryError(new PaymentError(code))).toEqual({ kind: 'rejected', code })
  })

  it('INTERNAL_ERROR는 조회 실패다', () => {
    expect(classifyPaymentQueryError(new PaymentError('INTERNAL_ERROR'))).toEqual({ kind: 'failed' })
  })

  it('응답을 못 받았으면 조회 실패다', () => {
    expect(classifyPaymentQueryError(new Error('timeout'))).toEqual({ kind: 'failed' })
  })

  it.each(['INVALID_REQUEST', 'ORDER_NOT_PAYABLE', 'PAYMENT_PG_UNAVAILABLE', 'SOMETHING_NEW'])(
    '계약에 없는 %s는 조회 실패다',
    (code) => {
      expect(classifyPaymentQueryError(new PaymentError(code))).toEqual({ kind: 'failed' })
    },
  )
})

describe('classifyApprovalData', () => {
  it.each(['PENDING', 'SUCCEEDED', 'EXPIRED'])('결제 번호가 같은 %s는 그 상태다', (status) => {
    expect(classifyApprovalData({ paymentNumber: PAYMENT_NUMBER, status }, PAYMENT_NUMBER)).toEqual({
      kind: 'status',
      payment: { paymentNumber: PAYMENT_NUMBER, status },
    })
  })

  it('FAILED는 거절 사유와 함께 그 상태다', () => {
    expect(
      classifyApprovalData({ paymentNumber: PAYMENT_NUMBER, status: 'FAILED', failureReason: '잔액 부족' }, PAYMENT_NUMBER),
    ).toEqual({
      kind: 'status',
      payment: { paymentNumber: PAYMENT_NUMBER, status: 'FAILED', failureReason: '잔액 부족' },
    })
  })

  it('REJECTED는 돌려줄 금액과 함께 그 상태다', () => {
    expect(
      classifyApprovalData({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: 5000 }, PAYMENT_NUMBER),
    ).toEqual({
      kind: 'status',
      payment: { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: 5000 },
    })
  })

  it.each([
    ['상태가 READY다', { paymentNumber: PAYMENT_NUMBER, status: 'READY' }],
    ['상태가 계약의 값이 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'APPROVED' }],
    ['REJECTED인데 돌려줄 금액이 없다', { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED' }],
    ['결제 번호가 요청한 것과 다르다', { paymentNumber: 'pay_other1', status: 'SUCCEEDED' }],
    ['본문이 없다', null],
  ])('%s면 결과를 모름이다', (_, data) => {
    expect(classifyApprovalData(data, PAYMENT_NUMBER)).toEqual({ kind: 'unknown' })
  })
})

describe('classifyApprovalError', () => {
  it('PAYMENT_PG_UNAVAILABLE는 결제사 장애다', () => {
    expect(classifyApprovalError(new PaymentError('PAYMENT_PG_UNAVAILABLE'))).toEqual({ kind: 'pgUnavailable' })
  })

  it.each(['INVALID_REQUEST', 'PAYMENT_NOT_FOUND', 'ORDER_NOT_PAYABLE', 'PAYMENT_ATTEMPT_CLOSED'])(
    '%s는 그 밖의 거절이다',
    (code) => {
      expect(classifyApprovalError(new PaymentError(code))).toEqual({ kind: 'rejected', code })
    },
  )

  it('INTERNAL_ERROR는 결과를 모름이다', () => {
    expect(classifyApprovalError(new PaymentError('INTERNAL_ERROR'))).toEqual({ kind: 'unknown' })
  })

  it('로그인 필요라는 응답은 다시 보내지 않고 결제 상태로 확인하도록 결과를 모름이다', () => {
    expect(classifyApprovalError(new PaymentError('UNAUTHORIZED'))).toEqual({ kind: 'unknown' })
  })

  it('응답을 못 받았으면 결과를 모름이다', () => {
    expect(classifyApprovalError(new Error('Network Error'))).toEqual({ kind: 'unknown' })
  })

  it.each([
    'ORDER_ALREADY_PAID',
    'PAYMENT_RESULT_PENDING',
    'ORDER_NOT_FOUND',
    'PAYMENT_IDEMPOTENCY_KEY_CONFLICT',
    'PAYMENT_PG_NOT_SUPPORTED',
    'SOMETHING_NEW',
  ])('계약에 없는 %s는 결과를 모름이다', (code) => {
    expect(classifyApprovalError(new PaymentError(code))).toEqual({ kind: 'unknown' })
  })
})
