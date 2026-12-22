import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type PaymentsMock = typeof import('./payments')
type OrdersMock = typeof import('./orders')
type ProductsMock = typeof import('./products')
type CartMock = typeof import('./cart')
type PaymentsApi = typeof import('../api/payments')
type OrdersApi = typeof import('../api/orders')
type MockApprovalCaseId = Parameters<PaymentsMock['createMockPaymentKey']>[0]
type MockPendingOutcome = Parameters<PaymentsMock['createMockPaymentKey']>[1]

let payments: PaymentsMock
let orders: OrdersMock
let products: ProductsMock
let carts: CartMock
let api: PaymentsApi
let orderApi: OrdersApi
let keySeq = 0

// mock 상태는 모듈에 있어 테스트마다 모듈을 새로 읽는다
beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  payments = await import('./payments')
  orders = await import('./orders')
  products = await import('./products')
  carts = await import('./cart')
  api = await import('../api/payments')
  orderApi = await import('../api/orders')
})

afterEach(() => {
  vi.useRealTimers()
})

const newIdempotencyKey = () => `idem-${++keySeq}`

const BUYER = 'buyer@example.com'

/** 지금 가격의 합계를 본 금액으로 실어 바로 주문한다. */
function createOrder(productId: number, quantity: number) {
  const expectedAmount = (products.findMockProduct(productId)?.price ?? 0) * quantity
  return orders.createMockOrder(
    BUYER,
    { items: [{ productId, quantity }], expectedAmount, orderSource: 'DIRECT' },
    `order-${++keySeq}`,
  )
}

async function startOrder() {
  const { orderId } = await createOrder(1, 2)
  const start = await payments.startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, newIdempotencyKey())
  return { orderId, paymentNumber: start.paymentNumber, amount: start.amount, start }
}

function approve(
  paymentNumber: string,
  amount: number,
  caseId: MockApprovalCaseId,
  pendingOutcome?: MockPendingOutcome,
) {
  const paymentKey = payments.createMockPaymentKey(caseId, pendingOutcome)
  return { paymentKey, request: payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount }) }
}

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(api.PaymentError)
  expect((error as InstanceType<PaymentsApi['PaymentError']>).code).toBe(code)
}

async function expectResponseLost(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(Error)
  expect(error).not.toBeInstanceOf(api.PaymentError)
}

async function historyOf(orderId: number) {
  const { orders: list } = await orders.getMockOrderHistory(BUYER)
  return list.find((o) => o.orderId === orderId)
}

async function startAgain(orderId: number) {
  return payments.startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, newIdempotencyKey())
}

describe('결제창에서 고를 경우', () => {
  it('완료, 실패 둘, 받아들이지 않음, 확인 중, 결제사 장애, 응답 끊김, 닿지 않음, 늦게 처리됨, 인증 실패, 닫기, 주문 만료, 다른 곳에서 다시 시작을 고를 수 있다', () => {
    expect(payments.MOCK_CHECKOUT_CASES.map((c) => c.id)).toEqual([
      'SUCCEEDED',
      'FAILED_WITH_REASON',
      'FAILED_WITHOUT_REASON',
      'REJECTED',
      'PENDING',
      'PG_UNAVAILABLE',
      'RESPONSE_LOST',
      'REQUEST_LOST',
      'LATE',
      'AUTH_FAILED',
      'CLOSED',
      'ORDER_EXPIRED',
      'RESTARTED_ELSEWHERE',
    ])
    expect(payments.MOCK_PENDING_OUTCOMES.map((o) => o.id)).toEqual(['SUCCEEDED', 'FAILED', 'REJECTED', 'UNSETTLED'])
  })

  it('확인 중과 함께 고르는 결과는 확정되는 것에만 10초를 적고 확정되지 않음에는 시간을 적지 않는다', () => {
    expect(payments.MOCK_PENDING_OUTCOMES.map((o) => o.label)).toEqual([
      '10초 뒤 완료',
      '10초 뒤 실패',
      '10초 뒤 받아들이지 않음',
      '확정되지 않음',
    ])
    expect(payments.MOCK_PENDING_MS).toBe(10_000)
  })

  it('결제 키는 승인 요청마다 다르고 계약의 길이 안이다', () => {
    const a = payments.createMockPaymentKey('SUCCEEDED')
    const b = payments.createMockPaymentKey('SUCCEEDED')
    expect(a).not.toBe(b)
    expect(a.length).toBeLessThanOrEqual(200)
  })
})

describe('결제 시작', () => {
  it('결제 전인 주문에 결제 번호와 주문 금액을 돌려주고 진행 중인 주문은 확인 중인 결제 번호 없이 보인다', async () => {
    const { orderId, start } = await startOrder()

    expect(start).toMatchObject({ status: 'READY', amount: 58000 })
    expect(start.paymentNumber).toMatch(/^[A-Za-z0-9_=-]{6,64}$/)
    expect(await orders.getMockInProgressOrder(BUYER)).toEqual({
      orderId,
      totalPrice: 58000,
      orderSource: 'DIRECT',
      items: [{ productId: 1, productName: '오버핏 코튼 티셔츠', unitPrice: 29000, quantity: 2 }],
    })
  })

  it('같은 결제 멱등 키로 다시 보내면 같은 시도를 지금 상태와 함께 돌려주고, 다른 주문을 실으면 거부한다', async () => {
    const { orderId } = await createOrder(1, 1)
    const key = newIdempotencyKey()
    const first = await payments.startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, key)
    const again = await payments.startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, key)
    expect(again).toEqual(first)

    orders.expireMockOrder(orders.findMockOrder(BUYER, orderId)!)
    const other = await createOrder(2, 1)
    await expectCode(
      payments.startMockPayment(BUYER, { orderId: other.orderId, provider: 'TOSSPAYMENTS' }, key),
      'PAYMENT_IDEMPOTENCY_KEY_CONFLICT',
    )
  })

  it('결제 대기인 시도가 있는 주문에 새 결제 시작을 보내면 앞 시도는 중단이 된다', async () => {
    const { orderId, paymentNumber } = await startOrder()
    const next = await startAgain(orderId)

    expect(next.paymentNumber).not.toBe(paymentNumber)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'EXPIRED' })
  })

  it('없는 주문은 찾을 수 없고, 없는 결제 번호는 결제를 찾을 수 없다', async () => {
    await expectCode(startAgain(9999), 'ORDER_NOT_FOUND')
    await expectCode(payments.getMockPayment(BUYER, 'pay_none'), 'PAYMENT_NOT_FOUND')
  })
})

