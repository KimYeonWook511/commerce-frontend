import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../store/authStore'
import { NO_ANSWER, answerWith, handleWith, sentRequests, type Answer } from '../test/authServer'
import { loginAnswer, memberIdOf, signIn, signOut } from '../test/member'
import {
  CANCEL_ORDER,
  GET_ORDER_DETAIL,
  GET_ORDER_HISTORY,
  cancelKeys,
  cancelRequests,
  canceledOrderAnswer,
  detailRequests,
  historyRequests,
  orderDetailAnswer,
  orderHistoryAnswer,
} from '../test/orders'
import {
  ORDER_ERROR_CODES,
  OrderError,
  abandonOrder,
  cancelOrder,
  classifyOrderError,
  createOrder,
  getInProgressOrder,
  getOrderDetail,
  getOrderHistory,
  parseAbandonedOrder,
  parseCreatedOrder,
  parseInProgressOrder,
  parseOrderCancelResult,
  parseOrderHistoryDetail,
  parseOrderHistoryPage,
  toCancelFailure,
  type CreateOrderRequest,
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

  it('진행 중인 주문 조회는 서버 오류만 주문의 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.inProgress]).toEqual(['INTERNAL_ERROR'])
  })

  it('기존 주문 포기는 계약 오류 표에서 기존 주문 포기에 오는 코드만 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.abandon].sort()).toEqual(
      [
        'INVALID_REQUEST',
        'ORDER_NOT_FOUND',
        'ORDER_ALREADY_PAID',
        'PAYMENT_RESULT_PENDING',
        'INTERNAL_ERROR',
      ].sort(),
    )
  })

  it('주문 내역 목록은 입력 제약 위반과 서버 오류만 주문의 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.history].sort()).toEqual(['INVALID_REQUEST', 'INTERNAL_ERROR'].sort())
  })

  it('주문 상세는 입력 제약 위반, 없는 주문, 서버 오류만 주문의 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.detail].sort()).toEqual(
      ['INVALID_REQUEST', 'ORDER_NOT_FOUND', 'INTERNAL_ERROR'].sort(),
    )
  })

  it('취소는 취소 계약 오류 표의 코드만 계약 오류로 본다', () => {
    expect([...ORDER_ERROR_CODES.cancel].sort()).toEqual(
      [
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
    'INVALID_REQUEST',
    'ORDER_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_IN_PROGRESS',
    'ORDER_PRODUCT_NOT_ORDERABLE',
    'ORDER_OUT_OF_STOCK',
    'ORDER_AMOUNT_CHANGED',
  ])('주문 생성이 받은 계약의 %s는 그 code의 거절이다', (code) => {
    expect(classifyOrderError('create', new OrderError(code))).toEqual({ kind: 'rejected', code })
  })

  it.each(['INVALID_REQUEST', 'ORDER_NOT_FOUND', 'ORDER_ALREADY_PAID', 'PAYMENT_RESULT_PENDING'])(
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

  it('주문 내역 목록이 받은 INVALID_REQUEST는 그 code의 거절이다', () => {
    expect(classifyOrderError('history', new OrderError('INVALID_REQUEST'))).toEqual({
      kind: 'rejected',
      code: 'INVALID_REQUEST',
    })
  })

  it.each(['INVALID_REQUEST', 'ORDER_NOT_FOUND'])(
    '주문 상세가 받은 계약의 %s는 그 code의 거절이다',
    (code) => {
      expect(classifyOrderError('detail', new OrderError(code))).toEqual({ kind: 'rejected', code })
    },
  )
})

describe('toCancelFailure', () => {
  it.each([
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

describe('서버로 보내는 주문 요청', () => {
  const BUYER = 'buyer@example.com'
  const OTHER = 'other@example.com'
  const BUYER_ID = memberIdOf(BUYER)
  const ORDER_KEY = 'order-key-1'
  const CANCEL_KEY = 'cancel-key-1'
  const REISSUE = '/auth/reissue'
  const CREATE_BODY: CreateOrderRequest = {
    items: [
      { productId: 1, quantity: 2 },
      { productId: 5, quantity: 1 },
    ],
    expectedAmount: 45000,
    orderSource: 'CART',
  }
  const CREATED = { orderId: 7, totalPrice: 45000, status: 'INIT' }
  const ABANDONED = { orderId: 7, status: 'CANCELED' }
  const HISTORY_PAGE = { orders: [HISTORY_ENTRY], nextCursor: 12 }

  type SendOptions = Parameters<typeof abandonOrder>[2]
  const REQUESTS = {
    '주문 생성': {
      method: 'POST',
      path: '/orders',
      status: 201,
      data: CREATED,
      result: CREATED,
      send: (options?: SendOptions): Promise<unknown> => createOrder(BUYER_ID, CREATE_BODY, ORDER_KEY, options),
    },
    '진행 중인 주문 조회': {
      method: 'GET',
      path: '/orders/in-progress',
      status: 200,
      data: { order: IN_PROGRESS_ORDER },
      result: IN_PROGRESS_ORDER,
      send: (): Promise<unknown> => getInProgressOrder(BUYER_ID),
    },
    '기존 주문 포기': {
      method: 'POST',
      path: '/orders/7/abandon',
      status: 200,
      data: ABANDONED,
      result: ABANDONED,
      send: (options?: SendOptions): Promise<unknown> => abandonOrder(BUYER_ID, 7, options),
    },
    '주문 내역 목록 조회': {
      method: 'GET',
      path: '/orders',
      status: 200,
      data: HISTORY_PAGE,
      result: HISTORY_PAGE,
      send: (): Promise<unknown> => getOrderHistory(BUYER_ID, null),
    },
    '주문 상세 조회': {
      method: 'GET',
      path: '/orders/12',
      status: 200,
      data: HISTORY_DETAIL,
      result: HISTORY_DETAIL,
      send: (): Promise<unknown> => getOrderDetail(BUYER_ID, 12),
    },
    '주문 취소': {
      method: 'POST',
      path: '/orders/12/cancel',
      status: 200,
      data: CANCEL_RESULT,
      result: CANCEL_RESULT,
      send: (options?: SendOptions): Promise<unknown> => cancelOrder(BUYER_ID, 12, CANCEL_KEY, options),
    },
  }
  type RequestName = keyof typeof REQUESTS
  const REQUEST_NAMES = Object.keys(REQUESTS) as RequestName[]

  const succeed = (status: number, data: unknown): Answer => ({
    status,
    body: { code: 'SUCCESS', message: '성공', data },
  })
  const successOf = (name: RequestName) => succeed(REQUESTS[name].status, REQUESTS[name].data)
  const fail = (status: number, code: unknown, data: unknown = null): Answer => ({
    status,
    body: { code, message: 'secret-message', data },
  })
  const UNAUTHORIZED = fail(401, 'UNAUTHORIZED')

  const reissueAnswer = (email: string, accessToken: string): Answer => {
    const answer = loginAnswer(email)
    if (answer === NO_ANSWER) throw new Error('로그인 응답이 없습니다')
    const body = answer.body as { data: object }
    return { ...answer, body: { ...body, data: { ...body.data, accessToken } } }
  }
  const REISSUED = reissueAnswer(BUYER, 'reissued-access-token')

  const expireAccessToken = () => useAuthStore.setState({ accessTokenExpiresAt: 0 })

  const sentPaths = () => sentRequests().map(({ url }) => url.replace(import.meta.env.VITE_API_BASE_URL ?? '', ''))

  const errorOf = async (request: Promise<unknown>): Promise<Error> => {
    const error = await request.then(
      () => null,
      (reason: unknown) => reason,
    )
    if (!(error instanceof Error)) throw new Error('오류로 끝나지 않았습니다')
    return error
  }

  /** 정한 답을 차례로 받은 요청의 오류 */
  const errorFrom = (name: RequestName, ...answers: Answer[]) => {
    answerWith(REQUESTS[name].path, ...answers)
    return errorOf(REQUESTS[name].send())
  }

  const ownValues = (error: Error) => JSON.stringify(error, Object.getOwnPropertyNames(error))

  beforeEach(() => {
    localStorage.clear()
    signIn(BUYER)
  })

  afterEach(() => {
    vi.useRealTimers()
    signOut()
  })

  describe('보내고 받는 것', () => {
    it('주문 생성은 상품·수량, 본 금액, 주문 경로와 주문 멱등 키를 싣고 만들어진 주문을 돌려준다', async () => {
      answerWith('/orders', succeed(201, { ...CREATED, extra: '모르는 값' }))

      await expect(createOrder(BUYER_ID, CREATE_BODY, ORDER_KEY)).resolves.toEqual(CREATED)
      expect(sentPaths()).toEqual(['/orders'])
      expect(sentRequests()[0]).toMatchObject({
        method: 'POST',
        headers: { authorization: 'Bearer test-access-token', 'idempotency-key': ORDER_KEY },
      })
      expect(sentRequests()[0].body).toEqual(CREATE_BODY)
    })

    it('진행 중인 주문의 계약 항목만 돌려주고, 확인 중인 결제가 없으면 결제 번호도 없다', async () => {
      answerWith('/orders/in-progress', succeed(200, { order: { ...IN_PROGRESS_ORDER, extra: '모르는 값' } }))
      const order = await getInProgressOrder(BUYER_ID)

      expect(order).toEqual(IN_PROGRESS_ORDER)
      expect(order).not.toHaveProperty('pendingPaymentNumber')
      expect(sentPaths()).toEqual(['/orders/in-progress'])
      expect(sentRequests()[0]).toMatchObject({ method: 'GET', headers: { authorization: 'Bearer test-access-token' } })
    })

    it('결제를 확인 중인 주문이면 확인 중인 결제 번호도 돌려준다', async () => {
      const order = { ...IN_PROGRESS_ORDER, pendingPaymentNumber: 'pay_123456' }
      answerWith('/orders/in-progress', succeed(200, { order }))

      await expect(getInProgressOrder(BUYER_ID)).resolves.toEqual(order)
    })

    it('order가 null이면 진행 중인 주문이 없는 것이다', async () => {
      answerWith('/orders/in-progress', succeed(200, { order: null }))

      await expect(getInProgressOrder(BUYER_ID)).resolves.toBeNull()
    })

    it('포기는 멱등 키와 본문 없이 주문 번호로 보내고 취소된 주문을 돌려준다', async () => {
      answerWith('/orders/7/abandon', succeed(200, ABANDONED))

      await expect(abandonOrder(BUYER_ID, 7)).resolves.toEqual(ABANDONED)
      expect(sentPaths()).toEqual(['/orders/7/abandon'])
      const [request] = sentRequests()
      expect(request).toMatchObject({ method: 'POST', headers: { authorization: 'Bearer test-access-token' } })
      expect(request.body).toBeUndefined()
      expect(Object.keys(request.headers)).not.toContain('idempotency-key')
    })

    it('목록의 처음 조회에는 이어 볼 위치가 없고, 다음 조회는 받은 nextCursor를 그대로 싣는다', async () => {
      const lastPage = { orders: [{ ...HISTORY_ENTRY, orderId: 11 }], nextCursor: null }
      answerWith(GET_ORDER_HISTORY, orderHistoryAnswer(HISTORY_PAGE), orderHistoryAnswer(lastPage))

      const first = await getOrderHistory(BUYER_ID, null)
      expect(first).toEqual(HISTORY_PAGE)
      await expect(getOrderHistory(BUYER_ID, first.nextCursor)).resolves.toEqual(lastPage)

      expect(sentPaths()).toEqual(['/orders', '/orders?cursor=12'])
      expect(historyRequests()).toHaveLength(2)
      for (const request of historyRequests()) {
        expect(request.headers).toMatchObject({ authorization: 'Bearer test-access-token' })
        expect(request.body).toBeUndefined()
      }
    })

    it('이어 볼 위치를 실은 목록 조회는 재발급 뒤에도 같은 위치로 다시 나간다', async () => {
      answerWith(GET_ORDER_HISTORY, UNAUTHORIZED, orderHistoryAnswer(HISTORY_PAGE))
      answerWith(REISSUE, REISSUED)
      await getOrderHistory(BUYER_ID, 12)

      expect(sentPaths()).toEqual(['/orders?cursor=12', REISSUE, '/orders?cursor=12'])
    })

    it('주문 상세는 주문 번호로 조회해 품목을 받은 순서로 돌려준다', async () => {
      answerWith(GET_ORDER_DETAIL, orderDetailAnswer(HISTORY_DETAIL))

      await expect(getOrderDetail(BUYER_ID, 12)).resolves.toEqual(HISTORY_DETAIL)
      expect(sentPaths()).toEqual(['/orders/12'])
      expect(detailRequests()).toHaveLength(1)
      expect(detailRequests()[0].headers).toMatchObject({ authorization: 'Bearer test-access-token' })
      expect(detailRequests()[0].body).toBeUndefined()
    })

    it('목록과 주문 상세에 결제 번호나 결제 시도가 실려 와도 넘기지 않는다', async () => {
      const extra = { paymentNumber: 'pay_123456', payments: [{ paymentNumber: 'pay_123456', status: 'PAID' }] }
      const items = HISTORY_DETAIL.items.map((item) => ({ ...item, ...extra }))
      answerWith(
        GET_ORDER_HISTORY,
        orderHistoryAnswer({ ...HISTORY_PAGE, ...extra, orders: [{ ...HISTORY_ENTRY, ...extra }] }),
      )
      answerWith(GET_ORDER_DETAIL, orderDetailAnswer({ ...HISTORY_DETAIL, ...extra, items }))

      await expect(getOrderHistory(BUYER_ID, null)).resolves.toEqual(HISTORY_PAGE)
      await expect(getOrderDetail(BUYER_ID, 12)).resolves.toEqual(HISTORY_DETAIL)
    })

    it.each([
      ['전부 취소되고 환불이 진행 중인', CANCEL_RESULT],
      [
        '더 취소할 금액이 남고 환불이 완료된',
        { ...CANCEL_RESULT, status: 'PAID', refundStatus: 'SUCCEEDED', remainingAmount: 15000 },
      ],
    ])('취소는 본문 없이 취소 멱등 키를 싣고, %s 결과의 계약 항목만 돌려준다', async (_, result) => {
      answerWith(CANCEL_ORDER, canceledOrderAnswer({ ...result, extra: '모르는 값' }))

      await expect(cancelOrder(BUYER_ID, 12, CANCEL_KEY)).resolves.toEqual(result)
      expect(sentPaths()).toEqual(['/orders/12/cancel'])
      expect(cancelRequests()).toHaveLength(1)
      expect(cancelRequests()[0].headers).toMatchObject({ authorization: 'Bearer test-access-token' })
      expect(cancelRequests()[0].body).toBeUndefined()
      expect(cancelKeys()).toEqual([CANCEL_KEY])
    })

    it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
      '주문 번호가 %s이면 주문 상세 조회를 보내지 않고 잘못된 요청의 거절로 끝난다',
      async (orderId) => {
        const error = await errorOf(getOrderDetail(BUYER_ID, orderId))

        expect(error).toBeInstanceOf(OrderError)
        expect(classifyOrderError('detail', error)).toEqual({ kind: 'rejected', code: 'INVALID_REQUEST' })
        expect(sentRequests()).toHaveLength(0)
      },
    )
  })

  describe('로그인이 필요하다는 응답', () => {
    it.each(REQUEST_NAMES)('%s은 재발급 뒤 같은 내용으로 한 번만 다시 나간다', async (name) => {
      const { path, result, send } = REQUESTS[name]
      answerWith(path, UNAUTHORIZED, successOf(name))
      answerWith(REISSUE, REISSUED)

      await expect(send()).resolves.toEqual(result)
      expect(sentPaths()).toEqual([path, REISSUE, path])
      const [first, , second] = sentRequests()
      expect(second).toEqual({
        ...first,
        headers: { ...first.headers, authorization: 'Bearer reissued-access-token' },
      })
    })

    it('다시 나간 주문 생성은 처음과 같은 상품·금액·주문 경로와 주문 멱등 키를 싣는다', async () => {
      answerWith('/orders', UNAUTHORIZED, succeed(201, CREATED))
      answerWith(REISSUE, REISSUED)
      await createOrder(BUYER_ID, CREATE_BODY, ORDER_KEY)

      const resent = sentRequests()[2]
      expect(resent.body).toEqual(CREATE_BODY)
      expect(resent.headers['idempotency-key']).toBe(ORDER_KEY)
    })

    it('다시 나간 취소도 본문 없이 처음과 같은 취소 멱등 키를 싣는다', async () => {
      answerWith(CANCEL_ORDER, UNAUTHORIZED, canceledOrderAnswer(CANCEL_RESULT))
      answerWith(REISSUE, REISSUED)
      await cancelOrder(BUYER_ID, 12, CANCEL_KEY)

      expect(cancelKeys()).toEqual([CANCEL_KEY, CANCEL_KEY])
      expect(cancelRequests().map(({ body }) => body)).toEqual([undefined, undefined])
    })

    it.each(REQUEST_NAMES)('%s은 다시 보낸 것도 거부되면 더 보내지 않고 로그인을 확인하지 못한 것으로 끝난다', async (name) => {
      const { path } = REQUESTS[name]
      answerWith(REISSUE, REISSUED)

      expect(await errorFrom(name, UNAUTHORIZED, UNAUTHORIZED)).toMatchObject({
        name: 'LoginError',
        reason: 'unavailable',
      })
      expect(sentPaths()).toEqual([path, REISSUE, path])
    })

    it.each(REQUEST_NAMES)('%s은 재발급이 거부되면 로그인이 끝났다는 오류를 그대로 던진다', async (name) => {
      vi.useFakeTimers()
      const rejected = fail(401, 'REFRESH_TOKEN_REJECTED')
      answerWith(REISSUE, rejected, rejected, rejected)
      const error = errorFrom(name, UNAUTHORIZED)
      await vi.advanceTimersByTimeAsync(10_000)

      expect(await error).toMatchObject({ name: 'LoginError', reason: 'ended' })
      expect(sentPaths()).toEqual([REQUESTS[name].path, REISSUE, REISSUE, REISSUE])
    })
  })

  describe('회원이 바뀌거나 화면이 사라짐', () => {
    it.each(REQUEST_NAMES)('%s은 보내기 전에 다른 회원으로 바뀌었으면 나가지 않는다', async (name) => {
      signIn(OTHER)

      expect(await errorOf(REQUESTS[name].send())).toMatchObject({ name: 'LoginError', reason: 'changed' })
      expect(sentRequests()).toHaveLength(0)
    })

    it.each(REQUEST_NAMES)('%s은 첫 전송 전의 재발급을 기다리는 동안 다른 회원으로 바뀌면 나가지 않는다', async (name) => {
      expireAccessToken()
      handleWith(REISSUE, async () => {
        signIn(OTHER)
        return REISSUED
      })

      expect(await errorOf(REQUESTS[name].send())).toMatchObject({ name: 'LoginError', reason: 'changed' })
      expect(sentPaths()).toEqual([REISSUE])
    })

    it.each(REQUEST_NAMES)('%s은 거부된 뒤의 재발급을 기다리는 동안 다른 회원으로 바뀌면 다시 나가지 않는다', async (name) => {
      handleWith(REISSUE, async () => {
        signIn(OTHER)
        return REISSUED
      })

      expect(await errorFrom(name, UNAUTHORIZED)).toMatchObject({ name: 'LoginError', reason: 'changed' })
      expect(sentPaths()).toEqual([REQUESTS[name].path, REISSUE])
    })

    const SCREEN_REQUESTS = ['주문 생성', '기존 주문 포기', '주문 취소'] as const

    /** 재발급의 답이 오는 동안 화면이 사라진다. */
    const leaveDuringReissue = () => {
      let isOpen = true
      handleWith(REISSUE, async () => {
        isOpen = false
        return REISSUED
      })
      return () => isOpen
    }

    it.each(SCREEN_REQUESTS)('%s은 첫 전송 전의 재발급을 기다리는 동안 화면이 사라지면 나가지 않는다', async (name) => {
      expireAccessToken()
      const isWanted = leaveDuringReissue()

      expect(await errorOf(REQUESTS[name].send({ isWanted }))).toMatchObject({ name: 'RequestAbandonedError' })
      expect(sentPaths()).toEqual([REISSUE])
    })

    it.each(SCREEN_REQUESTS)('%s은 거부된 뒤의 재발급을 기다리는 동안 화면이 사라지면 다시 나가지 않는다', async (name) => {
      const { path, send } = REQUESTS[name]
      answerWith(path, UNAUTHORIZED)
      const isWanted = leaveDuringReissue()

      expect(await errorOf(send({ isWanted }))).toMatchObject({ name: 'RequestAbandonedError' })
      expect(sentPaths()).toEqual([path, REISSUE])
    })
  })

  describe('응답을 받지 못함', () => {
    it.each(REQUEST_NAMES)('%s은 10초 동안 응답이 없으면 응답을 받지 못한 것으로 끝난다', async (name) => {
      vi.useFakeTimers()
      const settled = vi.fn()
      const error = errorFrom(name, NO_ANSWER)
      void error.then(settled)

      await vi.advanceTimersByTimeAsync(9_999)
      expect(settled).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      expect(await error).toMatchObject({ name: 'NoResponseError' })
      expect(sentRequests()).toHaveLength(1)
    })

    it.each([
      ['본문이 없는 503', { status: 503 }],
      ['본문이 없는 401', { status: 401 }],
      ['본문이 HTML인 502', { status: 502, body: '<!doctype html>' }],
      ['code가 없는 500', { status: 500, body: { message: '실패' } }],
      ['code가 빈 문자열인 400', fail(400, '')],
      ['code가 문자열이 아닌 400', fail(400, 400)],
    ] satisfies [string, Answer][])('%s을 받으면 모든 요청이 응답을 받지 못한 것이다', async (_, answer) => {
      for (const name of REQUEST_NAMES) {
        expect(await errorFrom(name, answer)).toMatchObject({ name: 'NoResponseError' })
      }
    })
  })

  describe('code가 있는 오류 응답', () => {
    it.each([
      ['주문 생성', 'create', 409, 'ORDER_OUT_OF_STOCK', { kind: 'rejected', code: 'ORDER_OUT_OF_STOCK' }],
      ['주문 생성', 'create', 500, 'INTERNAL_ERROR', { kind: 'retryable' }],
      ['주문 생성', 'create', 404, 'ORDER_NOT_FOUND', { kind: 'other' }],
      ['주문 생성', 'create', 400, 'SOMETHING_NEW', { kind: 'other' }],
      ['진행 중인 주문 조회', 'inProgress', 500, 'INTERNAL_ERROR', { kind: 'retryable' }],
      ['진행 중인 주문 조회', 'inProgress', 400, 'INVALID_REQUEST', { kind: 'other' }],
      ['기존 주문 포기', 'abandon', 409, 'ORDER_ALREADY_PAID', { kind: 'rejected', code: 'ORDER_ALREADY_PAID' }],
      ['기존 주문 포기', 'abandon', 500, 'INTERNAL_ERROR', { kind: 'retryable' }],
      ['기존 주문 포기', 'abandon', 409, 'SOMETHING_NEW', { kind: 'other' }],
      ['주문 내역 목록 조회', 'history', 400, 'INVALID_REQUEST', { kind: 'rejected', code: 'INVALID_REQUEST' }],
      ['주문 내역 목록 조회', 'history', 500, 'INTERNAL_ERROR', { kind: 'retryable' }],
      ['주문 내역 목록 조회', 'history', 404, 'ORDER_NOT_FOUND', { kind: 'other' }],
      ['주문 내역 목록 조회', 'history', 400, 'SOMETHING_NEW', { kind: 'other' }],
      ['주문 상세 조회', 'detail', 400, 'INVALID_REQUEST', { kind: 'rejected', code: 'INVALID_REQUEST' }],
      ['주문 상세 조회', 'detail', 404, 'ORDER_NOT_FOUND', { kind: 'rejected', code: 'ORDER_NOT_FOUND' }],
      ['주문 상세 조회', 'detail', 500, 'INTERNAL_ERROR', { kind: 'retryable' }],
      ['주문 상세 조회', 'detail', 409, 'SOMETHING_NEW', { kind: 'other' }],
      ['주문 취소', 'cancel', 403, 'FORBIDDEN', { kind: 'rejected', code: 'FORBIDDEN' }],
      ['주문 취소', 'cancel', 400, 'INVALID_REQUEST', { kind: 'rejected', code: 'INVALID_REQUEST' }],
      ['주문 취소', 'cancel', 404, 'ORDER_NOT_FOUND', { kind: 'rejected', code: 'ORDER_NOT_FOUND' }],
      ['주문 취소', 'cancel', 409, 'CANCEL_IDEMPOTENCY_KEY_CONFLICT', { kind: 'rejected', code: 'CANCEL_IDEMPOTENCY_KEY_CONFLICT' }],
      ['주문 취소', 'cancel', 409, 'ORDER_NOT_CANCELLABLE', { kind: 'rejected', code: 'ORDER_NOT_CANCELLABLE' }],
      ['주문 취소', 'cancel', 400, 'CANCEL_ITEMS_INVALID', { kind: 'rejected', code: 'CANCEL_ITEMS_INVALID' }],
      ['주문 취소', 'cancel', 409, 'CANCEL_QUANTITY_EXCEEDED', { kind: 'rejected', code: 'CANCEL_QUANTITY_EXCEEDED' }],
      ['주문 취소', 'cancel', 404, 'REFUND_NOT_FOUND', { kind: 'rejected', code: 'REFUND_NOT_FOUND' }],
      ['주문 취소', 'cancel', 409, 'REFUND_NOT_RETRYABLE', { kind: 'rejected', code: 'REFUND_NOT_RETRYABLE' }],
      ['주문 취소', 'cancel', 500, 'INTERNAL_ERROR', { kind: 'retryable' }],
      ['주문 취소', 'cancel', 409, 'ORDER_ALREADY_PAID', { kind: 'other' }],
      ['주문 취소', 'cancel', 400, 'SOMETHING_NEW', { kind: 'other' }],
    ] as const)('%s(%s)이 %i %s를 받으면 그 code의 오류를 던지고 정한 대로 나눈다', async (name, request, status, code, failure) => {
      const error = await errorFrom(name, fail(status, code))

      expect(error).toBeInstanceOf(OrderError)
      expect(error).toMatchObject({ code })
      expect(classifyOrderError(request, error)).toEqual(failure)
      expect(sentRequests()).toHaveLength(1)
    })
  })

  describe('응답 검사', () => {
    it.each(REQUEST_NAMES)('%s은 정한 상태, code SUCCESS, data가 모두 맞을 때만 받아들인다', async (name) => {
      const { status, data } = REQUESTS[name]
      const answers: Answer[] = [
        succeed(status === 201 ? 200 : 201, data),
        { status, body: { code: 'OK', message: '성공', data } },
        { status, body: { data } },
        { status, body: { code: 'SUCCESS', message: '성공' } },
        { status, body: '<!doctype html>' },
        { status },
        succeed(status, null),
        succeed(status, [data]),
      ]
      for (const answer of answers) {
        expect(await errorFrom(name, answer)).toMatchObject({ name: 'MalformedResponseError' })
      }
    })

    const [ITEM] = IN_PROGRESS_ORDER.items
    const inProgress = (change: object) => ({ order: { ...IN_PROGRESS_ORDER, ...change } })

    it.each([
      ['주문 생성', '주문 번호가 0', { ...CREATED, orderId: 0 }],
      ['주문 생성', '주문 금액이 문자열', { ...CREATED, totalPrice: '45000' }],
      ['주문 생성', '계약에 없는 상태', { ...CREATED, status: 'READY' }],
      ['진행 중인 주문 조회', 'order가 없음', {}],
      ['진행 중인 주문 조회', '주문 번호가 음수', inProgress({ orderId: -7 })],
      ['진행 중인 주문 조회', '주문 금액이 정수가 아님', inProgress({ totalPrice: 1.5 })],
      ['진행 중인 주문 조회', '계약에 없는 주문 경로', inProgress({ orderSource: 'REORDER' })],
      ['진행 중인 주문 조회', '확인 중인 결제 번호가 빈 문자열', inProgress({ pendingPaymentNumber: '' })],
      ['진행 중인 주문 조회', '확인 중인 결제 번호가 null', inProgress({ pendingPaymentNumber: null })],
      ['진행 중인 주문 조회', '품목이 비어 있음', inProgress({ items: [] })],
      ['진행 중인 주문 조회', '상품 번호가 0', inProgress({ items: [{ ...ITEM, productId: 0 }] })],
      ['진행 중인 주문 조회', '단가가 문자열', inProgress({ items: [{ ...ITEM, unitPrice: '15000' }] })],
      ['진행 중인 주문 조회', '수량이 0', inProgress({ items: [{ ...ITEM, quantity: 0 }] })],
      ['기존 주문 포기', '요청한 것과 다른 주문 번호', { ...ABANDONED, orderId: 8 }],
      ['기존 주문 포기', 'CANCELED가 아닌 상태', { ...ABANDONED, status: 'INIT' }],
      ['주문 내역 목록 조회', '계약에 없는 구분', { ...HISTORY_PAGE, orders: [{ ...HISTORY_ENTRY, historyStatus: 'INIT' }] }],
      ['주문 내역 목록 조회', '정확히 나타낼 수 없는 이어 볼 위치', { ...HISTORY_PAGE, nextCursor: Number.MAX_SAFE_INTEGER + 1 }],
      ['주문 상세 조회', '요청한 것과 다른 주문 번호', { ...HISTORY_DETAIL, orderId: 13 }],
      ['주문 상세 조회', '계약에 없는 환불 상태', { ...HISTORY_DETAIL, cancelRefund: { amount: 15000, status: 'FAILED' } }],
      ['주문 취소', '요청한 것과 다른 주문 번호', { ...CANCEL_RESULT, orderId: 13 }],
      ['주문 취소', '계약에 없는 주문 상태', { ...CANCEL_RESULT, status: 'REFUNDED' }],
      ['주문 취소', '계약에 없는 환불 상태', { ...CANCEL_RESULT, refundStatus: 'FAILED' }],
      ['주문 취소', '환불 금액이 0', { ...CANCEL_RESULT, refundedAmount: 0 }],
      ['주문 취소', '환불 금액이 문자열', { ...CANCEL_RESULT, refundedAmount: '30000' }],
      ['주문 취소', '더 취소할 수 있는 금액이 음수', { ...CANCEL_RESULT, remainingAmount: -1 }],
      ['주문 취소', '더 취소할 수 있는 금액이 정수가 아님', { ...CANCEL_RESULT, remainingAmount: 0.5 }],
    ] as const)('%s의 응답이 %s이면 받아들이지 않는다', async (name, _, data) => {
      expect(await errorFrom(name, succeed(REQUESTS[name].status, data))).toMatchObject({
        name: 'MalformedResponseError',
      })
    })
  })

  describe('오류에 남는 것', () => {
    it.each([
      ['로그인이 필요하다는 응답', [UNAUTHORIZED, UNAUTHORIZED]],
      ['계약의 거절', [fail(400, 'INVALID_REQUEST', { email: BUYER })]],
      ['계약에 없는 code', [fail(400, 'SOMETHING_NEW', { email: BUYER })]],
      ['code가 없는 오류 응답', [{ status: 502, body: 'secret-body' }]],
      ['모양이 어긋난 성공 응답', [succeed(200, { orderId: 'secret-id', status: 'secret-status' })]],
    ] satisfies [string, Answer[]][])('%s의 오류에 토큰·이메일·멱등 키·받은 값이 없고 원래 오류도 달지 않는다', async (_, answers) => {
      for (const name of REQUEST_NAMES) {
        answerWith(REISSUE, REISSUED)
        const error = await errorFrom(name, ...answers)

        expect(ownValues(error)).not.toMatch(/access-token|Bearer|buyer@example\.com|order-key|cancel-key|secret/)
        expect(error.cause).toBeUndefined()
      }
    })

    it.each(REQUEST_NAMES)('%s이 받은 계약에 없는 code는 메시지와 stack에 없다', async (name) => {
      const error = await errorFrom(name, fail(400, 'SOMETHING_NEW'))

      expect(error).toMatchObject({ code: 'SOMETHING_NEW' })
      expect(error.message).not.toContain('SOMETHING_NEW')
      expect(error.stack).not.toContain('SOMETHING_NEW')
    })
  })
})
