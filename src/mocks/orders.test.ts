import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderError, type CreateOrderRequest, type OrderItem } from '../api/orders'
import {
  MOCK_ORDER_OUTCOMES,
  MOCK_PAYMENT_DEADLINES,
  MOCK_REFUND_MS,
  abandonMockOrder,
  cancelMockOrder,
  createMockOrder,
  findMockOrder,
  getMockInProgressOrder,
  getMockOrderDetail,
  getMockOrderHistory,
  getMockOrderOptions,
  rejectMockPaymentAttempt,
  resetMockOrders,
  setMockOrderOptions,
  subscribeMockOrderOptions,
} from './orders'
import {
  MOCK_PENDING_MS,
  approveMockPayment,
  createMockPaymentKey,
  getMockPayment,
  startMockPayment,
  type MockApprovalCaseId,
  type MockPendingOutcome,
} from './payments'
import { changeMockProduct, findMockProduct, getMockProduct, getMockProducts, resetMockProducts } from './products'

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const PRODUCT_IDS = [1, 2, 3, 4, 5, 6, 7, 8]

let keySeq = 0
const newKey = () => `order-${++keySeq}`

beforeEach(() => {
  vi.useFakeTimers()
  resetMockOrders()
  resetMockProducts()
})

afterEach(() => {
  vi.useRealTimers()
})

/** 지금 가격의 합계를 본 금액으로 싣는다. */
function bodyOf(lines: [productId: number, quantity: number][], change: Partial<CreateOrderRequest> = {}): CreateOrderRequest {
  const items: OrderItem[] = lines.map(([productId, quantity]) => ({ productId, quantity }))
  const expectedAmount = items.reduce(
    (sum, { productId, quantity }) => sum + (findMockProduct(productId)?.price ?? 0) * quantity,
    0,
  )
  return { items, expectedAmount, orderSource: 'DIRECT', ...change }
}

const stocks = () => PRODUCT_IDS.map((id) => findMockProduct(id)?.stockQuantity)

async function codeOf(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(OrderError)
  return (error as OrderError).code
}

/** 거부된 뒤 재고와 진행 중인 주문이 그대로인지 본다. */
async function expectNothingChanged(promise: Promise<unknown>, code: string, email = BUYER) {
  const before = { stocks: stocks(), inProgress: await getMockInProgressOrder(email) }
  expect(await codeOf(promise)).toBe(code)
  expect({ stocks: stocks(), inProgress: await getMockInProgressOrder(email) }).toEqual(before)
}

describe('주문 생성', () => {
  it('본 금액과 같은 주문 금액과 결제 전 상태를 돌려준다', async () => {
    const created = await createMockOrder(BUYER, bodyOf([[1, 2]]), newKey())

    expect(created).toEqual({ orderId: expect.any(Number), totalPrice: 58000, status: 'INIT' })
    expect(await getMockInProgressOrder(BUYER)).toEqual({
      orderId: created.orderId,
      totalPrice: 58000,
      orderSource: 'DIRECT',
      items: [{ productId: 1, productName: '오버핏 코튼 티셔츠', unitPrice: 29000, quantity: 2 }],
    })
  })

  it('여러 상품을 주문하면 상품마다 주문 수량만큼 재고가 준다', async () => {
    await createMockOrder(BUYER, bodyOf([[1, 2], [2, 3], [3, 1]]), newKey())

    expect(stocks().slice(0, 4)).toEqual([48, 27, 39, 35])
  })

  it('주문 경로를 그대로 싣는다', async () => {
    await createMockOrder(BUYER, bodyOf([[1, 1]], { orderSource: 'CART' }), newKey())

    expect(await getMockInProgressOrder(BUYER)).toMatchObject({ orderSource: 'CART' })
  })

  it('만들 때 고른 mock 결제 기한과 밀리초 단위의 만든 시각을 주문에 적는다', async () => {
    vi.setSystemTime(new Date(2026, 11, 15, 10, 0, 0, 123))
    setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })

    const { orderId } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())

    expect(findMockOrder(BUYER, orderId)).toMatchObject({
      memberEmail: BUYER,
      createdAt: new Date(2026, 11, 15, 10, 0, 0, 123).getTime(),
      paymentDeadlineMs: 60_000,
    })
  })
})

describe('상품 판정', () => {
  it('한 상품이라도 재고가 모자라면 재고 부족이고 아무것도 바뀌지 않는다', async () => {
    changeMockProduct(2, { stockQuantity: 2 })

    await expectNothingChanged(createMockOrder(BUYER, bodyOf([[1, 1], [2, 3]]), newKey()), 'ORDER_OUT_OF_STOCK')
  })

  it('재고 정보가 없는 상품은 재고 0으로 보아 재고 부족이다', async () => {
    changeMockProduct(2, { stockQuantity: undefined })

    await expectNothingChanged(createMockOrder(BUYER, bodyOf([[1, 1], [2, 1]]), newKey()), 'ORDER_OUT_OF_STOCK')
  })

  it('품절 상태 상품은 재고가 남아도 재고 부족이다', async () => {
    changeMockProduct(1, { status: 'SOLD_OUT' })

    await expectNothingChanged(createMockOrder(BUYER, bodyOf([[1, 1]]), newKey()), 'ORDER_OUT_OF_STOCK')
  })

  it('없는 상품, 삭제된 상품, 판매 중지 상품은 같은 살 수 없는 상품이고 아무것도 바뀌지 않는다', async () => {
    await expectNothingChanged(
      createMockOrder(BUYER, { ...bodyOf([[1, 1]]), items: [{ productId: 1, quantity: 1 }, { productId: 999, quantity: 1 }] }, newKey()),
      'ORDER_PRODUCT_NOT_ORDERABLE',
    )

    const deleted = bodyOf([[1, 1], [2, 1]])
    changeMockProduct(2, { deleted: true })
    await expectNothingChanged(createMockOrder(BUYER, deleted, newKey()), 'ORDER_PRODUCT_NOT_ORDERABLE')

    changeMockProduct(3, { status: 'STOPPED' })
    await expectNothingChanged(createMockOrder(BUYER, bodyOf([[3, 1]]), newKey()), 'ORDER_PRODUCT_NOT_ORDERABLE')
  })

  it('살 수 없는 상품은 재고 부족보다 먼저 따진다', async () => {
    changeMockProduct(1, { stockQuantity: 0 })
    changeMockProduct(2, { status: 'STOPPED' })

    expect(await codeOf(createMockOrder(BUYER, bodyOf([[1, 1], [2, 1]]), newKey()))).toBe('ORDER_PRODUCT_NOT_ORDERABLE')
  })

  it('본 금액이 지금 가격의 합계와 다르면 금액이 바뀌었다는 거부이고 아무것도 바뀌지 않는다', async () => {
    const seen = bodyOf([[1, 1]])
    changeMockProduct(1, { price: 30000 })
    await expectNothingChanged(createMockOrder(BUYER, seen, newKey()), 'ORDER_AMOUNT_CHANGED')

    changeMockProduct(1, { price: 28000 })
    await expectNothingChanged(createMockOrder(BUYER, seen, newKey()), 'ORDER_AMOUNT_CHANGED')
  })

  it('재고 부족은 금액이 바뀌었다는 거부보다 먼저 따진다', async () => {
    const seen = bodyOf([[1, 1]])
    changeMockProduct(1, { price: 30000, stockQuantity: 0 })

    expect(await codeOf(createMockOrder(BUYER, seen, newKey()))).toBe('ORDER_OUT_OF_STOCK')
  })

  it('여러 상품의 가격이 바뀌어도 합계가 본 금액과 같으면 주문된다', async () => {
    const seen = bodyOf([[1, 1], [2, 1]])
    changeMockProduct(1, { price: 30000 })
    changeMockProduct(2, { price: 88000 })

    expect(await createMockOrder(BUYER, seen, newKey())).toMatchObject({ totalPrice: 118000, status: 'INIT' })
    expect(await getMockInProgressOrder(BUYER)).toMatchObject({
      items: [
        { productId: 1, unitPrice: 30000, quantity: 1 },
        { productId: 2, unitPrice: 88000, quantity: 1 },
      ],
    })
  })
})

