import { describe, expect, it } from 'vitest'
import {
  ORDER_ERROR_CODES,
  OrderError,
  classifyOrderError,
  parseAbandonedOrder,
  parseCreatedOrder,
  parseInProgressOrder,
  parseOrderCancelResult,
  parseOrderHistoryDetail,
  parseOrderHistoryPage,
  toCancelFailure,
} from './orders'

const HISTORY_ENTRY = {
  orderId: 12,
  orderedAt: '2026-11-18T10:05:00+09:00',
  totalPrice: 45000,
  productName: '머그컵',
  itemCount: 2,
  historyStatus: 'PAID',
  cancelRefund: { amount: 15000, status: 'PENDING' },
  rejectedRefund: null,
}

const HISTORY_ITEM = {
  orderItemId: 31,
  productId: 1,
  productName: '머그컵',
  unitPrice: 15000,
  quantity: 2,
  cancelledQuantity: 1,
}

const HISTORY_DETAIL = {
  ...HISTORY_ENTRY,
  items: [HISTORY_ITEM, { ...HISTORY_ITEM, orderItemId: 32, productId: 2, productName: '접시', cancelledQuantity: 0 }],
}

const CANCEL_RESULT = {
  orderId: 12,
  status: 'CANCELED',
  refundStatus: 'PENDING',
  refundedAmount: 30000,
  remainingAmount: 0,
}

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

  it('주문 내역 목록은 로그인 필요, 입력 제약 위반, 서버 오류만 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.history].sort()).toEqual(['UNAUTHORIZED', 'INVALID_REQUEST', 'INTERNAL_ERROR'].sort())
  })

  it('주문 상세는 목록의 계약 오류와 없는 주문을 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.detail].sort()).toEqual(
      ['UNAUTHORIZED', 'INVALID_REQUEST', 'ORDER_NOT_FOUND', 'INTERNAL_ERROR'].sort(),
    )
  })

  it('취소는 취소 계약 오류 표의 코드만 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.cancel].sort()).toEqual(
      [
        'UNAUTHORIZED',
        'INVALID_REQUEST',
        'ORDER_NOT_FOUND',
        'CANCEL_IDEMPOTENCY_KEY_CONFLICT',
        'ORDER_NOT_CANCELLABLE',
        'CANCEL_ITEMS_INVALID',
        'CANCEL_QUANTITY_EXCEEDED',
        'FORBIDDEN',
        'REFUND_NOT_FOUND',
        'REFUND_NOT_RETRYABLE',
        'INTERNAL_ERROR',
      ].sort(),
    )
  })
})

const ORDER_REQUESTS = ['create', 'inProgress', 'abandon', 'history', 'detail', 'cancel'] as const

describe('classifyOrderError', () => {
  it.each(ORDER_REQUESTS)('%s 요청이 응답을 못 받았으면 다시 보낼 수 있다', (request) => {
    expect(classifyOrderError(request, new Error('Network Error'))).toEqual({ kind: 'retryable' })
  })

  it.each(ORDER_REQUESTS)('%s 요청이 INTERNAL_ERROR를 받으면 다시 보낼 수 있다', (request) => {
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
    ['history', 'ORDER_NOT_FOUND'],
    ['detail', 'ORDER_NOT_CANCELLABLE'],
    ['cancel', 'ORDER_ALREADY_PAID'],
  ] as const)('%s 요청에 다른 요청에만 있는 %s가 오면 그 밖이다', (request, code) => {
    expect(classifyOrderError(request, new OrderError(code))).toEqual({ kind: 'other' })
  })

  it.each(ORDER_REQUESTS)('%s 요청에 어느 계약에도 없는 code가 오면 그 밖이다', (request) => {
    expect(classifyOrderError(request, new OrderError('SOMETHING_NEW'))).toEqual({ kind: 'other' })
  })

  it.each(['UNAUTHORIZED', 'INVALID_REQUEST'])('주문 내역 목록이 받은 계약의 %s는 그 code의 거절이다', (code) => {
    expect(classifyOrderError('history', new OrderError(code))).toEqual({ kind: 'rejected', code })
  })

  it.each(['UNAUTHORIZED', 'INVALID_REQUEST', 'ORDER_NOT_FOUND'])(
    '주문 상세가 받은 계약의 %s는 그 code의 거절이다',
    (code) => {
      expect(classifyOrderError('detail', new OrderError(code))).toEqual({ kind: 'rejected', code })
    },
  )
})

