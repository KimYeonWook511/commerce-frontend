import { describe, expect, it } from 'vitest'
import {
  ORDER_ERROR_CODES,
  OrderError,
  classifyOrderError,
  parseAbandonedOrder,
  parseCreatedOrder,
  parseInProgressOrder,
} from './orders'

const IN_PROGRESS_ORDER = {
  orderId: 7,
  totalPrice: 30000,
  orderSource: 'DIRECT',
  items: [{ productId: 1, productName: '머그컵', unitPrice: 15000, quantity: 2 }],
}

describe('요청별 오류 코드', () => {
  it('주문 생성은 계약 오류 표에서 주문 생성에 오는 코드만 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.create].sort()).toEqual(
      [
        'UNAUTHORIZED',
        'INVALID_REQUEST',
        'ORDER_IDEMPOTENCY_KEY_CONFLICT',
        'ORDER_IN_PROGRESS',
        'ORDER_PRODUCT_NOT_ORDERABLE',
        'ORDER_OUT_OF_STOCK',
        'ORDER_AMOUNT_CHANGED',
        'INTERNAL_ERROR',
      ].sort(),
    )
  })

  it('진행 중인 주문 조회는 로그인 필요와 서버 오류만 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.inProgress].sort()).toEqual(['UNAUTHORIZED', 'INTERNAL_ERROR'].sort())
  })

  it('기존 주문 포기는 계약 오류 표에서 기존 주문 포기에 오는 코드만 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.abandon].sort()).toEqual(
      [
        'UNAUTHORIZED',
        'INVALID_REQUEST',
        'ORDER_NOT_FOUND',
        'ORDER_ALREADY_PAID',
        'PAYMENT_RESULT_PENDING',
        'INTERNAL_ERROR',
      ].sort(),
    )
  })
})

describe('classifyOrderError', () => {
  it.each(['create', 'inProgress', 'abandon'] as const)('%s 요청이 응답을 못 받았으면 다시 보낼 수 있다', (request) => {
    expect(classifyOrderError(request, new Error('Network Error'))).toEqual({ kind: 'retryable' })
  })

  it.each(['create', 'inProgress', 'abandon'] as const)('%s 요청이 INTERNAL_ERROR를 받으면 다시 보낼 수 있다', (request) => {
    expect(classifyOrderError(request, new OrderError('INTERNAL_ERROR'))).toEqual({ kind: 'retryable' })
  })

  it('code가 빈 오류 응답은 응답을 못 받은 것으로 보고 다시 보낼 수 있다', () => {
    expect(classifyOrderError('create', new OrderError(''))).toEqual({ kind: 'retryable' })
  })

  it('code를 싣지 않은 오류 응답은 응답을 못 받은 것으로 보고 다시 보낼 수 있다', () => {
    const response = Object.assign(new Error('Request failed with status code 502'), {
      response: { status: 502, data: '<html>Bad Gateway</html>' },
    })
    expect(classifyOrderError('abandon', response)).toEqual({ kind: 'retryable' })
  })

  it.each([
    'UNAUTHORIZED',
    'INVALID_REQUEST',
    'ORDER_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_IN_PROGRESS',
    'ORDER_PRODUCT_NOT_ORDERABLE',
    'ORDER_OUT_OF_STOCK',
    'ORDER_AMOUNT_CHANGED',
  ])('주문 생성이 받은 계약의 %s는 그 code의 거절이다', (code) => {
    expect(classifyOrderError('create', new OrderError(code))).toEqual({ kind: 'rejected', code })
  })

  it('진행 중인 주문 조회가 받은 UNAUTHORIZED는 거절이다', () => {
    expect(classifyOrderError('inProgress', new OrderError('UNAUTHORIZED'))).toEqual({
      kind: 'rejected',
      code: 'UNAUTHORIZED',
    })
  })

  it.each(['UNAUTHORIZED', 'INVALID_REQUEST', 'ORDER_NOT_FOUND', 'ORDER_ALREADY_PAID', 'PAYMENT_RESULT_PENDING'])(
    '기존 주문 포기가 받은 계약의 %s는 그 code의 거절이다',
    (code) => {
      expect(classifyOrderError('abandon', new OrderError(code))).toEqual({ kind: 'rejected', code })
    },
  )

  it.each([
    ['create', 'ORDER_NOT_FOUND'],
    ['create', 'ORDER_ALREADY_PAID'],
    ['create', 'PAYMENT_RESULT_PENDING'],
    ['inProgress', 'INVALID_REQUEST'],
    ['inProgress', 'ORDER_IN_PROGRESS'],
    ['inProgress', 'ORDER_NOT_FOUND'],
    ['abandon', 'ORDER_IN_PROGRESS'],
    ['abandon', 'ORDER_IDEMPOTENCY_KEY_CONFLICT'],
    ['abandon', 'ORDER_NOT_PAYABLE'],
  ] as const)('%s 요청에 다른 요청에만 있는 %s가 오면 그 밖이다', (request, code) => {
    expect(classifyOrderError(request, new OrderError(code))).toEqual({ kind: 'other' })
  })

  it.each(['create', 'inProgress', 'abandon'] as const)('%s 요청에 어느 계약에도 없는 code가 오면 그 밖이다', (request) => {
    expect(classifyOrderError(request, new OrderError('SOMETHING_NEW'))).toEqual({ kind: 'other' })
  })
})