describe('고른 경우마다 끝난 뒤의 상태', () => {
  it('완료: 승인 요청과 조회가 완료이고 주문은 결제 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    expect(await approve(paymentNumber, amount, 'SUCCEEDED').request).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'PAID', rejectedRefund: null })
    await expectCode(startAgain(orderId), 'ORDER_ALREADY_PAID')
  })

  it('완료된 시도에 승인 요청을 다시 보내면 완료를 돌려준다', async () => {
    const { paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'SUCCEEDED')
    await request

    expect(await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'SUCCEEDED',
    })
  })

  it('실패(사유 있음): 거절 사유와 함께 실패이고 주문은 결제 전으로 남아 다시 결제할 수 있다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    expect(await approve(paymentNumber, amount, 'FAILED_WITH_REASON').request).toEqual({
      paymentNumber,
      status: 'FAILED',
      failureReason: payments.MOCK_FAILURE_REASON,
    })
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toMatchObject({ status: 'FAILED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect((await orders.getMockInProgressOrder(BUYER))?.pendingPaymentNumber).toBeUndefined()
    expect(await historyOf(orderId)).toBeUndefined()
    expect(await startAgain(orderId)).toMatchObject({ status: 'READY' })
  })

  it('실패(사유 없음): 거절 사유 없이 실패다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    expect(await approve(paymentNumber, amount, 'FAILED_WITHOUT_REASON').request).toEqual({
      paymentNumber,
      status: 'FAILED',
    })
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'FAILED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
  })

  it('받아들이지 않음: 결제 금액 전부를 돌려줄 금액으로 받고 그 금액의 환불이 열리며 주문은 결제 전이다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    expect(await approve(paymentNumber, amount, 'REJECTED').request).toEqual({
      paymentNumber,
      status: 'REJECTED',
      refundAmount: amount,
    })
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'REJECTED', refundAmount: amount })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect(await historyOf(orderId)).toMatchObject({
      historyStatus: 'REJECTED',
      rejectedRefund: { amount, status: 'PENDING' },
    })
    expect(await startAgain(orderId)).toMatchObject({ status: 'READY' })
  })

  it.each([
    ['SUCCEEDED', { status: 'SUCCEEDED' }, null],
    ['FAILED', { status: 'FAILED', failureReason: '카드사에서 승인을 거절했습니다.' }, 'INIT'],
    ['REJECTED', { status: 'REJECTED', refundAmount: 58000 }, 'INIT'],
  ] as const)('확인 중(%s로 확정): 10초 동안 확인 중이고 그 뒤 함께 고른 결과가 된다', async (outcome, settled, orderAfter) => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'PENDING', outcome)

    expect(await request).toEqual({ paymentNumber, status: 'PENDING' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId, pendingPaymentNumber: paymentNumber })
    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'PENDING' })
    await expectCode(startAgain(orderId), 'PAYMENT_RESULT_PENDING')

    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS - 1)
    expect(await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'PENDING',
    })
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'PENDING' })

    await vi.advanceTimersByTimeAsync(1)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, ...settled })
    const inProgress = await orders.getMockInProgressOrder(BUYER)
    if (orderAfter === null) {
      expect(inProgress).toBeNull()
      expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'PAID' })
    } else {
      expect(inProgress).toMatchObject({ orderId })
      expect(inProgress?.pendingPaymentNumber).toBeUndefined()
    }
  })

  it('결제사 장애: 처음은 결제사 장애로 거부되고 시도는 결제 대기 그대로이며, 다시 보내면 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'PG_UNAVAILABLE')

    await expectCode(request, 'PAYMENT_PG_UNAVAILABLE')
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'READY' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })

    expect(await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'SUCCEEDED',
    })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'PAID' })
  })

  it('응답 끊김: 응답을 잃지만 서버에서는 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    await expectResponseLost(approve(paymentNumber, amount, 'RESPONSE_LOST').request)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'PAID' })
  })

  it('승인 요청이 서버에 닿지 않음: 처음은 응답을 잃고 결제 대기 그대로이며, 다시 보내면 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'REQUEST_LOST')

    await expectResponseLost(request)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'READY' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })

    expect(await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'SUCCEEDED',
    })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
  })

  it('늦게 처리됨: 응답을 잃고 결제 대기였다가 5초 뒤 확인 중, 그 5초 뒤 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    await expectResponseLost(approve(paymentNumber, amount, 'LATE').request)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'READY' })

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'PENDING' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId, pendingPaymentNumber: paymentNumber })

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'PAID' })
  })

  it('늦게 처리됨: 5초 안에 다시 보내면 그 요청이 먼저 처리돼 완료이고, 늦게 닿은 앞 요청은 아무것도 바꾸지 않는다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'LATE')
    await expectResponseLost(request)

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS - 1)
    expect(await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'SUCCEEDED',
    })

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS * 2)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'PAID' })
  })

  it('늦게 처리됨: 확인 중이 된 뒤 완료 전에 다시 보내면 확인 중을 받는다', async () => {
    const { paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'LATE')
    await expectResponseLost(request)

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS + 1)
    expect(await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'PENDING',
    })

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
  })

  it('늦게 처리됨: 그 사이 새 결제를 시작하면 앞 시도는 중단으로 남는다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    await expectResponseLost(approve(paymentNumber, amount, 'LATE').request)

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS - 1)
    const next = await startAgain(orderId)

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS * 2)
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'EXPIRED' })
    expect(await payments.getMockPayment(BUYER, next.paymentNumber)).toEqual({
      paymentNumber: next.paymentNumber,
      status: 'READY',
    })
    const inProgress = await orders.getMockInProgressOrder(BUYER)
    expect(inProgress).toMatchObject({ orderId })
    expect(inProgress?.pendingPaymentNumber).toBeUndefined()
  })

  it('인증 실패·닫기: 승인 요청을 보내지 않으므로 결제 대기 그대로이고 주문은 결제 전이다', async () => {
    const { orderId, paymentNumber } = await startOrder()

    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'READY' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect(await historyOf(orderId)).toBeUndefined()
  })

  it('주문 만료: 더 결제할 수 없다는 거부를 받고 시도는 중단, 주문은 결제할 수 없는 주문이다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'ORDER_EXPIRED')

    await expectCode(request, 'ORDER_NOT_PAYABLE')
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'EXPIRED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toBeUndefined()
    await expectCode(payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount }), 'ORDER_NOT_PAYABLE')
    await expectCode(startAgain(orderId), 'ORDER_NOT_PAYABLE')
  })

  it('다른 곳에서 결제를 다시 시작함: 끝난 결제라는 거부를 받고 시도는 중단, 같은 주문에 결제 대기인 새 시도가 생긴다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'RESTARTED_ELSEWHERE')

    await expectCode(request, 'PAYMENT_ATTEMPT_CLOSED')
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'EXPIRED' })
    const attempts = orders.findMockOrder(BUYER, orderId)?.attempts.map((a) => a.payment) ?? []
    expect(attempts).toHaveLength(2)
    expect(attempts[0]).toEqual({ paymentNumber, status: 'EXPIRED' })
    expect(attempts[1]).toMatchObject({ status: 'READY' })

    await expectCode(payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount }), 'PAYMENT_ATTEMPT_CLOSED')
    expect(orders.findMockOrder(BUYER, orderId)?.attempts).toHaveLength(2)
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect(await historyOf(orderId)).toBeUndefined()
  })
})