describe('입력 제약', () => {
  const violations: [string, (body: CreateOrderRequest) => CreateOrderRequest, string?][] = [
    ['상품 목록이 비었다', (b) => ({ ...b, items: [] })],
    ['같은 상품이 두 줄이다', (b) => ({ ...b, items: [b.items[0], b.items[0]] })],
    ['수량이 0이다', (b) => ({ ...b, items: [{ productId: 1, quantity: 0 }] })],
    ['수량이 100이다', (b) => ({ ...b, items: [{ productId: 1, quantity: 100 }] })],
    ['수량이 정수가 아니다', (b) => ({ ...b, items: [{ productId: 1, quantity: 1.5 }] })],
    ['상품 번호가 0이다', (b) => ({ ...b, items: [{ productId: 0, quantity: 1 }] })],
    ['상품 번호가 정수가 아니다', (b) => ({ ...b, items: [{ productId: 1.5, quantity: 1 }] })],
    ['본 금액이 0이다', (b) => ({ ...b, expectedAmount: 0 })],
    ['본 금액이 정수가 아니다', (b) => ({ ...b, expectedAmount: 29000.5 })],
    ['주문 경로가 계약에 없다', (b) => ({ ...b, orderSource: 'APP' as CreateOrderRequest['orderSource'] })],
    ['주문 멱등 키가 비었다', (b) => b, ''],
    ['주문 멱등 키가 64자를 넘는다', (b) => b, 'k'.repeat(65)],
  ]

  it.each(violations)('%s면 요청을 처리할 수 없다는 거부이고 아무것도 바뀌지 않는다', async (_, change, key) => {
    await expectNothingChanged(createMockOrder(BUYER, change(bodyOf([[1, 1]])), key ?? newKey()), 'INVALID_REQUEST')
  })

  it('입력 제약은 진행 중인 주문보다 먼저 따진다', async () => {
    await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())

    expect(await codeOf(createMockOrder(BUYER, bodyOf([[2, 0]]), newKey()))).toBe('INVALID_REQUEST')
  })

  it('수량 1과 99, 64자 주문 멱등 키는 재고가 있으면 주문된다', async () => {
    changeMockProduct(1, { stockQuantity: 100 })
    expect(await createMockOrder(BUYER, bodyOf([[1, 99]]), 'k'.repeat(64))).toMatchObject({ status: 'INIT' })
    expect(await createMockOrder(OTHER_BUYER, bodyOf([[1, 1]]), newKey())).toMatchObject({ status: 'INIT' })
    expect(findMockProduct(1)?.stockQuantity).toBe(0)
  })
})

describe('주문 멱등 키', () => {
  it('같은 키·같은 내용이면 그사이 가격·판매 상태가 바뀌었거나 상품 순서가 달라도 같은 주문이고 재고가 더 줄지 않는다', async () => {
    const key = newKey()
    const first = await createMockOrder(BUYER, bodyOf([[1, 1], [2, 2]]), key)
    const sent = bodyOf([[1, 1], [2, 2]])
    changeMockProduct(1, { price: 50000, status: 'STOPPED' })
    changeMockProduct(2, { status: 'SOLD_OUT', stockQuantity: 0 })
    const before = stocks()

    const again = await createMockOrder(BUYER, { ...sent, items: [...sent.items].reverse() }, key)

    expect(again).toEqual(first)
    expect(stocks()).toEqual(before)
  })

  it('묶인 키에 다른 상품·수량·본 금액·주문 경로가 오면 키가 다른 주문에 쓰였다는 거부이고 처음 주문과 재고가 그대로다', async () => {
    const key = newKey()
    const sent = bodyOf([[1, 1]])
    const first = await createMockOrder(BUYER, sent, key)

    for (const changed of [
      bodyOf([[2, 1]]),
      bodyOf([[1, 1], [2, 1]]),
      bodyOf([[1, 2]]),
      { ...sent, expectedAmount: sent.expectedAmount + 1 },
      { ...sent, orderSource: 'CART' as const },
    ]) {
      await expectNothingChanged(createMockOrder(BUYER, changed, key), 'ORDER_IDEMPOTENCY_KEY_CONFLICT')
    }
    expect(await createMockOrder(BUYER, sent, key)).toEqual(first)
  })

  it('재고 부족으로 거부된 키는 묶이지 않아 재고가 생긴 뒤 같은 내용을 보내면 주문된다', async () => {
    const key = newKey()
    changeMockProduct(1, { stockQuantity: 0 })
    expect(await codeOf(createMockOrder(BUYER, bodyOf([[1, 1]]), key))).toBe('ORDER_OUT_OF_STOCK')

    changeMockProduct(1, { stockQuantity: 5 })

    expect(await createMockOrder(BUYER, bodyOf([[1, 1]]), key)).toMatchObject({ status: 'INIT' })
    expect(findMockProduct(1)?.stockQuantity).toBe(4)
  })

  it('다른 회원의 주문에 묶인 키로 보내면 자기 주문이 새로 생기고, 앞 회원이 다시 보내면 처음 주문을 받는다', async () => {
    const key = newKey()
    const mine = await createMockOrder(BUYER, bodyOf([[1, 1]]), key)

    const theirs = await createMockOrder(OTHER_BUYER, bodyOf([[1, 1]]), key)
    expect(theirs.orderId).not.toBe(mine.orderId)
    expect(await getMockInProgressOrder(OTHER_BUYER)).toMatchObject({ orderId: theirs.orderId })
    expect(findMockProduct(1)?.stockQuantity).toBe(48)

    expect(await createMockOrder(BUYER, bodyOf([[1, 1]]), key)).toEqual(mine)
    expect(findMockProduct(1)?.stockQuantity).toBe(48)
  })
})

describe('진행 중인 주문', () => {
  it('진행 중인 주문이 있으면 새 키의 주문 생성은 상품과 상관없이 거부되고, 되풀이해도 같으며 앞 주문은 그대로다', async () => {
    await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())

    await expectNothingChanged(createMockOrder(BUYER, bodyOf([[1, 1]]), newKey()), 'ORDER_IN_PROGRESS')
    await expectNothingChanged(createMockOrder(BUYER, bodyOf([[2, 1]]), newKey()), 'ORDER_IN_PROGRESS')
    await expectNothingChanged(createMockOrder(BUYER, bodyOf([[2, 1]]), newKey()), 'ORDER_IN_PROGRESS')
  })

  it('진행 중인 주문은 상품 판정보다 먼저 따진다', async () => {
    await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    changeMockProduct(2, { status: 'STOPPED' })

    expect(await codeOf(createMockOrder(BUYER, bodyOf([[2, 1]]), newKey()))).toBe('ORDER_IN_PROGRESS')
  })

  it('다른 회원의 진행 중인 주문은 막지도 보이지도 않는다', async () => {
    const mine = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())

    expect(await getMockInProgressOrder(OTHER_BUYER)).toBeNull()
    const theirs = await createMockOrder(OTHER_BUYER, bodyOf([[2, 1]]), newKey())
    expect(await getMockInProgressOrder(OTHER_BUYER)).toMatchObject({ orderId: theirs.orderId })
    expect(await getMockInProgressOrder(BUYER)).toMatchObject({ orderId: mine.orderId })
  })
})

describe('mock 주문 결과', () => {
  it('처음은 결제 기한 60분, 주문 결과 정상이고, 고르면 구독한 쪽에 알린다', () => {
    expect(MOCK_PAYMENT_DEADLINES.map((d) => [d.id, d.ms])).toEqual([
      ['ONE_MINUTE', 60_000],
      ['SIXTY_MINUTES', 3_600_000],
    ])
    expect(MOCK_ORDER_OUTCOMES.map((o) => o.id)).toEqual(['NORMAL', 'NOT_ORDERABLE', 'OUT_OF_STOCK', 'AMOUNT_CHANGED'])
    expect(getMockOrderOptions()).toEqual({ paymentDeadline: 'SIXTY_MINUTES', orderOutcome: 'NORMAL' })

    const listener = vi.fn()
    const unsubscribe = subscribeMockOrderOptions(listener)
    const before = getMockOrderOptions()
    setMockOrderOptions({ orderOutcome: 'OUT_OF_STOCK' })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(getMockOrderOptions()).not.toBe(before)
    expect(getMockOrderOptions()).toEqual({ paymentDeadline: 'SIXTY_MINUTES', orderOutcome: 'OUT_OF_STOCK' })

    unsubscribe()
    setMockOrderOptions({ orderOutcome: 'NORMAL' })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['NOT_ORDERABLE', 'ORDER_PRODUCT_NOT_ORDERABLE', { status: 'STOPPED', price: 29000 }],
    ['OUT_OF_STOCK', 'ORDER_OUT_OF_STOCK', { status: 'SOLD_OUT', price: 29000 }],
    ['AMOUNT_CHANGED', 'ORDER_AMOUNT_CHANGED', { status: 'ON_SALE', price: 30000 }],
  ] as const)('%s를 고르면 첫 상품만 바뀌어 %s를 받고 재고 수량은 그대로다', async (outcome, code, changed) => {
    setMockOrderOptions({ orderOutcome: outcome })

    expect(await codeOf(createMockOrder(BUYER, bodyOf([[1, 1], [2, 1]]), newKey()))).toBe(code)

    expect(findMockProduct(1)).toMatchObject({ ...changed, stockQuantity: 50 })
    expect(findMockProduct(2)).toMatchObject({ status: 'ON_SALE', price: 89000, stockQuantity: 30 })
  })

  it('입력 제약을 어긴 요청, 같은 키로 다시 온 요청, 진행 중인 주문이 있다는 거부를 받을 요청에서는 상품을 바꾸지 않는다', async () => {
    const key = newKey()
    const first = await createMockOrder(BUYER, bodyOf([[1, 1]]), key)
    setMockOrderOptions({ orderOutcome: 'AMOUNT_CHANGED' })

    expect(await codeOf(createMockOrder(BUYER, bodyOf([[1, 0]]), newKey()))).toBe('INVALID_REQUEST')
    expect(await createMockOrder(BUYER, bodyOf([[1, 1]]), key)).toEqual(first)
    expect(await codeOf(createMockOrder(BUYER, bodyOf([[1, 1]]), newKey()))).toBe('ORDER_IN_PROGRESS')

    expect(findMockProduct(1)).toMatchObject({ status: 'ON_SALE', price: 29000 })
  })

  it('가격 바뀜 뒤 정상을 고르고 바뀐 금액으로 보내면 주문된다', async () => {
    setMockOrderOptions({ orderOutcome: 'AMOUNT_CHANGED' })
    expect(await codeOf(createMockOrder(BUYER, bodyOf([[1, 1]], { expectedAmount: 29000 }), newKey()))).toBe(
      'ORDER_AMOUNT_CHANGED',
    )

    setMockOrderOptions({ orderOutcome: 'NORMAL' })

    expect(await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())).toMatchObject({ totalPrice: 30000, status: 'INIT' })
  })
})