describe('parseCreatedOrder', () => {
  it.each(['INIT', 'PAID', 'CANCELED'])('주문 번호·주문 금액이 양의 정수이고 상태가 %s면 그 주문을 돌려준다', (status) => {
    expect(parseCreatedOrder({ orderId: 3, totalPrice: 15000, status })).toEqual({
      orderId: 3,
      totalPrice: 15000,
      status,
    })
  })

  it('계약에 없는 필드는 버린다', () => {
    expect(parseCreatedOrder({ orderId: 3, totalPrice: 15000, status: 'INIT', extra: 1 })).toEqual({
      orderId: 3,
      totalPrice: 15000,
      status: 'INIT',
    })
  })

  it.each([
    ['주문 내역에만 있는 상태 RECEIVED', { orderId: 3, totalPrice: 15000, status: 'RECEIVED' }],
    ['주문 내역에만 있는 상태 COMPLETED', { orderId: 3, totalPrice: 15000, status: 'COMPLETED' }],
    ['계약에 없는 상태', { orderId: 3, totalPrice: 15000, status: 'READY' }],
    ['소문자 상태', { orderId: 3, totalPrice: 15000, status: 'init' }],
    ['상태가 없음', { orderId: 3, totalPrice: 15000 }],
    ['주문 번호가 없음', { totalPrice: 15000, status: 'INIT' }],
    ['주문 번호가 0', { orderId: 0, totalPrice: 15000, status: 'INIT' }],
    ['주문 번호가 문자열', { orderId: '3', totalPrice: 15000, status: 'INIT' }],
    ['주문 금액이 0', { orderId: 3, totalPrice: 0, status: 'INIT' }],
    ['주문 금액이 음수', { orderId: 3, totalPrice: -15000, status: 'INIT' }],
    ['주문 금액이 정수가 아님', { orderId: 3, totalPrice: 150.5, status: 'INIT' }],
    ['주문 금액이 문자열', { orderId: 3, totalPrice: '15000', status: 'INIT' }],
    ['본문이 배열', [{ orderId: 3, totalPrice: 15000, status: 'INIT' }]],
    ['본문이 없음', null],
  ])('%s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parseCreatedOrder(data)).toBeNull()
  })
})