describe('toCancelFailure', () => {
  it.each([
    'UNAUTHORIZED',
    'INVALID_REQUEST',
    'ORDER_NOT_FOUND',
    'CANCEL_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_NOT_CANCELLABLE',
    'CANCEL_ITEMS_INVALID',
    'CANCEL_QUANTITY_EXCEEDED',
    'FORBIDDEN',
    'REFUND_NOT_FOUND',
    'REFUND_NOT_RETRYABLE',
  ])('취소가 받은 계약의 %s는 그 code의 거절이다', (code) => {
    expect(toCancelFailure(classifyOrderError('cancel', new OrderError(code)))).toEqual({ kind: 'rejected', code })
  })

  it('응답을 못 받은 취소는 다시 보낼 수 있고 계약 밖 응답이 아니다', () => {
    expect(toCancelFailure(classifyOrderError('cancel', new Error('Network Error')))).toEqual({
      kind: 'retryable',
      outsideContract: false,
    })
  })

  it('INTERNAL_ERROR를 받은 취소는 다시 보낼 수 있고 계약 밖 응답이 아니다', () => {
    expect(toCancelFailure(classifyOrderError('cancel', new OrderError('INTERNAL_ERROR')))).toEqual({
      kind: 'retryable',
      outsideContract: false,
    })
  })

  it.each(['SOMETHING_NEW', 'ORDER_ALREADY_PAID', 'PAYMENT_RESULT_PENDING'])(
    '취소 계약에 없는 %s를 받은 취소는 서버가 처리했을 수 있으므로 계약 밖 응답으로 보고 다시 보낼 수 있다',
    (code) => {
      expect(toCancelFailure(classifyOrderError('cancel', new OrderError(code)))).toEqual({
        kind: 'retryable',
        outsideContract: true,
      })
    },
  )

  it('모양이 어긋난 취소 응답인 그 밖도 계약 밖 응답으로 보고 다시 보낼 수 있다', () => {
    expect(parseOrderCancelResult({ ...CANCEL_RESULT, status: 'REFUNDED' }, 12)).toBeNull()
    expect(toCancelFailure({ kind: 'other' })).toEqual({ kind: 'retryable', outsideContract: true })
  })
})

