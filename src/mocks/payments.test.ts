import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type PaymentsMock = typeof import('./payments')
type OrdersMock = typeof import('./orders')
type ProductsMock = typeof import('./products')
type PaymentsApi = typeof import('../api/payments')

let payments: PaymentsMock
let orders: OrdersMock
let products: ProductsMock
let api: PaymentsApi
let keySeq = 0

// mock 상태는 모듈에 있어 테스트마다 모듈을 새로 읽는다
beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  payments = await import('./payments')
  orders = await import('./orders')
  products = await import('./products')
  api = await import('../api/payments')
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
  const start = await payments.startMockPayment({ orderId, provider: 'TOSSPAYMENTS' }, newIdempotencyKey())
  return { orderId, paymentNumber: start.paymentNumber, amount: start.amount, start }
}

function approve(
  paymentNumber: string,
  amount: number,
  caseId: Parameters<PaymentsMock['createMockPaymentKey']>[0],
  pendingOutcome?: Parameters<PaymentsMock['createMockPaymentKey']>[1],
) {
  const paymentKey = payments.createMockPaymentKey(caseId, pendingOutcome)
  return { paymentKey, request: payments.approveMockPayment(paymentNumber, { paymentKey, amount }) }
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
  const { orders: list } = await orders.getMockOrders(BUYER, null)
  return list.find((o) => o.orderId === orderId)
}

async function startAgain(orderId: number) {
  return payments.startMockPayment({ orderId, provider: 'TOSSPAYMENTS' }, newIdempotencyKey())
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
    expect(payments.MOCK_PENDING_OUTCOMES.map((o) => o.id)).toEqual(['SUCCEEDED', 'FAILED', 'REJECTED'])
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
    const first = await payments.startMockPayment({ orderId, provider: 'TOSSPAYMENTS' }, key)
    const again = await payments.startMockPayment({ orderId, provider: 'TOSSPAYMENTS' }, key)
    expect(again).toEqual(first)

    orders.expireMockOrder(orders.findMockOrder(orderId)!)
    const other = await createOrder(2, 1)
    await expectCode(
      payments.startMockPayment({ orderId: other.orderId, provider: 'TOSSPAYMENTS' }, key),
      'PAYMENT_IDEMPOTENCY_KEY_CONFLICT',
    )
  })

  it('결제 대기인 시도가 있는 주문에 새 결제 시작을 보내면 앞 시도는 중단이 된다', async () => {
    const { orderId, paymentNumber } = await startOrder()
    const next = await startAgain(orderId)

    expect(next.paymentNumber).not.toBe(paymentNumber)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'EXPIRED' })
  })

  it('없는 주문은 찾을 수 없고, 없는 결제 번호는 결제를 찾을 수 없다', async () => {
    await expectCode(startAgain(9999), 'ORDER_NOT_FOUND')
    await expectCode(payments.getMockPayment('pay_none'), 'PAYMENT_NOT_FOUND')
  })
})