const ONE_MINUTE = 60_000
const SIXTY_MINUTES = 3_600_000

/** 주문 상태는 같은 주문 멱등 키와 같은 내용으로 다시 보낸 주문 생성의 응답으로 본다. */
async function placeOrder(lines: [productId: number, quantity: number][], email = BUYER) {
  const body = bodyOf(lines)
  const key = newKey()
  const { orderId } = await createMockOrder(email, body, key)
  return { orderId, statusNow: async () => (await createMockOrder(email, body, key)).status }
}

describe('주문 만료', () => {
  it('1분 기한은 59초에 진행 중이고 61초에 취소이며 진행 중인 주문 조회에서 빠지고 재고가 돌아온다', async () => {
    setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const { orderId, statusNow } = await placeOrder([[1, 2]])

    await vi.advanceTimersByTimeAsync(59_000)
    expect(await getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect(await statusNow()).toBe('INIT')
    expect(findMockProduct(1)?.stockQuantity).toBe(48)

    await vi.advanceTimersByTimeAsync(2_000)
    expect(await getMockInProgressOrder(BUYER)).toBeNull()
    expect(await statusNow()).toBe('CANCELED')
    expect(findMockProduct(1)?.stockQuantity).toBe(50)
  })

  it('60분 기한은 1분이 지나도 진행 중이다', async () => {
    const { orderId, statusNow } = await placeOrder([[1, 1]])

    await vi.advanceTimersByTimeAsync(ONE_MINUTE + 1_000)

    expect(await getMockInProgressOrder(BUYER)).toMatchObject({ orderId })
    expect(await statusNow()).toBe('INIT')
  })

  it('상품 조회만 불러도 만료된 주문의 재고가 돌아와 있다', async () => {
    setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    await placeOrder([[1, 3]])

    await vi.advanceTimersByTimeAsync(ONE_MINUTE)

    expect((await getMockProduct(1)).stockQuantity).toBe(50)
  })

  it('만료된 주문의 상품마다 주문 수량만큼 재고가 돌아오고, 삭제·판매 중지된 상품도 돌아오며, 다시 조회해도 더 늘지 않는다', async () => {
    await placeOrder([[1, 1], [2, 2]])
    changeMockProduct(1, { status: 'STOPPED' })
    changeMockProduct(2, { deleted: true })

    await vi.advanceTimersByTimeAsync(SIXTY_MINUTES)
    expect(getMockProducts().find((p) => p.productId === 1)?.stockQuantity).toBe(50)
    expect(findMockProduct(2)?.stockQuantity).toBe(30)

    getMockProducts()
    await getMockInProgressOrder(BUYER)
    await getMockOrderHistory(BUYER)
    expect(findMockProduct(1)?.stockQuantity).toBe(50)
    expect(findMockProduct(2)?.stockQuantity).toBe(30)
  })

  it('마지막 재고로 만든 주문이 만료되면 그 상품의 새 주문이 만들어지고 판매 상태는 그대로다', async () => {
    changeMockProduct(1, { stockQuantity: 1 })
    await placeOrder([[1, 1]])
    expect(findMockProduct(1)).toMatchObject({ stockQuantity: 0, status: 'ON_SALE' })
    expect(await codeOf(createMockOrder(OTHER_BUYER, bodyOf([[1, 1]]), newKey()))).toBe('ORDER_OUT_OF_STOCK')

    await vi.advanceTimersByTimeAsync(SIXTY_MINUTES)

    expect(await createMockOrder(OTHER_BUYER, bodyOf([[1, 1]]), newKey())).toMatchObject({ status: 'INIT' })
    expect(findMockProduct(1)).toMatchObject({ stockQuantity: 0, status: 'ON_SALE' })
  })

  it('만료 시점이 지났고 확인 중인 결제가 없는 주문만 있으면 새 주문 생성이 막히지 않는다', async () => {
    await placeOrder([[1, 1]])

    await vi.advanceTimersByTimeAsync(SIXTY_MINUTES)

    expect(await createMockOrder(BUYER, bodyOf([[2, 1]]), newKey())).toMatchObject({ status: 'INIT' })
  })

  it('만료로 취소된 주문의 키로 같은 내용을 다시 보내면 취소를 받고 새 주문이 생기지 않는다', async () => {
    const { orderId, statusNow } = await placeOrder([[1, 1]])
    await vi.advanceTimersByTimeAsync(SIXTY_MINUTES)

    expect(await statusNow()).toBe('CANCELED')
    expect(await getMockInProgressOrder(BUYER)).toBeNull()
    expect((await createMockOrder(BUYER, bodyOf([[2, 1]]), newKey())).orderId).toBe(orderId + 1)
  })
})

describe('기존 주문 포기', () => {
  it('진행 중인 주문을 포기하면 취소를 받고 곧바로 재고가 돌아와 그 재고로 새 주문을 만들 수 있다', async () => {
    changeMockProduct(1, { stockQuantity: 2 })
    const { orderId, statusNow } = await placeOrder([[1, 2]])

    expect(await abandonMockOrder(BUYER, orderId)).toEqual({ orderId, status: 'CANCELED' })

    expect(findMockProduct(1)?.stockQuantity).toBe(2)
    expect(await statusNow()).toBe('CANCELED')
    expect(await getMockInProgressOrder(BUYER)).toBeNull()
    expect(await createMockOrder(BUYER, bodyOf([[1, 2]]), newKey())).toMatchObject({ status: 'INIT' })
  })

  it('이미 취소인 주문에 다시 보내면 취소를 받고 재고는 한 번만 돌아온다', async () => {
    const { orderId } = await placeOrder([[1, 2]])
    await abandonMockOrder(BUYER, orderId)

    expect(await abandonMockOrder(BUYER, orderId)).toEqual({ orderId, status: 'CANCELED' })
    expect(await abandonMockOrder(BUYER, orderId)).toEqual({ orderId, status: 'CANCELED' })
    expect(findMockProduct(1)?.stockQuantity).toBe(50)
  })

  it('만료된 주문을 포기해도 취소를 받고 재고는 한 번만 돌아온다', async () => {
    const { orderId } = await placeOrder([[1, 2]])
    await vi.advanceTimersByTimeAsync(SIXTY_MINUTES)

    expect(await abandonMockOrder(BUYER, orderId)).toEqual({ orderId, status: 'CANCELED' })
    await getMockInProgressOrder(BUYER)
    expect(findMockProduct(1)?.stockQuantity).toBe(50)
  })

  it('결제 완료인 주문은 이미 결제된 주문이라는 거부이고 아무것도 바뀌지 않는다', async () => {
    const [paid] = (await getMockOrderHistory(BUYER)).orders.filter((o) => o.historyStatus === 'PAID')

    await expectNothingChanged(abandonMockOrder(BUYER, paid.orderId), 'ORDER_ALREADY_PAID')
    expect(await getMockOrderDetail(BUYER, paid.orderId)).toMatchObject({ historyStatus: 'PAID' })
  })

  it.each([
    ['0', 0],
    ['음수', -1],
    ['정수가 아님', 1.5],
  ])('주문 번호가 %s면 요청을 처리할 수 없다는 거부이고 아무것도 바뀌지 않는다', async (_, orderId) => {
    await placeOrder([[1, 1]])

    await expectNothingChanged(abandonMockOrder(BUYER, orderId), 'INVALID_REQUEST')
  })

  it('없는 주문은 찾을 수 없다', async () => {
    await expectNothingChanged(abandonMockOrder(BUYER, 9999), 'ORDER_NOT_FOUND')
  })

  it('남의 주문은 진행 중·결제 완료·취소 어느 것이든 찾을 수 없고 그 주문과 재고가 그대로다', async () => {
    const inProgress = await placeOrder([[1, 1]], OTHER_BUYER)
    const [paid] = (await getMockOrderHistory(OTHER_BUYER)).orders.filter((o) => o.historyStatus === 'PAID')
    const canceled = await placeOrder([[2, 1]], 'third@example.com')
    await abandonMockOrder('third@example.com', canceled.orderId)

    for (const orderId of [inProgress.orderId, paid.orderId, canceled.orderId]) {
      await expectNothingChanged(abandonMockOrder(BUYER, orderId), 'ORDER_NOT_FOUND')
    }
    expect(await inProgress.statusNow()).toBe('INIT')
    expect(await getMockInProgressOrder(OTHER_BUYER)).toMatchObject({ orderId: inProgress.orderId })
    expect(await getMockOrderDetail(OTHER_BUYER, paid.orderId)).toMatchObject({ historyStatus: 'PAID' })
    expect(await getMockInProgressOrder(BUYER)).toBeNull()
  })
})

const DAY = 86_400_000
const INITIAL_STOCKS = [50, 30, 40, 35, 20, 25, 45, 15]

/** 결제를 시작하고 결제창에서 고른 경우로 승인 요청을 보낸다. */
async function pay(orderId: number, caseId: MockApprovalCaseId, email = BUYER, pendingOutcome?: MockPendingOutcome) {
  const start = await startMockPayment(email, { orderId, provider: 'TOSSPAYMENTS' }, newKey())
  const paymentKey = createMockPaymentKey(caseId, pendingOutcome)
  const payment = await approveMockPayment(email, start.paymentNumber, { paymentKey, amount: start.amount })
  return { paymentNumber: start.paymentNumber, payment }
}

async function placePaid(lines: [productId: number, quantity: number][], email = BUYER) {
  const { orderId, totalPrice } = await createMockOrder(email, bodyOf(lines), newKey())
  await pay(orderId, 'SUCCEEDED', email)
  return { orderId, totalPrice }
}

const historyOf = async (orderId: number, email = BUYER) =>
  (await getMockOrderHistory(email, null, 50)).orders.find((o) => o.orderId === orderId)

/** 목록을 끝까지 봐도 없고 주문 상세가 없는 주문과 같다. */
async function expectHidden(orderId: number, email = BUYER) {
  expect(await historyOf(orderId, email)).toBeUndefined()
  expect(await codeOf(getMockOrderDetail(email, orderId))).toBe('ORDER_NOT_FOUND')
}

/** 목록과 주문 상세의 구분과 환불 요약이 같고, 그 값을 돌려준다. */
async function shownAs(orderId: number, email = BUYER) {
  const entry = await historyOf(orderId, email)
  const detail = await getMockOrderDetail(email, orderId)
  const summary = { historyStatus: detail.historyStatus, cancelRefund: detail.cancelRefund, rejectedRefund: detail.rejectedRefund }
  expect(entry).toMatchObject(summary)
  return summary
}

const attemptsOf = (orderId: number, email = BUYER) => findMockOrder(email, orderId)!.attempts

describe('처음부터 있는 주문', () => {
  it('회원이 처음 부르면 결제 불성립, 취소 환불이 진행 중인 전부 취소, 일부 취소한 결제 완료, 결제 완료 둘이 늦게 만든 것부터 보인다', async () => {
    const { orders, nextCursor } = await getMockOrderHistory(BUYER)

    expect(orders.map((o) => [o.historyStatus, o.productName, o.itemCount, o.totalPrice, o.cancelRefund, o.rejectedRefund])).toEqual([
      ['REJECTED', '캔버스 스니커즈', 1, 69000, null, { amount: 69000, status: 'SUCCEEDED' }],
      ['CANCELED', '오버핏 트렌치코트', 1, 318000, { amount: 318000, status: 'PENDING' }, null],
      ['PAID', '린넨 와이드 팬츠', 2, 257000, { amount: 69000, status: 'SUCCEEDED' }, { amount: 257000, status: 'SUCCEEDED' }],
      ['PAID', '울 블렌드 크루넥 니트', 2, 168000, null, null],
      ['PAID', '오버핏 코튼 티셔츠', 1, 29000, null, null],
    ])
    expect(orders.map((o) => o.orderId)).toEqual([5, 4, 3, 2, 1])
    expect(nextCursor).toBeNull()
  })

  it('주문한 때는 7일 전부터 하루씩 늦고 시간대가 붙어 있다', async () => {
    const now = new Date(2026, 11, 15, 10, 0, 0).getTime()
    vi.setSystemTime(now)

    const { orders } = await getMockOrderHistory(BUYER)

    expect(orders.map((o) => Date.parse(o.orderedAt))).toEqual([3, 4, 5, 6, 7].map((days) => now - days * DAY))
    expect(orders.every((o) => /T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(o.orderedAt))).toBe(true)
  })

  it('회원마다 따로 있고 주문 번호가 다르다', async () => {
    const mine = (await getMockOrderHistory(BUYER)).orders.map((o) => o.orderId)
    const theirs = (await getMockOrderHistory(OTHER_BUYER)).orders.map((o) => o.orderId)

    expect(theirs).toHaveLength(5)
    expect(theirs.some((id) => mine.includes(id))).toBe(false)
  })

  it('있어도 새 주문을 만들 수 있고, 시간이 지나도 상품 재고가 그대로다', async () => {
    await getMockOrderHistory(BUYER)
    await vi.advanceTimersByTimeAsync(DAY)
    expect(await getMockInProgressOrder(BUYER)).toBeNull()
    expect(stocks()).toEqual(INITIAL_STOCKS)

    const created = await createMockOrder(BUYER, bodyOf([[8, 1]]), newKey())

    expect(created).toMatchObject({ status: 'INIT' })
    expect(await getMockInProgressOrder(BUYER)).toMatchObject({ orderId: created.orderId })
  })

  it('사람이 처리해야 하는 환불이 든 전부 취소의 취소 환불은 함께 든 환불이 완료여도 시간이 지나도 진행 중이다', async () => {
    await getMockOrderHistory(BUYER)
    await vi.advanceTimersByTimeAsync(30 * DAY)

    expect(await shownAs(4)).toEqual({
      historyStatus: 'CANCELED',
      cancelRefund: { amount: 318000, status: 'PENDING' },
      rejectedRefund: null,
    })
  })

  it('받아들이지 않음 뒤 다시 결제해 완료하고 일부 취소한 주문은 결제 완료이고 두 환불이 서로의 금액에 들어가지 않는다', async () => {
    const detail = await getMockOrderDetail(BUYER, 3)

    expect(detail).toMatchObject({
      historyStatus: 'PAID',
      totalPrice: 257000,
      cancelRefund: { amount: 69000, status: 'SUCCEEDED' },
      rejectedRefund: { amount: 257000, status: 'SUCCEEDED' },
    })
    expect(detail.items).toEqual([
      { orderItemId: expect.any(Number), productId: 4, productName: '린넨 와이드 팬츠', unitPrice: 69000, quantity: 2, cancelledQuantity: 1 },
      { orderItemId: expect.any(Number), productId: 6, productName: '리사이클 나일론 숄더백', unitPrice: 119000, quantity: 1, cancelledQuantity: 0 },
    ])
  })

  it('주문 상세마다 취소 환불이 단가 × 취소된 수량의 합이고, 전부 취소인 것과 모든 품목을 다 취소한 것이 같다', async () => {
    const { orders } = await getMockOrderHistory(BUYER)

    for (const entry of orders) {
      const detail = await getMockOrderDetail(BUYER, entry.orderId)
      const cancelled = detail.items.reduce((sum, i) => sum + i.unitPrice * i.cancelledQuantity, 0)
      expect(detail.cancelRefund?.amount ?? 0).toBe(cancelled)
      expect(detail.cancelRefund === null).toBe(detail.items.every((i) => i.cancelledQuantity === 0))
      expect(detail.historyStatus === 'CANCELED').toBe(detail.items.every((i) => i.cancelledQuantity === i.quantity))
      expect(entry.historyStatus === 'CANCELED').toBe(entry.cancelRefund?.amount === entry.totalPrice)
    }
  })
})

describe('주문 내역 구분', () => {
  it('결제 완료 주문은 결제 완료이고 주문 번호, 주문한 때, 첫 품목의 상품 이름, 품목 수, 주문 금액이 주문과 같다', async () => {
    const orderedAt = new Date(2026, 11, 15, 10, 5, 0).getTime()
    vi.setSystemTime(orderedAt)
    const { orderId } = await placePaid([[3, 1], [1, 2]])

    const entry = await historyOf(orderId)

    expect(entry).toEqual({
      orderId,
      orderedAt: expect.stringMatching(/[+-]\d{2}:\d{2}$/),
      totalPrice: 137000,
      productName: '와이드 데님 팬츠',
      itemCount: 2,
      historyStatus: 'PAID',
      cancelRefund: null,
      rejectedRefund: null,
    })
    expect(Date.parse(entry!.orderedAt)).toBe(orderedAt)
    expect(await getMockOrderDetail(BUYER, orderId)).toMatchObject(entry!)
  })

  it('결제를 시작하지 않았거나 결제 대기·실패·중단 시도뿐인 주문은 보이지 않고, 기존 주문 포기 뒤에도 같다', async () => {
    const { orderId } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await expectHidden(orderId)

    await pay(orderId, 'FAILED_WITH_REASON')
    await expectHidden(orderId)

    await startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, newKey())
    await startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, newKey())
    expect(attemptsOf(orderId).map((a) => a.payment.status)).toEqual(['FAILED', 'EXPIRED', 'READY'])
    await expectHidden(orderId)

    await abandonMockOrder(BUYER, orderId)
    await expectHidden(orderId)
  })

  it('실패 시도뿐인 주문은 만료된 뒤에도 보이지 않는다', async () => {
    const { orderId } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'FAILED_WITHOUT_REASON')

    await vi.advanceTimersByTimeAsync(SIXTY_MINUTES)

    await expectHidden(orderId)
  })

  it('확인 중 시도가 있으면 앞에 실패·중단·받아들이지 않음 시도가 있어도 확인 중이다', async () => {
    const { orderId, totalPrice } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'FAILED_WITH_REASON')
    await pay(orderId, 'REJECTED')
    await startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, newKey())
    await pay(orderId, 'PENDING')
    expect(attemptsOf(orderId).map((a) => a.payment.status)).toEqual(['FAILED', 'REJECTED', 'EXPIRED', 'PENDING'])

    expect(await shownAs(orderId)).toEqual({
      historyStatus: 'PENDING',
      cancelRefund: null,
      rejectedRefund: { amount: totalPrice, status: 'PENDING' },
    })
  })

  it('확인 중 시도가 있으면 만료 시점이 지나도 확인 중이다', async () => {
    setMockOrderOptions({ paymentDeadline: 'ONE_MINUTE' })
    const { orderId } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    const start = await startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, newKey())
    await vi.advanceTimersByTimeAsync(55_000)
    await approveMockPayment(BUYER, start.paymentNumber, { paymentKey: createMockPaymentKey('PENDING'), amount: start.amount })

    await vi.advanceTimersByTimeAsync(6_000)

    expect((await shownAs(orderId)).historyStatus).toBe('PENDING')
  })

  it.each([
    ['SUCCEEDED', 'PAID'],
    ['REJECTED', 'REJECTED'],
  ] as const)('확인 중이던 시도가 %s로 확정되면 %s다', async (outcome, historyStatus) => {
    const { orderId } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'PENDING', BUYER, outcome)

    await vi.advanceTimersByTimeAsync(MOCK_PENDING_MS)

    expect((await shownAs(orderId)).historyStatus).toBe(historyStatus)
  })

  it('확인 중이던 시도가 실패로 확정되면 다른 받아들이지 않음 시도가 없을 때만 보이지 않는다', async () => {
    const hidden = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(hidden.orderId, 'PENDING', BUYER, 'FAILED')
    await vi.advanceTimersByTimeAsync(MOCK_PENDING_MS)
    await expectHidden(hidden.orderId)
    await abandonMockOrder(BUYER, hidden.orderId)

    const rejected = await createMockOrder(BUYER, bodyOf([[2, 1]]), newKey())
    await pay(rejected.orderId, 'REJECTED')
    await pay(rejected.orderId, 'PENDING', BUYER, 'FAILED')
    await vi.advanceTimersByTimeAsync(MOCK_PENDING_MS)
    expect((await shownAs(rejected.orderId)).historyStatus).toBe('REJECTED')
  })

  it('받아들이지 않음 시도 뒤의 시도가 실패·중단으로 끝났거나 결제 대기로 남았거나, 주문이 만료돼도 결제 불성립이다', async () => {
    const { orderId, totalPrice } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'REJECTED')
    await pay(orderId, 'FAILED_WITH_REASON')
    await startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, newKey())
    await startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, newKey())
    expect(attemptsOf(orderId).map((a) => a.payment.status)).toEqual(['REJECTED', 'FAILED', 'EXPIRED', 'READY'])
    expect((await shownAs(orderId)).historyStatus).toBe('REJECTED')

    await vi.advanceTimersByTimeAsync(SIXTY_MINUTES)

    expect(await shownAs(orderId)).toEqual({
      historyStatus: 'REJECTED',
      cancelRefund: null,
      rejectedRefund: { amount: totalPrice, status: 'SUCCEEDED' },
    })
  })

  it('받아들이지 않음 시도가 있는 주문은 기존 주문 포기로 취소돼도 결제 불성립이다', async () => {
    const { orderId } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'REJECTED')

    await abandonMockOrder(BUYER, orderId)

    expect((await shownAs(orderId)).historyStatus).toBe('REJECTED')
  })

  it('실패로 끝나 보이지 않던 시도를 받아들이지 않음으로 두면 결제 불성립이고 불성립 환불이 그 승인 금액이다', async () => {
    const { orderId, totalPrice } = await createMockOrder(BUYER, bodyOf([[1, 2]]), newKey())
    await pay(orderId, 'FAILED_WITH_REASON')
    await expectHidden(orderId)

    rejectMockPaymentAttempt(attemptsOf(orderId)[0])

    expect(await shownAs(orderId)).toEqual({
      historyStatus: 'REJECTED',
      cancelRefund: null,
      rejectedRefund: { amount: totalPrice, status: 'PENDING' },
    })
  })

  it('받아들이지 않음으로 두는 함수는 완료나 받아들이지 않음인 시도를 거부하고 아무것도 바꾸지 않는다', async () => {
    const paid = await placePaid([[1, 1]])
    const [succeeded] = attemptsOf(paid.orderId)
    const rejected = attemptsOf(3)[0]
    const before = structuredClone([succeeded, rejected])

    expect(() => rejectMockPaymentAttempt(succeeded)).toThrow()
    expect(() => rejectMockPaymentAttempt(rejected)).toThrow()

    expect([succeeded, rejected]).toEqual(before)
    expect((await shownAs(paid.orderId)).historyStatus).toBe('PAID')
  })

  it('받아들이지 않음 시도가 둘이면 불성립 환불이 두 돌려줄 금액의 합이고, 하나라도 진행 중이면 진행 중이다', async () => {
    const { orderId, totalPrice } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'REJECTED')
    await vi.advanceTimersByTimeAsync(5_000)
    await pay(orderId, 'REJECTED')

    expect((await shownAs(orderId)).rejectedRefund).toEqual({ amount: totalPrice * 2, status: 'PENDING' })
    await vi.advanceTimersByTimeAsync(5_000)
    expect((await shownAs(orderId)).rejectedRefund).toEqual({ amount: totalPrice * 2, status: 'PENDING' })
    await vi.advanceTimersByTimeAsync(5_000)
    expect((await shownAs(orderId)).rejectedRefund).toEqual({ amount: totalPrice * 2, status: 'SUCCEEDED' })
  })

  it('새로 연 환불은 10초 전에는 진행 중이고 지나면 완료다', async () => {
    const { orderId } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'REJECTED')

    await vi.advanceTimersByTimeAsync(MOCK_REFUND_MS - 1)
    expect((await shownAs(orderId)).rejectedRefund?.status).toBe('PENDING')

    await vi.advanceTimersByTimeAsync(1)
    expect((await shownAs(orderId)).rejectedRefund?.status).toBe('SUCCEEDED')
  })

  it('다시 결제한 시도가 확인 중이어도 불성립 환불이 그대로다', async () => {
    const { orderId, totalPrice } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'REJECTED')
    await pay(orderId, 'PENDING')

    expect(await shownAs(orderId)).toEqual({
      historyStatus: 'PENDING',
      cancelRefund: null,
      rejectedRefund: { amount: totalPrice, status: 'PENDING' },
    })
  })

  it('승인 요청과 결제 상태 조회의 응답 뒤 조회한 구분이 그 결과와 같고, 앞 시도가 받아들이지 않음이어도 뒤 시도가 완료면 결제 완료다', async () => {
    const { orderId, totalPrice } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())

    expect((await pay(orderId, 'REJECTED')).payment.status).toBe('REJECTED')
    expect((await shownAs(orderId)).historyStatus).toBe('REJECTED')

    const { paymentNumber, payment } = await pay(orderId, 'PENDING')
    expect(payment.status).toBe('PENDING')
    expect((await shownAs(orderId)).historyStatus).toBe('PENDING')

    await vi.advanceTimersByTimeAsync(MOCK_PENDING_MS)
    expect((await getMockPayment(BUYER, paymentNumber)).status).toBe('SUCCEEDED')
    expect(await shownAs(orderId)).toEqual({
      historyStatus: 'PAID',
      cancelRefund: null,
      rejectedRefund: { amount: totalPrice, status: 'SUCCEEDED' },
    })
  })

  it('결제 불성립인 응답에는 언제나 불성립 환불이 있다', async () => {
    const { orderId } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'PENDING', BUYER, 'REJECTED')
    await vi.advanceTimersByTimeAsync(MOCK_PENDING_MS)

    const { orders } = await getMockOrderHistory(BUYER)
    const rejected = orders.filter((o) => o.historyStatus === 'REJECTED')
    expect(rejected.map((o) => o.orderId)).toEqual([orderId, 5])
    for (const entry of rejected) {
      expect(entry.rejectedRefund).not.toBeNull()
      expect((await getMockOrderDetail(BUYER, entry.orderId)).rejectedRefund).not.toBeNull()
    }
  })
})