describe('승인 요청을 받을 때의 순서', () => {
  it('결제창 금액이 주문 금액과 다르면 실패로 끝낸다', async () => {
    const { paymentNumber, amount } = await startOrder()

    expect(await approve(paymentNumber, amount + 1, 'SUCCEEDED').request).toEqual({ paymentNumber, status: 'FAILED' })
  })

  it('없는 결제 번호는 결제를 찾을 수 없다', async () => {
    await expectCode(approve('pay_none', 1000, 'SUCCEEDED').request, 'PAYMENT_NOT_FOUND')
  })

  it('결제 키나 결제창 금액이 입력 제약을 어기면 요청을 처리할 수 없다', async () => {
    const { paymentNumber, amount } = await startOrder()

    await expectCode(payments.approveMockPayment(BUYER, paymentNumber, { paymentKey: '', amount }), 'INVALID_REQUEST')
    await expectCode(
      payments.approveMockPayment(BUYER, paymentNumber, { paymentKey: payments.createMockPaymentKey('SUCCEEDED'), amount: 0 }),
      'INVALID_REQUEST',
    )
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'READY' })
  })
})

describe('주문 내역', () => {
  it('처음 있는 주문은 늦게 만든 것부터 결제 불성립, 전부 취소, 결제 완료 셋이다', async () => {
    const { orders: list } = await orders.getMockOrderHistory(BUYER)

    expect(list.map((o) => [o.orderId, o.historyStatus])).toEqual([
      [5, 'REJECTED'],
      [4, 'CANCELED'],
      [3, 'PAID'],
      [2, 'PAID'],
      [1, 'PAID'],
    ])
  })

  it('결제 완료된 주문을 취소하면 전부 취소로 보인다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    await approve(paymentNumber, amount, 'SUCCEEDED').request
    await orders.cancelMockOrder(BUYER, orderId, newIdempotencyKey())

    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'CANCELED' })
  })

  it('확인 중이던 시도가 받아들이지 않음으로 확정되면 그 결제 금액의 환불이 열리고 10초 뒤 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    await approve(paymentNumber, amount, 'PENDING', 'REJECTED').request

    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS)
    expect(await historyOf(orderId)).toMatchObject({
      historyStatus: 'REJECTED',
      rejectedRefund: { amount, status: 'PENDING' },
    })

    await vi.advanceTimersByTimeAsync(orders.MOCK_REFUND_MS)
    expect(await historyOf(orderId)).toMatchObject({ rejectedRefund: { amount, status: 'SUCCEEDED' } })
    expect(orders.findMockOrder(BUYER, orderId)?.attempts[0].refunds).toHaveLength(1)
  })
})

const ONE_MINUTE = 60_000
const OTHER_BUYER = 'other@example.com'

const stockOf = (productId: number) => products.findMockProduct(productId)?.stockQuantity