describe('고른 경우마다 끝난 뒤의 상태', () => {
  it('완료: 승인 요청과 조회가 완료이고 주문은 결제 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    expect(await approve(paymentNumber, amount, 'SUCCEEDED').request).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toMatchObject({ status: 'PAID', paymentStatus: 'SUCCEEDED' })
    await expectCode(startAgain(orderId), 'ORDER_ALREADY_PAID')
  })

  it('완료된 시도에 승인 요청을 다시 보내면 완료를 돌려준다', async () => {
    const { paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'SUCCEEDED')
    await request

    expect(await payments.approveMockPayment(paymentNumber, { paymentKey, amount })).toEqual({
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
    expect(await payments.getMockPayment(paymentNumber)).toMatchObject({ status: 'FAILED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect((await orders.getMockInProgressOrder(BUYER))?.pendingPaymentNumber).toBeUndefined()
    expect(await historyOf(orderId)).toMatchObject({ status: 'INIT', paymentStatus: null })
    expect(await startAgain(orderId)).toMatchObject({ status: 'READY' })
  })

  it('실패(사유 없음): 거절 사유 없이 실패다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    expect(await approve(paymentNumber, amount, 'FAILED_WITHOUT_REASON').request).toEqual({
      paymentNumber,
      status: 'FAILED',
    })
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'FAILED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
  })

  it('받아들이지 않음: 결제 금액 전부를 돌려줄 금액으로 받고 주문은 결제 전이다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    expect(await approve(paymentNumber, amount, 'REJECTED').request).toEqual({
      paymentNumber,
      status: 'REJECTED',
      refundAmount: amount,
    })
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'REJECTED', refundAmount: amount })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect(await historyOf(orderId)).toMatchObject({ status: 'INIT', paymentStatus: 'REJECTED' })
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
    expect(await historyOf(orderId)).toMatchObject({ status: 'INIT', paymentStatus: 'PENDING' })
    await expectCode(startAgain(orderId), 'PAYMENT_RESULT_PENDING')

    await vi.advanceTimersByTimeAsync(payments.MOCK_PENDING_MS - 1)
    expect(await payments.approveMockPayment(paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'PENDING',
    })
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'PENDING' })

    await vi.advanceTimersByTimeAsync(1)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, ...settled })
    const inProgress = await orders.getMockInProgressOrder(BUYER)
    if (orderAfter === null) {
      expect(inProgress).toBeNull()
      expect(await historyOf(orderId)).toMatchObject({ status: 'PAID' })
    } else {
      expect(inProgress).toMatchObject({ orderId })
      expect(inProgress?.pendingPaymentNumber).toBeUndefined()
    }
  })

  it('결제사 장애: 처음은 결제사 장애로 거부되고 시도는 결제 대기 그대로이며, 다시 보내면 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'PG_UNAVAILABLE')

    await expectCode(request, 'PAYMENT_PG_UNAVAILABLE')
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'READY' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })

    expect(await payments.approveMockPayment(paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'SUCCEEDED',
    })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toMatchObject({ status: 'PAID' })
  })

  it('응답 끊김: 응답을 잃지만 서버에서는 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    await expectResponseLost(approve(paymentNumber, amount, 'RESPONSE_LOST').request)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toMatchObject({ status: 'PAID' })
  })

  it('승인 요청이 서버에 닿지 않음: 처음은 응답을 잃고 결제 대기 그대로이며, 다시 보내면 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'REQUEST_LOST')

    await expectResponseLost(request)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'READY' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })

    expect(await payments.approveMockPayment(paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'SUCCEEDED',
    })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
  })

  it('늦게 처리됨: 응답을 잃고 결제 대기였다가 5초 뒤 확인 중, 그 5초 뒤 완료다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()

    await expectResponseLost(approve(paymentNumber, amount, 'LATE').request)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'READY' })

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'PENDING' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId, pendingPaymentNumber: paymentNumber })

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toMatchObject({ status: 'PAID' })
  })

  it('늦게 처리됨: 5초 안에 다시 보내면 그 요청이 먼저 처리돼 완료이고, 늦게 닿은 앞 요청은 아무것도 바꾸지 않는다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'LATE')
    await expectResponseLost(request)

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS - 1)
    expect(await payments.approveMockPayment(paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'SUCCEEDED',
    })

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS * 2)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
    expect(await historyOf(orderId)).toMatchObject({ status: 'PAID', paymentStatus: 'SUCCEEDED' })
  })

  it('늦게 처리됨: 확인 중이 된 뒤 완료 전에 다시 보내면 확인 중을 받는다', async () => {
    const { paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'LATE')
    await expectResponseLost(request)

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS + 1)
    expect(await payments.approveMockPayment(paymentNumber, { paymentKey, amount })).toEqual({
      paymentNumber,
      status: 'PENDING',
    })

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'SUCCEEDED' })
  })

  it('늦게 처리됨: 그 사이 새 결제를 시작하면 앞 시도는 중단으로 남는다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    await expectResponseLost(approve(paymentNumber, amount, 'LATE').request)

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS - 1)
    const next = await startAgain(orderId)

    await vi.advanceTimersByTimeAsync(payments.MOCK_LATE_STEP_MS * 2)
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'EXPIRED' })
    expect(await payments.getMockPayment(next.paymentNumber)).toEqual({
      paymentNumber: next.paymentNumber,
      status: 'READY',
    })
    const inProgress = await orders.getMockInProgressOrder(BUYER)
    expect(inProgress).toMatchObject({ orderId })
    expect(inProgress?.pendingPaymentNumber).toBeUndefined()
  })

  it('인증 실패·닫기: 승인 요청을 보내지 않으므로 결제 대기 그대로이고 주문은 결제 전이다', async () => {
    const { orderId, paymentNumber } = await startOrder()

    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'READY' })
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect(await historyOf(orderId)).toMatchObject({ status: 'INIT', paymentStatus: null })
  })

  it('주문 만료: 더 결제할 수 없다는 거부를 받고 시도는 중단, 주문은 결제할 수 없는 주문이다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'ORDER_EXPIRED')

    await expectCode(request, 'ORDER_NOT_PAYABLE')
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'EXPIRED' })
    expect(await orders.getMockInProgressOrder(BUYER)).toBeNull()
    expect(await historyOf(orderId)).toMatchObject({ status: 'CANCELED' })
    await expectCode(payments.approveMockPayment(paymentNumber, { paymentKey, amount }), 'ORDER_NOT_PAYABLE')
    await expectCode(startAgain(orderId), 'ORDER_NOT_PAYABLE')
  })

  it('다른 곳에서 결제를 다시 시작함: 끝난 결제라는 거부를 받고 시도는 중단, 같은 주문에 결제 대기인 새 시도가 생긴다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    const { paymentKey, request } = approve(paymentNumber, amount, 'RESTARTED_ELSEWHERE')

    await expectCode(request, 'PAYMENT_ATTEMPT_CLOSED')
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'EXPIRED' })
    const attempts = orders.findMockOrder(orderId)?.attempts.map((a) => a.payment) ?? []
    expect(attempts).toHaveLength(2)
    expect(attempts[0]).toEqual({ paymentNumber, status: 'EXPIRED' })
    expect(attempts[1]).toMatchObject({ status: 'READY' })

    await expectCode(payments.approveMockPayment(paymentNumber, { paymentKey, amount }), 'PAYMENT_ATTEMPT_CLOSED')
    expect(orders.findMockOrder(orderId)?.attempts).toHaveLength(2)
    expect(await orders.getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect(await historyOf(orderId)).toMatchObject({ status: 'INIT' })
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

    await expectCode(payments.approveMockPayment(paymentNumber, { paymentKey: '', amount }), 'INVALID_REQUEST')
    await expectCode(
      payments.approveMockPayment(paymentNumber, { paymentKey: payments.createMockPaymentKey('SUCCEEDED'), amount: 0 }),
      'INVALID_REQUEST',
    )
    expect(await payments.getMockPayment(paymentNumber)).toEqual({ paymentNumber, status: 'READY' })
  })
})

describe('주문 내역', () => {
  it('처음 있는 주문은 결제 완료로 최신순이다', async () => {
    const { orders: list } = await orders.getMockOrders(BUYER, null)

    expect(list.map((o) => [o.orderId, o.status, o.paymentStatus])).toEqual([
      [2, 'PAID', 'SUCCEEDED'],
      [1, 'PAID', 'SUCCEEDED'],
    ])
  })

  it('결제 완료된 주문을 취소하면 전부 취소로 보인다', async () => {
    const { orderId, paymentNumber, amount } = await startOrder()
    await approve(paymentNumber, amount, 'SUCCEEDED').request
    await orders.cancelMockOrder(BUYER, orderId)

    expect(await historyOf(orderId)).toMatchObject({ status: 'CANCELED', paymentStatus: 'SUCCEEDED' })
  })
})