describe('주문 내역 조회', () => {
  it('목록에 다른 회원의 주문이 없고, 서버가 준 적 없는 이어 볼 위치로 조회해도 자기의 보이는 주문만 나온다', async () => {
    const mine = (await getMockOrderHistory(BUYER)).orders.map((o) => o.orderId)
    const theirs = await placePaid([[1, 1]], OTHER_BUYER)

    expect(mine).not.toContain(theirs.orderId)
    expect((await getMockOrderHistory(BUYER, theirs.orderId + 100)).orders.map((o) => o.orderId)).toEqual(mine)
    expect((await getMockOrderHistory(BUYER, theirs.orderId)).orders.map((o) => o.orderId)).toEqual(mine)
  })

  it('다른 회원의 네 구분 주문, 자기의 보이지 않는 주문, 없는 주문 번호의 주문 상세는 모두 찾을 수 없다', async () => {
    const pending = await createMockOrder(OTHER_BUYER, bodyOf([[1, 1]]), newKey())
    await pay(pending.orderId, 'PENDING', OTHER_BUYER)
    const theirs = (await getMockOrderHistory(OTHER_BUYER)).orders
    expect(new Set(theirs.map((o) => o.historyStatus))).toEqual(new Set(['PENDING', 'PAID', 'CANCELED', 'REJECTED']))
    const invisible = await createMockOrder(BUYER, bodyOf([[2, 1]]), newKey())

    for (const orderId of [...theirs.map((o) => o.orderId), invisible.orderId, 9999]) {
      expect(await codeOf(getMockOrderDetail(BUYER, orderId))).toBe('ORDER_NOT_FOUND')
    }
  })

  it('나눠 조회하는 사이 새 주문이 결제 완료되고 다른 주문이 보이지 않게 돼도, 계속 보이던 주문이 한 번씩 늦게 만든 순서로 나온다', async () => {
    const vanishing = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(vanishing.orderId, 'PENDING', BUYER, 'FAILED')

    const first = await getMockOrderHistory(BUYER, null, 1)
    expect(first.orders.map((o) => o.orderId)).toEqual([vanishing.orderId])
    await vi.advanceTimersByTimeAsync(MOCK_PENDING_MS)
    await abandonMockOrder(BUYER, vanishing.orderId)
    await placePaid([[2, 1]])

    const seen = [...first.orders]
    let cursor = first.nextCursor
    while (cursor !== null) {
      const page = await getMockOrderHistory(BUYER, cursor, 2)
      seen.push(...page.orders)
      cursor = page.nextCursor
    }

    expect(seen.map((o) => o.orderId)).toEqual([vanishing.orderId, 5, 4, 3, 2, 1])
  })

  it('보이지 않는 주문이 사이에 있어도 요청한 개수만큼 나오고, 남은 주문이 그 개수와 같으면 이어 볼 위치가 없다', async () => {
    const ids: number[] = []
    for (const productId of [1, 2, 3]) {
      ids.push((await placePaid([[productId, 1]])).orderId)
      const hidden = await createMockOrder(BUYER, bodyOf([[8, 1]]), newKey())
      await abandonMockOrder(BUYER, hidden.orderId)
    }

    const first = await getMockOrderHistory(BUYER, null, 3)
    expect(first.orders.map((o) => o.orderId)).toEqual([...ids].reverse())
    expect(first.nextCursor).toBe(ids[0])

    const second = await getMockOrderHistory(BUYER, first.nextCursor, 3)
    expect(second.orders.map((o) => o.orderId)).toEqual([5, 4, 3])
    expect(second.nextCursor).toBe(3)

    const last = await getMockOrderHistory(BUYER, second.nextCursor, 2)
    expect(last.orders.map((o) => o.orderId)).toEqual([2, 1])
    expect(last.nextCursor).toBeNull()
  })

  it('보이는 주문이 없으면 빈 목록과 이어 볼 위치 없음이다', async () => {
    expect(await getMockOrderHistory(BUYER, 1)).toEqual({ orders: [], nextCursor: null })
  })

  it('개수를 싣지 않으면 20개다', async () => {
    for (let i = 0; i < 16; i++) await placePaid([[1, 1]])

    const first = await getMockOrderHistory(BUYER)

    expect(first.orders).toHaveLength(20)
    expect(first.nextCursor).toBe(first.orders[19].orderId)
    expect((await getMockOrderHistory(BUYER, first.nextCursor)).orders).toHaveLength(1)
  })

  it.each([
    ['이어 볼 위치가 0', () => getMockOrderHistory(BUYER, 0)],
    ['이어 볼 위치가 음수', () => getMockOrderHistory(BUYER, -1)],
    ['이어 볼 위치가 정수가 아님', () => getMockOrderHistory(BUYER, 1.5)],
    ['이어 볼 위치가 수가 아님', () => getMockOrderHistory(BUYER, Number.NaN)],
    ['개수가 0', () => getMockOrderHistory(BUYER, null, 0)],
    ['개수가 51', () => getMockOrderHistory(BUYER, null, 51)],
    ['개수가 정수가 아님', () => getMockOrderHistory(BUYER, null, 1.5)],
    ['주문 상세의 주문 번호가 0', () => getMockOrderDetail(BUYER, 0)],
    ['주문 상세의 주문 번호가 정수가 아님', () => getMockOrderDetail(BUYER, 1.5)],
    ['주문 상세의 주문 번호가 수가 아님', () => getMockOrderDetail(BUYER, Number.NaN)],
  ])('%s면 요청을 처리할 수 없다는 거부다', async (_, request) => {
    expect(await codeOf(request())).toBe('INVALID_REQUEST')
  })

  it('개수 1과 50은 받는다', async () => {
    expect((await getMockOrderHistory(BUYER, null, 1)).orders).toHaveLength(1)
    expect((await getMockOrderHistory(BUYER, null, 50)).orders).toHaveLength(5)
  })

  it('결제 시도가 여럿인 주문이 목록에 한 번만 나오고, 응답에 결제 번호와 시도마다의 결과가 없다', async () => {
    const { orderId } = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(orderId, 'REJECTED')
    await pay(orderId, 'FAILED_WITH_REASON')
    await pay(orderId, 'SUCCEEDED')

    const { orders } = await getMockOrderHistory(BUYER)
    const detail = await getMockOrderDetail(BUYER, orderId)

    expect(orders.filter((o) => o.orderId === orderId)).toHaveLength(1)
    const entryKeys = ['orderId', 'orderedAt', 'totalPrice', 'productName', 'itemCount', 'historyStatus', 'cancelRefund', 'rejectedRefund']
    expect(orders.every((o) => Object.keys(o).sort().join() === [...entryKeys].sort().join())).toBe(true)
    expect(Object.keys(detail).sort()).toEqual([...entryKeys, 'items'].sort())
    expect(Object.keys(detail.items[0]).sort()).toEqual(
      ['orderItemId', 'productId', 'productName', 'unitPrice', 'quantity', 'cancelledQuantity'].sort(),
    )
    expect(JSON.stringify({ orders, detail })).not.toMatch(/pay_/)
  })

  it('여러 상품 주문의 품목은 주문 생성에 실린 순서이고, 같은 주문 멱등 키로 순서를 바꿔 다시 보내도 처음 순서다', async () => {
    const key = newKey()
    const body = bodyOf([[3, 1], [1, 2], [2, 1]])
    const { orderId } = await createMockOrder(BUYER, body, key)
    await pay(orderId, 'SUCCEEDED')
    await createMockOrder(BUYER, { ...body, items: [...body.items].reverse() }, key)

    const { items } = await getMockOrderDetail(BUYER, orderId)

    expect(items.map((i) => [i.productId, i.productName, i.quantity])).toEqual([
      [3, '와이드 데님 팬츠', 1],
      [1, '오버핏 코튼 티셔츠', 2],
      [2, '울 블렌드 크루넥 니트', 1],
    ])
    const itemIds = items.map((i) => i.orderItemId)
    expect(itemIds.every((id) => Number.isSafeInteger(id) && id > 0)).toBe(true)
    expect(new Set(itemIds).size).toBe(3)
    expect((await historyOf(orderId))?.productName).toBe('와이드 데님 팬츠')
  })

  it('상품 이름은 조회할 때의 이름이고 판매 중지·삭제돼도 나오며, 단가와 주문 금액은 주문할 때의 값이다', async () => {
    const { orderId } = await placePaid([[1, 2]])

    changeMockProduct(1, { name: '바뀐 티셔츠', price: 35000 })
    expect(await historyOf(orderId)).toMatchObject({ productName: '바뀐 티셔츠', totalPrice: 58000 })
    expect((await getMockOrderDetail(BUYER, orderId)).items[0]).toMatchObject({ productName: '바뀐 티셔츠', unitPrice: 29000 })

    changeMockProduct(1, { status: 'STOPPED' })
    expect(await historyOf(orderId)).toMatchObject({ productName: '바뀐 티셔츠', historyStatus: 'PAID' })

    changeMockProduct(1, { deleted: true })
    expect(await historyOf(orderId)).toMatchObject({ productName: '바뀐 티셔츠', historyStatus: 'PAID' })
    expect((await getMockOrderDetail(BUYER, orderId)).items[0].productName).toBe('바뀐 티셔츠')
  })
})