describe('parseInProgressOrder', () => {
  it('진행 중인 주문이 없다는 null은 주문 없음이다', () => {
    expect(parseInProgressOrder(null)).toEqual({ order: null })
  })

  it.each(['CART', 'DIRECT'])('주문 경로가 %s인 주문을 돌려준다', (orderSource) => {
    expect(parseInProgressOrder({ ...IN_PROGRESS_ORDER, orderSource })).toEqual({
      order: { ...IN_PROGRESS_ORDER, orderSource },
    })
  })

  it('결제를 확인 중이면 확인 중인 결제 번호를 함께 돌려준다', () => {
    expect(parseInProgressOrder({ ...IN_PROGRESS_ORDER, pendingPaymentNumber: 'pay_123456' })).toEqual({
      order: { ...IN_PROGRESS_ORDER, pendingPaymentNumber: 'pay_123456' },
    })
  })

  it('계약에 없는 필드는 버린다', () => {
    expect(
      parseInProgressOrder({
        ...IN_PROGRESS_ORDER,
        status: 'INIT',
        items: [{ ...IN_PROGRESS_ORDER.items[0], imageUrl: 'x' }],
      }),
    ).toEqual({ order: IN_PROGRESS_ORDER })
  })

  it.each([
    ['주문 경로가 계약에 없는 값', { ...IN_PROGRESS_ORDER, orderSource: 'REORDER' }],
    ['주문 경로가 없음', { ...IN_PROGRESS_ORDER, orderSource: undefined }],
    ['주문 번호가 0', { ...IN_PROGRESS_ORDER, orderId: 0 }],
    ['주문 금액이 문자열', { ...IN_PROGRESS_ORDER, totalPrice: '30000' }],
    ['확인 중인 결제 번호가 빈 문자열', { ...IN_PROGRESS_ORDER, pendingPaymentNumber: '' }],
    ['확인 중인 결제 번호가 숫자', { ...IN_PROGRESS_ORDER, pendingPaymentNumber: 123456 }],
    ['품목이 비어 있음', { ...IN_PROGRESS_ORDER, items: [] }],
    ['품목이 없음', { ...IN_PROGRESS_ORDER, items: undefined }],
    ['품목의 상품 번호가 0', { ...IN_PROGRESS_ORDER, items: [{ ...IN_PROGRESS_ORDER.items[0], productId: 0 }] }],
    ['품목의 단가가 정수가 아님', { ...IN_PROGRESS_ORDER, items: [{ ...IN_PROGRESS_ORDER.items[0], unitPrice: 1.5 }] }],
    ['품목의 수량이 음수', { ...IN_PROGRESS_ORDER, items: [{ ...IN_PROGRESS_ORDER.items[0], quantity: -1 }] }],
    ['품목의 상품 이름이 없음', { ...IN_PROGRESS_ORDER, items: [{ ...IN_PROGRESS_ORDER.items[0], productName: undefined }] }],
    ['품목 하나가 객체가 아님', { ...IN_PROGRESS_ORDER, items: [IN_PROGRESS_ORDER.items[0], null] }],
    ['주문이 문자열', 'none'],
    ['주문이 빠짐', undefined],
  ])('%s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, order) => {
    expect(parseInProgressOrder(order)).toBeNull()
  })
})

describe('parseAbandonedOrder', () => {
  it('요청한 주문 번호와 CANCELED면 포기한 주문을 돌려준다', () => {
    expect(parseAbandonedOrder({ orderId: 7, status: 'CANCELED' }, 7)).toEqual({ orderId: 7, status: 'CANCELED' })
  })

  it.each([
    ['주문 번호가 요청한 것과 다름', { orderId: 8, status: 'CANCELED' }],
    ['주문 번호가 문자열', { orderId: '7', status: 'CANCELED' }],
    ['상태가 INIT', { orderId: 7, status: 'INIT' }],
    ['상태가 PAID', { orderId: 7, status: 'PAID' }],
    ['상태가 없음', { orderId: 7 }],
    ['본문이 없음', null],
  ])('%s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parseAbandonedOrder(data, 7)).toBeNull()
  })
})