/** 주문 상태는 같은 주문 멱등 키와 같은 내용으로 다시 보낸 주문 생성의 응답으로 본다. */
async function placeOrder(productId = 1, quantity = 2, email = BUYER) {
  const body = {
    items: [{ productId, quantity }],
    expectedAmount: (products.findMockProduct(productId)?.price ?? 0) * quantity,
    orderSource: 'DIRECT' as const,
  }
  const key = `order-${++keySeq}`
  const created = await orders.createMockOrder(email, body, key)
  return { ...created, statusNow: async () => (await orders.createMockOrder(email, body, key)).status }
}

const startFor = (orderId: number, email = BUYER) =>
  payments.startMockPayment(email, { orderId, provider: 'TOSSPAYMENTS' }, newIdempotencyKey())

const approveAs = (email: string, paymentNumber: string, amount: number, caseId: MockApprovalCaseId) =>
  payments.approveMockPayment(email, paymentNumber, { paymentKey: payments.createMockPaymentKey(caseId), amount })

describe('주문 뒤 상품이 바뀌어도', () => {
  it('가격이 바뀌어도 결제 시작의 결제 금액은 처음 주문 금액이다', async () => {
    const { orderId, totalPrice } = await placeOrder(1, 2)
    products.changeMockProduct(1, { price: 35000 })

    expect(await startFor(orderId)).toMatchObject({ amount: totalPrice })
    expect(totalPrice).toBe(58000)
  })

  it.each([
    ['판매 중지', { status: 'STOPPED' }],
    ['품절', { status: 'SOLD_OUT' }],
    ['삭제', { deleted: true }],
  ] as const)('%s돼도 만료 시점 전이면 결제 시작과 승인이 된다', async (_, change) => {
    const { orderId, statusNow } = await placeOrder(1, 1)
    products.changeMockProduct(1, change)

    const start = await startFor(orderId)
    expect(await approveAs(BUYER, start.paymentNumber, start.amount, 'SUCCEEDED')).toMatchObject({ status: 'SUCCEEDED' })
    expect(await statusNow()).toBe('PAID')
  })
})

describe('결제 기한', () => {
  it('1분 기한은 59초에 결제 시작이 되고 61초에 결제할 수 없는 주문이라는 거부를 받는다', async () => {
    orders.setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const { orderId } = await placeOrder()

    await vi.advanceTimersByTimeAsync(59_000)
    expect(await startFor(orderId)).toMatchObject({ status: 'READY' })

    await vi.advanceTimersByTimeAsync(2_000)
    await expectCode(startFor(orderId), 'ORDER_NOT_PAYABLE')
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(stockOf(1)).toBe(50)
  })

  it('60분 기한은 1분이 지나도 결제 시작이 된다', async () => {
    const { orderId } = await placeOrder()

    await vi.advanceTimersByTimeAsync(ONE_MINUTE + 1_000)

    expect(await startFor(orderId)).toMatchObject({ status: 'READY' })
  })

  it('결제 시작을 여러 번 보내도 주문을 만든 때부터 센 기한이 지나면 결제할 수 없고 주문은 취소다', async () => {
    orders.setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const { orderId, statusNow } = await placeOrder()

    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(19_000)
      await startFor(orderId)
    }
    await vi.advanceTimersByTimeAsync(3_000)

    await expectCode(startFor(orderId), 'ORDER_NOT_PAYABLE')
    expect(await statusNow()).toBe('CANCELED')
  })

  it('기한 직전에 보낸 승인 요청은 완료되고 그 뒤 재고가 돌아오지 않는다', async () => {
    orders.setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const { orderId, statusNow } = await placeOrder()
    const start = await startFor(orderId)

    await vi.advanceTimersByTimeAsync(ONE_MINUTE - 1)
    expect(await approveAs(BUYER, start.paymentNumber, start.amount, 'SUCCEEDED')).toMatchObject({ status: 'SUCCEEDED' })

    await vi.advanceTimersByTimeAsync(ONE_MINUTE)
    expect(await statusNow()).toBe('PAID')
    expect(stockOf(1)).toBe(48)
  })

  it('기한이 지난 뒤 보낸 승인 요청은 결제할 수 없는 주문이라는 거부이고 완료인 시도 없이 재고가 돌아온다', async () => {
    orders.setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const { orderId, statusNow } = await placeOrder()
    const start = await startFor(orderId)

    await vi.advanceTimersByTimeAsync(ONE_MINUTE)
    await expectCode(approveAs(BUYER, start.paymentNumber, start.amount, 'SUCCEEDED'), 'ORDER_NOT_PAYABLE')

    expect(await payments.getMockPayment(BUYER, start.paymentNumber)).toMatchObject({ status: 'EXPIRED' })
    expect(await statusNow()).toBe('CANCELED')
    expect(stockOf(1)).toBe(50)
  })

  it('받아들이지 않음인 시도만 있는 주문도 기한이 지나면 취소이고 재고가 돌아온다', async () => {
    orders.setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const { orderId, statusNow } = await placeOrder()
    const start = await startFor(orderId)
    await approveAs(BUYER, start.paymentNumber, start.amount, 'REJECTED')

    await vi.advanceTimersByTimeAsync(ONE_MINUTE)

    expect(await statusNow()).toBe('CANCELED')
    expect(stockOf(1)).toBe(50)
  })
})