describe('parseOrderHistoryPage', () => {
  it.each(['PENDING', 'PAID', 'CANCELED', 'REJECTED'])('구분이 %s인 주문과 이어 볼 위치를 돌려준다', (historyStatus) => {
    const order = { ...HISTORY_ENTRY, historyStatus }
    expect(parseOrderHistoryPage({ orders: [order], nextCursor: 12 })).toEqual({ orders: [order], nextCursor: 12 })
  })

  it('보이는 주문이 없으면 빈 목록과 더 없음을 돌려준다', () => {
    expect(parseOrderHistoryPage({ orders: [], nextCursor: null })).toEqual({ orders: [], nextCursor: null })
  })

  it.each(['PENDING', 'SUCCEEDED'])('두 환불이 모두 있고 상태가 %s면 받은 대로 돌려준다', (status) => {
    const order = {
      ...HISTORY_ENTRY,
      cancelRefund: { amount: 15000, status },
      rejectedRefund: { amount: 45000, status },
    }
    expect(parseOrderHistoryPage({ orders: [order], nextCursor: null })?.orders[0]).toEqual(order)
  })

  it('취소 환불 금액이 주문 금액과 맞지 않아도 받은 대로 돌려준다', () => {
    const order = { ...HISTORY_ENTRY, historyStatus: 'CANCELED', cancelRefund: { amount: 1000, status: 'SUCCEEDED' } }
    expect(parseOrderHistoryPage({ orders: [order], nextCursor: null })?.orders[0]).toEqual(order)
  })

  it('계약에 없는 필드는 버린다', () => {
    expect(
      parseOrderHistoryPage({
        orders: [
          { ...HISTORY_ENTRY, paymentNumber: 'pay_1', cancelRefund: { amount: 15000, status: 'PENDING', x: 1 } },
        ],
        nextCursor: null,
        totalCount: 1,
      }),
    ).toEqual({ orders: [HISTORY_ENTRY], nextCursor: null })
  })

  it.each([
    ['계약에 없는 구분', { ...HISTORY_ENTRY, historyStatus: 'COMPLETED' }],
    ['주문 생성의 상태 INIT', { ...HISTORY_ENTRY, historyStatus: 'INIT' }],
    ['소문자 구분', { ...HISTORY_ENTRY, historyStatus: 'paid' }],
    ['구분이 없음', { ...HISTORY_ENTRY, historyStatus: undefined }],
    ['취소 환불의 계약에 없는 상태', { ...HISTORY_ENTRY, cancelRefund: { amount: 15000, status: 'FAILED' } }],
    ['불성립 환불의 계약에 없는 상태', { ...HISTORY_ENTRY, rejectedRefund: { amount: 15000, status: 'REVIEW' } }],
    ['취소 환불의 금액이 0', { ...HISTORY_ENTRY, cancelRefund: { amount: 0, status: 'PENDING' } }],
    ['불성립 환불의 금액이 문자열', { ...HISTORY_ENTRY, rejectedRefund: { amount: '15000', status: 'PENDING' } }],
    ['취소 환불이 빠짐', { ...HISTORY_ENTRY, cancelRefund: undefined }],
    ['불성립 환불이 빠짐', { ...HISTORY_ENTRY, rejectedRefund: undefined }],
    ['주문 번호가 0', { ...HISTORY_ENTRY, orderId: 0 }],
    ['주문 금액이 정수가 아님', { ...HISTORY_ENTRY, totalPrice: 450.5 }],
    ['품목 수가 0', { ...HISTORY_ENTRY, itemCount: 0 }],
    ['주문한 때가 시각이 아님', { ...HISTORY_ENTRY, orderedAt: 'yesterday' }],
    ['주문한 때가 숫자', { ...HISTORY_ENTRY, orderedAt: 1763427900000 }],
    ['상품 이름이 없음', { ...HISTORY_ENTRY, productName: undefined }],
    ['주문이 객체가 아님', null],
  ])('주문 하나가 %s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, order) => {
    expect(parseOrderHistoryPage({ orders: [HISTORY_ENTRY, order], nextCursor: null })).toBeNull()
  })

  it.each([
    ['이어 볼 위치가 0', { orders: [HISTORY_ENTRY], nextCursor: 0 }],
    ['이어 볼 위치가 문자열', { orders: [HISTORY_ENTRY], nextCursor: '12' }],
    ['이어 볼 위치가 빠짐', { orders: [HISTORY_ENTRY] }],
    ['주문 목록이 배열이 아님', { orders: HISTORY_ENTRY, nextCursor: null }],
    ['주문 목록이 빠짐', { nextCursor: null }],
    ['본문이 없음', null],
  ])('%s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parseOrderHistoryPage(data)).toBeNull()
  })
})