const cancelKey = () => `cancel-${++keySeq}`

/** 그 주문과 상품 재고를 본떠 둔다. 거부된 취소 뒤 그대로인지 비교한다. */
const snapshotOf = (orderId: number, email = BUYER) => structuredClone({ order: findMockOrder(email, orderId), stocks: stocks() })

describe('주문 취소', () => {
  it('일부 취소한 처음부터 있는 주문을 취소하면 전부 취소가 되고, 불성립 환불은 그대로이며 재고를 돌려주지 않는다', async () => {
    await getMockOrderHistory(BUYER)

    const result = await cancelMockOrder(BUYER, 3, cancelKey())

    expect(result).toEqual({ orderId: 3, status: 'CANCELED', refundStatus: 'PENDING', refundedAmount: 188000, remainingAmount: 0 })
    const detail = await getMockOrderDetail(BUYER, 3)
    expect(detail.items.map((i) => [i.quantity, i.cancelledQuantity])).toEqual([
      [2, 2],
      [1, 1],
    ])
    expect(await shownAs(3)).toEqual({
      historyStatus: 'CANCELED',
      cancelRefund: { amount: 257000, status: 'PENDING' },
      rejectedRefund: { amount: 257000, status: 'SUCCEEDED' },
    })
    expect(stocks()).toEqual(INITIAL_STOCKS)
  })

  it('같은 취소 멱등 키로 다시 보내면 처음 환불 금액과 그 환불의 지금 상태를 받고 아무것도 더 바뀌지 않는다', async () => {
    const key = cancelKey()
    await cancelMockOrder(BUYER, 3, key)
    const before = snapshotOf(3)

    expect(await cancelMockOrder(BUYER, 3, key)).toEqual({
      orderId: 3,
      status: 'CANCELED',
      refundStatus: 'PENDING',
      refundedAmount: 188000,
      remainingAmount: 0,
    })
    await vi.advanceTimersByTimeAsync(MOCK_REFUND_MS)
    expect(await cancelMockOrder(BUYER, 3, key)).toMatchObject({ refundStatus: 'SUCCEEDED', refundedAmount: 188000 })

    expect(snapshotOf(3)).toEqual(before)
  })

  it('취소 환불은 받아들인 취소마다의 환불 금액의 합이고, 하나라도 진행 중이면 진행 중, 모두 완료면 완료다', async () => {
    const { orderId, totalPrice } = await placePaid([[1, 2]])
    expect((await shownAs(orderId)).cancelRefund).toBeNull()

    await cancelMockOrder(BUYER, orderId, cancelKey())

    expect((await shownAs(orderId)).cancelRefund).toEqual({ amount: totalPrice, status: 'PENDING' })
    await vi.advanceTimersByTimeAsync(MOCK_REFUND_MS - 1)
    expect((await shownAs(orderId)).cancelRefund).toEqual({ amount: totalPrice, status: 'PENDING' })
    await vi.advanceTimersByTimeAsync(1)
    expect((await shownAs(orderId)).cancelRefund).toEqual({ amount: totalPrice, status: 'SUCCEEDED' })
    expect((await shownAs(3)).cancelRefund).toEqual({ amount: 69000, status: 'SUCCEEDED' })
  })

  it('취소 응답 뒤 조회한 목록과 주문 상세에 전부 취소와 취소 환불, 취소된 수량이 들어 있다', async () => {
    const { orderId, totalPrice } = await placePaid([
      [1, 2],
      [2, 1],
    ])

    const result = await cancelMockOrder(BUYER, orderId, cancelKey())

    expect(result).toEqual({ orderId, status: 'CANCELED', refundStatus: 'PENDING', refundedAmount: totalPrice, remainingAmount: 0 })
    expect(await historyOf(orderId)).toMatchObject({ historyStatus: 'CANCELED', cancelRefund: { amount: totalPrice, status: 'PENDING' } })
    const detail = await getMockOrderDetail(BUYER, orderId)
    expect(detail).toMatchObject({ historyStatus: 'CANCELED', cancelRefund: { amount: totalPrice, status: 'PENDING' } })
    expect(detail.items.map((i) => i.cancelledQuantity)).toEqual([2, 1])
  })

  it('취소한 주문의 주문 상세마다 취소 환불이 단가 × 취소된 수량의 합이고, 전부 취소인 것과 모든 품목을 다 취소한 것이 같다', async () => {
    const { orderId } = await placePaid([
      [1, 1],
      [2, 2],
    ])
    for (const id of [1, 2, 3, orderId]) await cancelMockOrder(BUYER, id, cancelKey())

    const { orders } = await getMockOrderHistory(BUYER)
    expect(orders).toHaveLength(6)
    for (const entry of orders) {
      const detail = await getMockOrderDetail(BUYER, entry.orderId)
      const cancelled = detail.items.reduce((sum, i) => sum + i.unitPrice * i.cancelledQuantity, 0)
      expect(detail.cancelRefund?.amount ?? 0).toBe(cancelled)
      expect(detail.cancelRefund === null).toBe(detail.items.every((i) => i.cancelledQuantity === 0))
      expect(detail.historyStatus === 'CANCELED').toBe(detail.items.every((i) => i.cancelledQuantity === i.quantity))
      expect(entry.historyStatus === 'CANCELED').toBe(entry.cancelRefund?.amount === entry.totalPrice)
    }
  })

  it('결제 완료 주문의 취소를 받아들이면 취소한 수량만큼 재고가 돌아오고, 같은 키의 재시도와 만료 처리는 재고를 더 바꾸지 않는다', async () => {
    const { orderId } = await placePaid([
      [1, 2],
      [2, 1],
    ])
    expect(stocks()).not.toEqual(INITIAL_STOCKS)
    const key = cancelKey()

    await cancelMockOrder(BUYER, orderId, key)
    expect(stocks()).toEqual(INITIAL_STOCKS)

    await cancelMockOrder(BUYER, orderId, key)
    await vi.advanceTimersByTimeAsync(DAY)
    await getMockProducts()
    expect(stocks()).toEqual(INITIAL_STOCKS)
  })

  it('삭제된 상품도 취소한 수량만큼 재고가 돌아온다', async () => {
    const { orderId } = await placePaid([[1, 2]])
    changeMockProduct(1, { deleted: true })

    await cancelMockOrder(BUYER, orderId, cancelKey())

    expect(findMockProduct(1)?.stockQuantity).toBe(INITIAL_STOCKS[0])
  })

  it('처음부터 있는 주문을 취소하면 재고를 돌려주지 않는다', async () => {
    await cancelMockOrder(BUYER, 1, cancelKey())
    await cancelMockOrder(BUYER, 2, cancelKey())

    expect(stocks()).toEqual(INITIAL_STOCKS)
    expect((await shownAs(1)).historyStatus).toBe('CANCELED')
  })

  it('이미 취소를 받아들인 주문에 다른 취소 멱등 키로 보내면 취소할 수 없는 주문이고 환불과 재고가 그대로다', async () => {
    const { orderId } = await placePaid([[1, 2]])
    await cancelMockOrder(BUYER, orderId, cancelKey())
    const before = snapshotOf(orderId)

    expect(await codeOf(cancelMockOrder(BUYER, orderId, cancelKey()))).toBe('ORDER_NOT_CANCELLABLE')

    expect(snapshotOf(orderId)).toEqual(before)
  })

  it('결제 완료가 아닌 주문은 확인 중·전부 취소·결제 불성립·보이지 않는 주문 모두 취소할 수 없는 주문이고 그대로다', async () => {
    const pending = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    await pay(pending.orderId, 'PENDING')
    // 확인 중인 주문이 진행 중이라 결제를 시작하지 않은 주문은 다른 회원으로 만든다
    const hidden = await createMockOrder(OTHER_BUYER, bodyOf([[2, 1]]), newKey())

    for (const orderId of [pending.orderId, 4, 5]) {
      const before = snapshotOf(orderId)
      expect(await codeOf(cancelMockOrder(BUYER, orderId, cancelKey()))).toBe('ORDER_NOT_CANCELLABLE')
      expect(snapshotOf(orderId)).toEqual(before)
    }
    const before = snapshotOf(hidden.orderId, OTHER_BUYER)
    expect(await codeOf(cancelMockOrder(OTHER_BUYER, hidden.orderId, cancelKey()))).toBe('ORDER_NOT_CANCELLABLE')
    expect(snapshotOf(hidden.orderId, OTHER_BUYER)).toEqual(before)
  })

  it('취소 멱등 키가 1~64자가 아니거나 주문 번호가 양의 정수가 아니면 주문이 있는지보다 먼저 잘못된 요청이다', async () => {
    const { orderId } = await placePaid([[1, 1]], OTHER_BUYER)
    const before = snapshotOf(orderId, OTHER_BUYER)

    expect(await codeOf(cancelMockOrder(BUYER, orderId, ''))).toBe('INVALID_REQUEST')
    expect(await codeOf(cancelMockOrder(BUYER, orderId, 'k'.repeat(65)))).toBe('INVALID_REQUEST')
    for (const badId of [0, -1, 1.5, Number.NaN]) {
      expect(await codeOf(cancelMockOrder(BUYER, badId, cancelKey()))).toBe('INVALID_REQUEST')
    }
    expect(snapshotOf(orderId, OTHER_BUYER)).toEqual(before)
  })

  it('64자 취소 멱등 키는 받는다', async () => {
    expect(await cancelMockOrder(BUYER, 1, 'k'.repeat(64))).toMatchObject({ orderId: 1, status: 'CANCELED' })
  })

  it('다른 회원의 결제 완료 주문과 없는 주문은 찾을 수 없고, 그 주문의 취소된 수량·환불·재고가 그대로다', async () => {
    const { orderId } = await placePaid([[1, 2]], OTHER_BUYER)
    const before = snapshotOf(orderId, OTHER_BUYER)

    expect(await codeOf(cancelMockOrder(BUYER, orderId, cancelKey()))).toBe('ORDER_NOT_FOUND')
    expect(await codeOf(cancelMockOrder(BUYER, 9999, cancelKey()))).toBe('ORDER_NOT_FOUND')

    expect(snapshotOf(orderId, OTHER_BUYER)).toEqual(before)
    expect((await shownAs(orderId, OTHER_BUYER)).historyStatus).toBe('PAID')
  })

  it('다른 회원의 결제 전·취소된 주문도, 주인이 그 주문의 취소에 쓴 키를 실은 취소도 찾을 수 없고 그 주문과 환불, 재고가 그대로다', async () => {
    const canceled = await placePaid([[1, 2]], OTHER_BUYER)
    const theirKey = cancelKey()
    await cancelMockOrder(OTHER_BUYER, canceled.orderId, theirKey)
    const unpaid = await createMockOrder(OTHER_BUYER, bodyOf([[2, 1]]), newKey())

    for (const orderId of [unpaid.orderId, canceled.orderId]) {
      for (const key of [cancelKey(), theirKey]) {
        const before = snapshotOf(orderId, OTHER_BUYER)
        expect(await codeOf(cancelMockOrder(BUYER, orderId, key))).toBe('ORDER_NOT_FOUND')
        expect(snapshotOf(orderId, OTHER_BUYER)).toEqual(before)
      }
    }
  })

  it('자기 다른 주문의 취소에 묶인 키로 보내면 키가 다른 주문에 쓰였다는 거부이고, 그 판정은 주문을 찾는 것보다 뒤다', async () => {
    const key = cancelKey()
    await cancelMockOrder(BUYER, 1, key)
    const before = snapshotOf(2)

    expect(await codeOf(cancelMockOrder(BUYER, 2, key))).toBe('CANCEL_IDEMPOTENCY_KEY_CONFLICT')
    expect(await codeOf(cancelMockOrder(BUYER, 4, key))).toBe('CANCEL_IDEMPOTENCY_KEY_CONFLICT')
    expect(snapshotOf(2)).toEqual(before)

    const theirs = await placePaid([[1, 1]], OTHER_BUYER)
    expect(await codeOf(cancelMockOrder(BUYER, theirs.orderId, key))).toBe('ORDER_NOT_FOUND')
  })

  it('다른 회원의 환불에 묶인 취소 멱등 키로 자기 주문을 취소하면 그 회원의 결과가 아닌 자기 취소를 받는다', async () => {
    const theirs = await placePaid([[2, 1]], OTHER_BUYER)
    const key = cancelKey()
    const theirResult = await cancelMockOrder(OTHER_BUYER, theirs.orderId, key)
    const { orderId, totalPrice } = await placePaid([[1, 2]])

    const mine = await cancelMockOrder(BUYER, orderId, key)

    expect(mine).toEqual({ orderId, status: 'CANCELED', refundStatus: 'PENDING', refundedAmount: totalPrice, remainingAmount: 0 })
    expect(mine).not.toEqual(theirResult)
    expect(await cancelMockOrder(OTHER_BUYER, theirs.orderId, key)).toEqual(theirResult)
  })

  it('같은 키의 두 취소를 함께 보내면 둘 다 같은 결과이고 환불과 재고가 한 번만 바뀐다', async () => {
    const { orderId, totalPrice } = await placePaid([[1, 2]])
    const key = cancelKey()

    const [first, second] = await Promise.all([cancelMockOrder(BUYER, orderId, key), cancelMockOrder(BUYER, orderId, key)])

    expect(first).toEqual(second)
    expect(first.refundedAmount).toBe(totalPrice)
    expect(attemptsOf(orderId)[0].refunds).toHaveLength(1)
    expect(stocks()).toEqual(INITIAL_STOCKS)
  })

  it('다른 키의 두 취소를 함께 보내면 하나만 받아들여지고 나머지는 취소할 수 없는 주문이며 환불과 재고가 한 번만 바뀐다', async () => {
    const { orderId, totalPrice } = await placePaid([[1, 2]])

    const results = await Promise.allSettled([
      cancelMockOrder(BUYER, orderId, cancelKey()),
      cancelMockOrder(BUYER, orderId, cancelKey()),
    ])

    const accepted = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(accepted).toHaveLength(1)
    expect(rejected.map((r) => (r.reason as OrderError).code)).toEqual(['ORDER_NOT_CANCELLABLE'])
    expect(attemptsOf(orderId)[0].refunds.map((r) => r.amount)).toEqual([totalPrice])
    expect(stocks()).toEqual(INITIAL_STOCKS)
  })

  it('전부 취소한 주문의 앞 실패 시도에서 승인이 늦게 드러나면 그 시도는 받아들이지 않음이 되고 불성립 환불이 그 승인 금액으로 생긴다', async () => {
    const { orderId, totalPrice } = await createMockOrder(BUYER, bodyOf([[1, 2]]), newKey())
    await pay(orderId, 'FAILED_WITH_REASON')
    await pay(orderId, 'SUCCEEDED')
    await cancelMockOrder(BUYER, orderId, cancelKey())

    rejectMockPaymentAttempt(attemptsOf(orderId)[0])

    expect(attemptsOf(orderId)[0].payment.status).toBe('REJECTED')
    expect(await shownAs(orderId)).toEqual({
      historyStatus: 'CANCELED',
      cancelRefund: { amount: totalPrice, status: 'PENDING' },
      rejectedRefund: { amount: totalPrice, status: 'PENDING' },
    })
    expect((await getMockOrderDetail(BUYER, orderId)).items.every((i) => i.cancelledQuantity === i.quantity)).toBe(true)
  })
})
