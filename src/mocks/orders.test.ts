import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderError, type CreateOrderRequest, type OrderItem } from '../api/orders'
import {
  MOCK_ORDER_OUTCOMES,
  MOCK_PAYMENT_DEADLINES,
  abandonMockOrder,
  createMockOrder,
  findMockOrder,
  getMockInProgressOrder,
  getMockOrderOptions,
  getMockOrders,
  resetMockOrders,
  setMockOrderOptions,
  subscribeMockOrderOptions,
} from './orders'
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

describe('주문 내역', () => {
  it('처음 있는 결제 완료 주문 두 건은 회원마다 있고 주문 번호가 다르다', async () => {
    const mine = await getMockOrders(BUYER, null)
    const theirs = await getMockOrders(OTHER_BUYER, null)

    expect(mine.orders.map((o) => [o.status, o.paymentStatus, o.itemCount])).toEqual([
      ['PAID', 'SUCCEEDED', 2],
      ['PAID', 'SUCCEEDED', 1],
    ])
    expect(theirs.orders.map((o) => [o.status, o.itemCount])).toEqual([
      ['PAID', 2],
      ['PAID', 1],
    ])
    const mineIds = mine.orders.map((o) => o.orderId)
    expect(theirs.orders.every((o) => !mineIds.includes(o.orderId))).toBe(true)
  })

  it('자기 주문만 최신순으로 있다', async () => {
    const mine = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    const theirs = await createMockOrder(OTHER_BUYER, bodyOf([[2, 1]]), newKey())

    const myIds = (await getMockOrders(BUYER, null)).orders.map((o) => o.orderId)
    expect(myIds[0]).toBe(mine.orderId)
    expect(myIds).toHaveLength(3)
    expect(myIds).not.toContain(theirs.orderId)
    expect((await getMockOrders(OTHER_BUYER, null)).orders.map((o) => o.orderId)).not.toContain(mine.orderId)
  })

  it('회원이 바뀌면 앞 회원의 진행 중인 주문과 주문 내역의 주문이 없다', async () => {
    const mine = await createMockOrder(BUYER, bodyOf([[1, 1]]), newKey())
    const myHistory = (await getMockOrders(BUYER, null)).orders.map((o) => o.orderId)

    expect(await getMockInProgressOrder(OTHER_BUYER)).toBeNull()
    const theirHistory = (await getMockOrders(OTHER_BUYER, null)).orders.map((o) => o.orderId)
    expect(theirHistory).not.toContain(mine.orderId)
    expect(theirHistory.some((id) => myHistory.includes(id))).toBe(false)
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
    await getMockOrders(BUYER, null)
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
    expect((await getMockOrders(BUYER, null)).orders[0]).toMatchObject({ orderId, status: 'CANCELED' })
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
    const [paid] = (await getMockOrders(BUYER, null)).orders

    await expectNothingChanged(abandonMockOrder(BUYER, paid.orderId), 'ORDER_ALREADY_PAID')
    expect((await getMockOrders(BUYER, null)).orders[0]).toMatchObject({ orderId: paid.orderId, status: 'PAID' })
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
    const [paid] = (await getMockOrders(OTHER_BUYER, null)).orders.filter((o) => o.status === 'PAID')
    const canceled = await placeOrder([[2, 1]], 'third@example.com')
    await abandonMockOrder('third@example.com', canceled.orderId)

    for (const orderId of [inProgress.orderId, paid.orderId, canceled.orderId]) {
      await expectNothingChanged(abandonMockOrder(BUYER, orderId), 'ORDER_NOT_FOUND')
    }
    expect(await inProgress.statusNow()).toBe('INIT')
    expect(await getMockInProgressOrder(OTHER_BUYER)).toMatchObject({ orderId: inProgress.orderId })
    expect((await getMockOrders(OTHER_BUYER, null)).orders.find((o) => o.orderId === paid.orderId)).toMatchObject({
      status: 'PAID',
    })
    expect(await getMockInProgressOrder(BUYER)).toBeNull()
  })
})