describe('확인 중인 결제가 있는 주문의 기한', () => {
  /** 기한 55초에 확인 중이 되어 61초에는 아직 확인 중이고 65초에 확정된다. */
  async function pendingPastDeadline(outcome: MockPendingOutcome) {
    orders.setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const order = await placeOrder()
    const start = await startFor(order.orderId)
    await vi.advanceTimersByTimeAsync(55_000)
    const paymentKey = payments.createMockPaymentKey('PENDING', outcome)
    await payments.approveMockPayment(BUYER, start.paymentNumber, { paymentKey, amount: start.amount })
    await vi.advanceTimersByTimeAsync(6_000)
    return { ...order, paymentNumber: start.paymentNumber }
  }

  it('기한이 지나도 결제 전이고 재고가 돌아오지 않으며, 진행 중인 주문으로 확인 중인 결제 번호와 함께 보인다', async () => {
    const { orderId, paymentNumber, statusNow } = await pendingPastDeadline('SUCCEEDED')

    expect(await statusNow()).toBe('INIT')
    expect(stockOf(1)).toBe(48)
    expect(await orders.getMockInProgressOrder(BUYER)).toEqual({
      orderId,
      totalPrice: 58000,
      orderSource: 'DIRECT',
      pendingPaymentNumber: paymentNumber,
      items: [{ productId: 1, productName: '오버핏 코튼 티셔츠', unitPrice: 29000, quantity: 2 }],
    })
  })

  it('기한이 지나도 새 주문 멱등 키의 주문 생성은 진행 중인 주문이 있다는 거부이고 재고가 그대로다', async () => {
    await pendingPastDeadline('SUCCEEDED')
    const stocks = [stockOf(1), stockOf(2)]

    await expectOrderCode(placeOrder(2, 1), 'ORDER_IN_PROGRESS')
    await expectOrderCode(placeOrder(1, 1), 'ORDER_IN_PROGRESS')
    expect([stockOf(1), stockOf(2)]).toEqual(stocks)
  })

  it('기한이 지나도 포기는 결제 결과 확인 중이라는 거부이고 주문과 재고가 그대로다', async () => {
    const { orderId, statusNow } = await pendingPastDeadline('SUCCEEDED')

    await expectOrderCode(orders.abandonMockOrder(BUYER, orderId), 'PAYMENT_RESULT_PENDING')
    expect(await statusNow()).toBe('INIT')
    expect(stockOf(1)).toBe(48)
  })

  it('그 결제가 완료로 확정되면 결제 완료이고 재고가 돌아오지 않는다', async () => {
    const { statusNow } = await pendingPastDeadline('SUCCEEDED')

    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS)

    expect(await statusNow()).toBe('PAID')
    expect(stockOf(1)).toBe(48)
  })

  it.each(['FAILED', 'REJECTED'] as const)('그 결제가 %s로 확정되면 취소이고 재고가 돌아온다', async (outcome) => {
    const { statusNow } = await pendingPastDeadline(outcome)

    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS)

    expect(await statusNow()).toBe('CANCELED')
    expect(stockOf(1)).toBe(50)
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
  })
})

describe('확인 중을 확정되지 않음으로 고른 결제', () => {
  const TWO_HOURS = 2 * 60 * ONE_MINUTE

  /** 기본 60분 기한의 주문에 확정되지 않는 확인 중을 만들고 기한을 넘겨 2시간을 흘린다. */
  async function unsettledForTwoHours() {
    const order = await placeOrder()
    const start = await startFor(order.orderId)
    const paymentKey = payments.createMockPaymentKey('PENDING', 'UNSETTLED')
    const approved = await payments.approveMockPayment(BUYER, start.paymentNumber, { paymentKey, amount: start.amount })
    await vi.advanceTimersByTimeAsync(TWO_HOURS)
    return { ...order, paymentNumber: start.paymentNumber, paymentKey, amount: start.amount, approved }
  }

  it('승인 요청은 확인 중을 받고, 2시간이 지나도 결제 상태 조회와 다시 보낸 승인 요청이 확인 중이다', async () => {
    const { paymentNumber, paymentKey, amount, approved } = await unsettledForTwoHours()

    expect(approved).toEqual({ paymentNumber, status: 'PENDING' })
    expect(await payments.getMockPayment(BUYER, paymentNumber)).toEqual({ paymentNumber, status: 'PENDING' })
    expect(await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'PENDING',
    })
  })

  it('기한이 지나도 주문은 만료되지 않고 확인 중인 결제 번호와 함께 진행 중인 주문으로 보인다', async () => {
    const { orderId, paymentNumber, statusNow } = await unsettledForTwoHours()

    expect(await statusNow()).toBe('INIT')
    expect(stockOf(1)).toBe(48)
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId, pendingPaymentNumber: paymentNumber })
    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'PENDING' })
  })

  it('같은 주문의 결제 시작과 기존 주문 포기는 결제 결과 확인 중이라는 거부를, 새 주문 만들기는 진행 중인 주문이 있다는 거부를 받는다', async () => {
    const { orderId, statusNow } = await unsettledForTwoHours()

    await expectCode(startFor(orderId), 'PAYMENT_RESULT_PENDING')
    await expectOrderCode(orders.abandonMockOrder(BUYER, orderId), 'PAYMENT_RESULT_PENDING')
    await expectOrderCode(placeOrder(2, 1), 'ORDER_IN_PROGRESS')
    expect(await statusNow()).toBe('INIT')
  })
})

describe('결제 대기인 시도의 주문 만료', () => {
  it('만료 시점이 지나면 결제 시작이나 승인 요청 없이도 결제 상태 조회가 중단을 돌려준다', async () => {
    orders.setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const { orderId } = await placeOrder()
    const start = await startFor(orderId)
    expect(await payments.getMockPayment(BUYER, start.paymentNumber)).toEqual({
      paymentNumber: start.paymentNumber,
      status: 'READY',
    })

    await vi.advanceTimersByTimeAsync(ONE_MINUTE)

    expect(await payments.getMockPayment(BUYER, start.paymentNumber)).toEqual({
      paymentNumber: start.paymentNumber,
      status: 'EXPIRED',
    })
  })
})