describe('parseOrderHistoryDetail', () => {
  it('요청한 주문 번호의 주문과 품목을 돌려준다', () => {
    expect(parseOrderHistoryDetail(HISTORY_DETAIL, 12)).toEqual(HISTORY_DETAIL)
  })

  it('취소된 수량과 취소 환불 금액이 맞지 않아도 받은 대로 돌려준다', () => {
    const detail = { ...HISTORY_DETAIL, cancelRefund: null, items: [{ ...HISTORY_ITEM, cancelledQuantity: 2 }] }
    expect(parseOrderHistoryDetail(detail, 12)).toEqual(detail)
  })

  it('계약에 없는 필드는 버린다', () => {
    expect(
      parseOrderHistoryDetail(
        { ...HISTORY_DETAIL, payments: [], items: HISTORY_DETAIL.items.map((item) => ({ ...item, imageUrl: 'x' })) },
        12,
      ),
    ).toEqual(HISTORY_DETAIL)
  })

  it.each([
    ['주문 번호가 요청한 것과 다름', { ...HISTORY_DETAIL, orderId: 13 }],
    ['주문 번호가 문자열', { ...HISTORY_DETAIL, orderId: '12' }],
    ['계약에 없는 구분', { ...HISTORY_DETAIL, historyStatus: 'RECEIVED' }],
    ['계약에 없는 환불 상태', { ...HISTORY_DETAIL, rejectedRefund: { amount: 45000, status: 'DONE' } }],
    ['품목이 비어 있음', { ...HISTORY_DETAIL, items: [] }],
    ['품목이 없음', { ...HISTORY_DETAIL, items: undefined }],
    ['품목의 주문 품목 번호가 없음', { ...HISTORY_DETAIL, items: [{ ...HISTORY_ITEM, orderItemId: undefined }] }],
    ['품목의 상품 번호가 0', { ...HISTORY_DETAIL, items: [{ ...HISTORY_ITEM, productId: 0 }] }],
    ['품목의 단가가 정수가 아님', { ...HISTORY_DETAIL, items: [{ ...HISTORY_ITEM, unitPrice: 1.5 }] }],
    ['품목의 주문 수량이 0', { ...HISTORY_DETAIL, items: [{ ...HISTORY_ITEM, quantity: 0 }] }],
    ['품목의 취소된 수량이 음수', { ...HISTORY_DETAIL, items: [{ ...HISTORY_ITEM, cancelledQuantity: -1 }] }],
    ['품목의 취소된 수량이 없음', { ...HISTORY_DETAIL, items: [{ ...HISTORY_ITEM, cancelledQuantity: undefined }] }],
    ['품목의 상품 이름이 숫자', { ...HISTORY_DETAIL, items: [{ ...HISTORY_ITEM, productName: 1 }] }],
    ['품목 하나가 객체가 아님', { ...HISTORY_DETAIL, items: [HISTORY_ITEM, 'x'] }],
    ['본문이 배열', [HISTORY_DETAIL]],
    ['본문이 없음', null],
  ])('%s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parseOrderHistoryDetail(data, 12)).toBeNull()
  })
})

describe('parseOrderCancelResult', () => {
  it.each([
    ['PAID', 'SUCCEEDED', 5000],
    ['CANCELED', 'PENDING', 0],
  ])('요청한 주문 번호이고 상태가 %s, 환불 상태가 %s면 취소 결과를 돌려준다', (status, refundStatus, remainingAmount) => {
    const result = { ...CANCEL_RESULT, status, refundStatus, remainingAmount }
    expect(parseOrderCancelResult(result, 12)).toEqual(result)
  })

  it('환불 금액과 더 취소할 수 있는 금액이 맞지 않아도 받은 대로 돌려준다', () => {
    const result = { ...CANCEL_RESULT, status: 'CANCELED', remainingAmount: 99999 }
    expect(parseOrderCancelResult(result, 12)).toEqual(result)
  })

  it('계약에 없는 필드는 버린다', () => {
    expect(parseOrderCancelResult({ ...CANCEL_RESULT, refundId: 3 }, 12)).toEqual(CANCEL_RESULT)
  })

  it.each([
    ['주문 번호가 요청한 것과 다름', { ...CANCEL_RESULT, orderId: 13 }],
    ['상태가 계약에 없는 값', { ...CANCEL_RESULT, status: 'INIT' }],
    ['상태가 없음', { ...CANCEL_RESULT, status: undefined }],
    ['환불 상태가 계약에 없는 값', { ...CANCEL_RESULT, refundStatus: 'FAILED' }],
    ['환불 금액이 0', { ...CANCEL_RESULT, refundedAmount: 0 }],
    ['환불 금액이 문자열', { ...CANCEL_RESULT, refundedAmount: '30000' }],
    ['더 취소할 수 있는 금액이 음수', { ...CANCEL_RESULT, remainingAmount: -1 }],
    ['더 취소할 수 있는 금액이 없음', { ...CANCEL_RESULT, remainingAmount: undefined }],
    ['본문이 없음', null],
  ])('%s이면 모양이 어긋난 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parseOrderCancelResult(data, 12)).toBeNull()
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