describe('주문 멱등 키로 본 결제 뒤 상태', () => {
  it('결제 완료 주문에 묶인 키는 결제 완료를, 주문 내역에서 취소한 주문에 묶인 키는 취소를 돌려준다', async () => {
    const { orderId, statusNow } = await placeOrder()
    const start = await startFor(orderId)
    await approveAs(BUYER, start.paymentNumber, start.amount, 'SUCCEEDED')
    expect(await statusNow()).toBe('PAID')

    await orders.cancelMockOrder(BUYER, orderId, newIdempotencyKey())

    expect(await statusNow()).toBe('CANCELED')
  })

  it('결제 완료 주문은 포기하면 이미 결제된 주문이라는 거부이고 주문과 재고가 그대로다', async () => {
    const { orderId, statusNow } = await placeOrder()
    const start = await startFor(orderId)
    await approveAs(BUYER, start.paymentNumber, start.amount, 'SUCCEEDED')

    await expectOrderCode(orders.abandonMockOrder(BUYER, orderId), 'ORDER_ALREADY_PAID')
    expect(await statusNow()).toBe('PAID')
    expect(stockOf(1)).toBe(48)
  })
})

describe('포기한 주문의 결제', () => {
  it('포기한 주문의 결제 대기 시도는 중단이 되고 승인 요청은 결제할 수 없는 주문이라는 거부다', async () => {
    const { orderId } = await placeOrder()
    const start = await startFor(orderId)

    await orders.abandonMockOrder(BUYER, orderId)

    expect(await payments.getMockPayment(BUYER, start.paymentNumber)).toMatchObject({ status: 'EXPIRED' })
    await expectCode(approveAs(BUYER, start.paymentNumber, start.amount, 'SUCCEEDED'), 'ORDER_NOT_PAYABLE')
    expect(await payments.getMockPayment(BUYER, start.paymentNumber)).toMatchObject({ status: 'EXPIRED' })
    await expectCode(startFor(orderId), 'ORDER_NOT_PAYABLE')
  })
})

describe('취소한 주문의 결제', () => {
  it('전부 취소한 주문의 결제 시작은 결제할 수 없는 주문이라는 거부이고 주문과 환불, 재고가 그대로다', async () => {
    const { orderId } = await placeOrder()
    const start = await startFor(orderId)
    await approveAs(BUYER, start.paymentNumber, start.amount, 'SUCCEEDED')
    await orders.cancelMockOrder(BUYER, orderId, newIdempotencyKey())
    const snapshot = () => structuredClone({ order: orders.findMockOrder(BUYER, orderId), stock: stockOf(1) })
    const before = snapshot()
    expect(before.order?.attempts.flatMap((attempt) => attempt.refunds)).toHaveLength(1)

    await expectCode(startFor(orderId), 'ORDER_NOT_PAYABLE')

    expect(snapshot()).toEqual(before)
  })
})

describe('회원', () => {
  it('남의 주문의 결제 시작과 주문 취소는 주문을 찾을 수 없다', async () => {
    const { orderId } = await placeOrder(1, 1, OTHER_BUYER)
    const start = await startFor(orderId, OTHER_BUYER)
    await approveAs(OTHER_BUYER, start.paymentNumber, start.amount, 'SUCCEEDED')

    await expectCode(startFor(orderId), 'ORDER_NOT_FOUND')
    await expectOrderCode(orders.cancelMockOrder(BUYER, orderId, newIdempotencyKey()), 'ORDER_NOT_FOUND')
    expect((await orders.getMockOrderHistory(OTHER_BUYER)).orders[0]).toMatchObject({ orderId, historyStatus: 'PAID' })
  })

  it('남의 결제의 승인 요청과 상태 조회는 결제를 찾을 수 없고 그 결제는 그대로다', async () => {
    const { orderId } = await placeOrder(1, 1, OTHER_BUYER)
    const start = await startFor(orderId, OTHER_BUYER)

    await expectCode(approveAs(BUYER, start.paymentNumber, start.amount, 'SUCCEEDED'), 'PAYMENT_NOT_FOUND')
    await expectCode(payments.getMockPayment(BUYER, start.paymentNumber), 'PAYMENT_NOT_FOUND')
    expect(await payments.getMockPayment(OTHER_BUYER, start.paymentNumber)).toMatchObject({ status: 'READY' })
  })

  it('결제 멱등 키는 회원마다 묶여 다른 회원이 같은 키를 써도 서로의 결제가 드러나지 않는다', async () => {
    const mine = await placeOrder(1, 1)
    const theirs = await placeOrder(2, 1, OTHER_BUYER)
    const key = newIdempotencyKey()

    const myStart = await payments.startMockPayment(BUYER, { orderId: mine.orderId, provider: 'TOSSPAYMENTS' }, key)
    const theirStart = await payments.startMockPayment(
      OTHER_BUYER,
      { orderId: theirs.orderId, provider: 'TOSSPAYMENTS' },
      key,
    )

    expect(theirStart.paymentNumber).not.toBe(myStart.paymentNumber)
    expect(theirStart.amount).toBe(89000)
  })

  it('주문 내역에서 결제 완료 주문을 취소하면 취소로 보이고 재고가 돌아온다', async () => {
    const { orderId } = await placeOrder()
    const start = await startFor(orderId)
    await approveAs(BUYER, start.paymentNumber, start.amount, 'SUCCEEDED')

    await orders.cancelMockOrder(BUYER, orderId, newIdempotencyKey())
    await orders.getMockInProgressOrder(BUYER)

    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'CANCELED' })
    expect(stockOf(1)).toBe(50)
  })
})

describe('주문·결제와 장바구니', () => {
  const SHIRT = 1
  const PANTS = 3
  const COAT = 5

  type Line = [productId: number, quantity: number]

  /** 담은 순서대로 채운다. */
  const fillCart = (lines: Line[], email = BUYER) =>
    carts.fillMockCart(
      email,
      lines.map(([productId, quantity]) => ({ productId, quantity })),
    )

  /** 늦게 담은 것부터 온다. */
  const cartOf = async (email = BUYER): Promise<Line[]> =>
    (await carts.getMockCart(email)).items.map(({ productId, quantity }) => [productId, quantity])

  const orderLines = (lines: Line[], orderSource: 'CART' | 'DIRECT' = 'CART', email = BUYER) =>
    orders.createMockOrder(
      email,
      {
        items: lines.map(([productId, quantity]) => ({ productId, quantity })),
        expectedAmount: lines.reduce(
          (sum, [productId, quantity]) => sum + (products.findMockProduct(productId)?.price ?? 0) * quantity,
          0,
        ),
        orderSource,
      },
      `order-${++keySeq}`,
    )

  async function startLines(lines: Line[], orderSource?: 'CART' | 'DIRECT') {
    const { orderId } = await orderLines(lines, orderSource)
    const { paymentNumber, amount } = await startFor(orderId)
    return { orderId, paymentNumber, amount }
  }

  const statusOf = async (paymentNumber: string) => (await payments.getMockPayment(BUYER, paymentNumber)).status

  it('주문을 만든 직후에는 장바구니가 그대로다', async () => {
    fillCart([[SHIRT, 3]])

    await orderLines([[SHIRT, 2]])

    expect(await cartOf()).toEqual([[SHIRT, 3]])
  })

  it('장바구니에 없는 상품도 장바구니 주문으로 주문된다', async () => {
    expect(await orderLines([[SHIRT, 2]])).toMatchObject({ status: 'INIT', totalPrice: 58000 })
  })

  it.each([
    { inCart: 5, ordered: 2, left: [[SHIRT, 3]] },
    { inCart: 2, ordered: 2, left: [] },
    { inCart: 1, ordered: 2, left: [] },
  ])('$inCart개 담긴 상품을 $ordered개 주문해 완료되면 주문 수량만큼 빠진다', async ({ inCart, ordered, left }) => {
    fillCart([[SHIRT, inCart]])
    const { paymentNumber, amount } = await startLines([[SHIRT, ordered]])

    await approve(paymentNumber, amount, 'SUCCEEDED').request

    expect(await cartOf()).toEqual(left)
  })

  it('주문한 상품이 모두 저마다 주문 수량만큼 빠지고 주문하지 않은 상품은 그대로다', async () => {
    fillCart([
      [SHIRT, 3],
      [PANTS, 1],
      [COAT, 4],
    ])
    const { paymentNumber, amount } = await startLines([
      [SHIRT, 2],
      [PANTS, 1],
    ])

    await approve(paymentNumber, amount, 'SUCCEEDED').request

    expect(await cartOf()).toEqual([
      [COAT, 4],
      [SHIRT, 1],
    ])
  })

  it('결제하는 동안 더 담았으면 더한 수량에서 주문 수량을 뺀 만큼 남는다', async () => {
    fillCart([[SHIRT, 2]])
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]])
    await approve(paymentNumber, amount, 'PENDING').request

    await carts.addMockCartItem(BUYER, { productId: SHIRT, quantity: 3 })
    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS)

    expect(await statusOf(paymentNumber)).toBe('SUCCEEDED')
    expect(await cartOf()).toEqual([[SHIRT, 3]])
  })

  it('빠질 상품이 장바구니에 없으면 장바구니는 그대로이고 결제는 완료다', async () => {
    fillCart([
      [SHIRT, 2],
      [PANTS, 1],
    ])
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]])
    await carts.removeMockCartItems(BUYER, [SHIRT])

    expect(await approve(paymentNumber, amount, 'SUCCEEDED').request).toMatchObject({ status: 'SUCCEEDED' })

    expect(await cartOf()).toEqual([[PANTS, 1]])
  })

  it('확인 중을 거쳐 완료되면 한 번만 빠지고, 그 뒤 승인 요청과 조회를 여러 번 보내도 더 빠지지 않는다', async () => {
    fillCart([[SHIRT, 9]])
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]])
    const { paymentKey, request } = approve(paymentNumber, amount, 'PENDING')
    await request
    await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })

    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS)
    expect(await cartOf()).toEqual([[SHIRT, 7]])

    for (let i = 0; i < 3; i++) {
      await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })
      await payments.getMockPayment(BUYER, paymentNumber)
    }
    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS)

    expect(await cartOf()).toEqual([[SHIRT, 7]])
  })

  it('응답이 끊긴 완료에 승인 요청을 다시 보내도 한 번만 빠진다', async () => {
    fillCart([[SHIRT, 9]])
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]])
    const { paymentKey, request } = approve(paymentNumber, amount, 'RESPONSE_LOST')
    await expectResponseLost(request)
    await expectResponseLost(payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount }))

    expect(await statusOf(paymentNumber)).toBe('SUCCEEDED')
    expect(await cartOf()).toEqual([[SHIRT, 7]])
  })

  it('늦게 처리된 승인은 완료될 때 한 번만 빠진다', async () => {
    fillCart([[SHIRT, 9]])
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]])
    await expectResponseLost(approve(paymentNumber, amount, 'LATE').request)

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS)
    expect(await statusOf(paymentNumber)).toBe('PENDING')
    expect(await cartOf()).toEqual([[SHIRT, 9]])

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS)
    expect(await statusOf(paymentNumber)).toBe('SUCCEEDED')
    expect(await cartOf()).toEqual([[SHIRT, 7]])
  })

  it('다시 보낸 승인 요청으로 완료된 뒤 늦은 앞 요청이 닿아도 한 번만 빠진다', async () => {
    fillCart([[SHIRT, 9]])
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]])
    const { paymentKey, request } = approve(paymentNumber, amount, 'LATE')
    await expectResponseLost(request)
    await payments.approveMockPayment(BUYER, paymentNumber, { paymentKey, amount })
    expect(await cartOf()).toEqual([[SHIRT, 7]])

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS * 3)

    expect(await cartOf()).toEqual([[SHIRT, 7]])
  })

  it('확인 중에 다른 회원으로 로그인해 있어도 주문한 회원의 장바구니에서만 빠진다', async () => {
    const { useAuthStore } = await import('../store/authStore')
    const login = (email: string) => useAuthStore.setState({ accessToken: 'mock-token', user: { email, role: 'USER' } })
    fillCart([[SHIRT, 3]])
    fillCart([[SHIRT, 3]], OTHER_BUYER)
    login(BUYER)
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]])
    await approve(paymentNumber, amount, 'PENDING').request

    login(OTHER_BUYER)
    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS)

    expect(await statusOf(paymentNumber)).toBe('SUCCEEDED')
    expect(await cartOf()).toEqual([[SHIRT, 1]])
    expect(await cartOf(OTHER_BUYER)).toEqual([[SHIRT, 3]])
  })

  it.each([
    { caseId: 'FAILED_WITH_REASON', status: 'FAILED' },
    { caseId: 'FAILED_WITHOUT_REASON', status: 'FAILED' },
    { caseId: 'REJECTED', status: 'REJECTED' },
  ] as const)('$caseId로 끝난 결제면 그대로다', async ({ caseId, status }) => {
    fillCart([[SHIRT, 3]])
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]])

    expect(await approve(paymentNumber, amount, caseId).request).toMatchObject({ status })

    expect(await cartOf()).toEqual([[SHIRT, 3]])
  })

  it.each(['FAILED', 'REJECTED'] as const)('확인 중인 동안과 %s로 확정된 뒤에 그대로다', async (outcome) => {
    fillCart([[SHIRT, 3]])
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]])

    expect(await approve(paymentNumber, amount, 'PENDING', outcome).request).toMatchObject({ status: 'PENDING' })
    expect(await cartOf()).toEqual([[SHIRT, 3]])

    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS)
    expect(await statusOf(paymentNumber)).toBe(outcome)
    expect(await cartOf()).toEqual([[SHIRT, 3]])
  })

  it('새 결제 시작으로 중단된 결제면 그대로다', async () => {
    fillCart([[SHIRT, 3]])
    const { orderId, paymentNumber } = await startLines([[SHIRT, 2]])

    await startAgain(orderId)

    expect(await statusOf(paymentNumber)).toBe('EXPIRED')
    expect(await cartOf()).toEqual([[SHIRT, 3]])
  })

  it('결제하지 않은 주문이 만료되면 그대로다', async () => {
    fillCart([[SHIRT, 3]])
    orders.setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const { paymentNumber } = await startLines([[SHIRT, 2]])

    await vi.advanceTimersByTimeAsync(ONE_MINUTE)

    expect(await statusOf(paymentNumber)).toBe('EXPIRED')
    expect(await cartOf()).toEqual([[SHIRT, 3]])
  })

  it('결제하지 않은 주문을 포기하면 그대로다', async () => {
    fillCart([[SHIRT, 3]])
    const { orderId } = await startLines([[SHIRT, 2]])

    expect(await orders.abandonMockOrder(BUYER, orderId)).toMatchObject({ status: 'CANCELED' })

    expect(await cartOf()).toEqual([[SHIRT, 3]])
  })

  it('완료된 주문을 취소해도 빠진 채 다시 담기지 않는다', async () => {
    fillCart([
      [SHIRT, 3],
      [PANTS, 1],
    ])
    const { orderId, paymentNumber, amount } = await startLines([
      [SHIRT, 2],
      [PANTS, 1],
    ])
    await approve(paymentNumber, amount, 'SUCCEEDED').request

    expect(await orders.cancelMockOrder(BUYER, orderId, newIdempotencyKey())).toMatchObject({ status: 'CANCELED' })

    expect(await cartOf()).toEqual([[SHIRT, 1]])
  })

  it('같은 상품의 두 주문이 잇달아 완료되면 두 주문 수량의 합만큼 빠진다', async () => {
    fillCart([[SHIRT, 9]])
    for (const quantity of [2, 3]) {
      const { paymentNumber, amount } = await startLines([[SHIRT, quantity]])
      await approve(paymentNumber, amount, 'SUCCEEDED').request
    }

    expect(await cartOf()).toEqual([[SHIRT, 4]])
  })

  it('바로 주문이 완료되면 담긴 수량까지 그대로다', async () => {
    fillCart([[SHIRT, 3]])
    const { paymentNumber, amount } = await startLines([[SHIRT, 2]], 'DIRECT')

    expect(await approve(paymentNumber, amount, 'SUCCEEDED').request).toMatchObject({ status: 'SUCCEEDED' })

    expect(await cartOf()).toEqual([[SHIRT, 3]])
  })
})

async function expectOrderCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(orderApi.OrderError)
  expect((error as InstanceType<OrdersApi['OrderError']>).code).toBe(code)
}
