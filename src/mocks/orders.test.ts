import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderError } from '../api/orders'
import {
  MOCK_REFUND_MS,
  addMockOrder,
  cancelMockOrder,
  findMockOrder,
  getMockOrderDetail,
  getMockOrderHistory,
  resetMockOrders,
  type NewMockOrder,
} from './orders'
import { changeMockProduct, resetMockProducts } from './products'

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'
const DAY = 86_400_000

beforeEach(() => {
  vi.useFakeTimers()
  resetMockOrders()
  resetMockProducts()
})

afterEach(() => {
  vi.useRealTimers()
})

async function codeOf(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(OrderError)
  return (error as OrderError).code
}

type Statuses = NewMockOrder['attempts'][number]['status'][]

/** 결제 시도의 결과가 차례로 `statuses`인 주문을 더한다. 비었으면 결제하지 않은 주문이다. */
const place = (lines: NewMockOrder['lines'], statuses: Statuses, email = BUYER) =>
  addMockOrder(email, { lines, attempts: statuses.map((status) => ({ status })) })

const placePaid = (lines: NewMockOrder['lines'], email = BUYER) => place(lines, ['SUCCEEDED'], email)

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
    const { orderId } = placePaid([[3, 1], [1, 2]])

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

  it.each<[string, Statuses]>([
    ['결제하지 않은', []],
    ['실패한 시도뿐인', ['FAILED', 'FAILED']],
  ])('%s 주문은 보이지 않는다', async (_, statuses) => {
    await expectHidden(place([[1, 1]], statuses).orderId)
  })

  it('확인 중 시도가 있으면 앞에 실패·받아들이지 않음 시도가 있어도 확인 중이고 불성립 환불이 함께 보인다', async () => {
    const { orderId, totalPrice } = place([[1, 1]], ['FAILED', 'REJECTED', 'PENDING'])

    expect(await shownAs(orderId)).toEqual({
      historyStatus: 'PENDING',
      cancelRefund: null,
      rejectedRefund: { amount: totalPrice, status: 'PENDING' },
    })
  })

  it('받아들이지 않음 시도 뒤의 시도가 실패로 끝나도 결제 불성립이다', async () => {
    const { orderId, totalPrice } = place([[1, 1]], ['REJECTED', 'FAILED'])

    expect(await shownAs(orderId)).toEqual({
      historyStatus: 'REJECTED',
      cancelRefund: null,
      rejectedRefund: { amount: totalPrice, status: 'PENDING' },
    })
  })

  it('앞 시도가 받아들이지 않음이어도 뒤 시도가 완료면 결제 완료이고 불성립 환불이 함께 보인다', async () => {
    const { orderId, totalPrice } = place([[1, 1]], ['REJECTED', 'SUCCEEDED'])

    expect(await shownAs(orderId)).toEqual({
      historyStatus: 'PAID',
      cancelRefund: null,
      rejectedRefund: { amount: totalPrice, status: 'PENDING' },
    })
  })

  it('받아들이지 않음 시도가 둘이면 불성립 환불이 두 돌려줄 금액의 합이다', async () => {
    const { orderId, totalPrice } = place([[1, 1]], ['REJECTED', 'REJECTED'])

    expect((await shownAs(orderId)).rejectedRefund).toEqual({ amount: totalPrice * 2, status: 'PENDING' })
  })

  it('새로 연 환불은 10초 전에는 진행 중이고 지나면 완료다', async () => {
    const { orderId } = place([[1, 1]], ['REJECTED'])

    await vi.advanceTimersByTimeAsync(MOCK_REFUND_MS - 1)
    expect((await shownAs(orderId)).rejectedRefund?.status).toBe('PENDING')

    await vi.advanceTimersByTimeAsync(1)
    expect((await shownAs(orderId)).rejectedRefund?.status).toBe('SUCCEEDED')
  })
})

describe('주문 내역 조회', () => {
  it('목록에 다른 회원의 주문이 없고, 서버가 준 적 없는 이어 볼 위치로 조회해도 자기의 보이는 주문만 나온다', async () => {
    const mine = (await getMockOrderHistory(BUYER)).orders.map((o) => o.orderId)
    const theirs = placePaid([[1, 1]], OTHER_BUYER)

    expect(mine).not.toContain(theirs.orderId)
    expect((await getMockOrderHistory(BUYER, theirs.orderId + 100)).orders.map((o) => o.orderId)).toEqual(mine)
    expect((await getMockOrderHistory(BUYER, theirs.orderId)).orders.map((o) => o.orderId)).toEqual(mine)
  })

  it('다른 회원의 네 구분 주문, 자기의 보이지 않는 주문, 없는 주문 번호의 주문 상세는 모두 찾을 수 없다', async () => {
    place([[1, 1]], ['PENDING'], OTHER_BUYER)
    const theirs = (await getMockOrderHistory(OTHER_BUYER)).orders
    expect(new Set(theirs.map((o) => o.historyStatus))).toEqual(new Set(['PENDING', 'PAID', 'CANCELED', 'REJECTED']))
    const invisible = place([[2, 1]], [])

    for (const orderId of [...theirs.map((o) => o.orderId), invisible.orderId, 9999]) {
      expect(await codeOf(getMockOrderDetail(BUYER, orderId))).toBe('ORDER_NOT_FOUND')
    }
  })

  it('나눠 조회하는 사이 새 주문이 결제 완료돼도, 앞서 보이던 주문이 한 번씩 늦게 만든 순서로 나온다', async () => {
    const latest = placePaid([[1, 1]])

    const first = await getMockOrderHistory(BUYER, null, 1)
    expect(first.orders.map((o) => o.orderId)).toEqual([latest.orderId])
    placePaid([[2, 1]])

    const seen = [...first.orders]
    let cursor = first.nextCursor
    while (cursor !== null) {
      const page = await getMockOrderHistory(BUYER, cursor, 2)
      seen.push(...page.orders)
      cursor = page.nextCursor
    }

    expect(seen.map((o) => o.orderId)).toEqual([latest.orderId, 5, 4, 3, 2, 1])
  })

  it('보이지 않는 주문이 사이에 있어도 요청한 개수만큼 나오고, 남은 주문이 그 개수와 같으면 이어 볼 위치가 없다', async () => {
    const ids: number[] = []
    for (const productId of [1, 2, 3]) {
      ids.push(placePaid([[productId, 1]]).orderId)
      place([[8, 1]], [])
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
    for (let i = 0; i < 16; i++) placePaid([[1, 1]])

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

  it('결제 시도가 여럿인 주문이 목록에 한 번만 나오고, 응답에 시도마다의 결과가 없다', async () => {
    const { orderId } = place([[1, 1]], ['REJECTED', 'FAILED', 'SUCCEEDED'])

    const { orders } = await getMockOrderHistory(BUYER)
    const detail = await getMockOrderDetail(BUYER, orderId)

    expect(orders.filter((o) => o.orderId === orderId)).toHaveLength(1)
    const entryKeys = ['orderId', 'orderedAt', 'totalPrice', 'productName', 'itemCount', 'historyStatus', 'cancelRefund', 'rejectedRefund']
    expect(orders.every((o) => Object.keys(o).sort().join() === [...entryKeys].sort().join())).toBe(true)
    expect(Object.keys(detail).sort()).toEqual([...entryKeys, 'items'].sort())
    expect(Object.keys(detail.items[0]).sort()).toEqual(
      ['orderItemId', 'productId', 'productName', 'unitPrice', 'quantity', 'cancelledQuantity'].sort(),
    )
  })

  it('여러 상품 주문의 품목은 주문할 때의 순서다', async () => {
    const { orderId } = placePaid([[3, 1], [1, 2], [2, 1]])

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
    const { orderId } = placePaid([[1, 2]])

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

let keySeq = 0
const cancelKey = () => `cancel-${++keySeq}`

/** 그 주문을 본떠 둔다. 거부된 취소 뒤 그대로인지 비교한다. */
const snapshotOf = (orderId: number, email = BUYER) => structuredClone(findMockOrder(email, orderId))

const succeededRefundsOf = (orderId: number) =>
  findMockOrder(BUYER, orderId)!.attempts.find(({ status }) => status === 'SUCCEEDED')!.refunds

describe('주문 취소', () => {
  it('일부 취소한 처음부터 있는 주문을 취소하면 전부 취소가 되고, 불성립 환불은 그대로다', async () => {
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
    const { orderId, totalPrice } = placePaid([[1, 2]])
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
    const { orderId, totalPrice } = placePaid([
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
    const { orderId } = placePaid([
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

  it('이미 취소를 받아들인 주문에 다른 취소 멱등 키로 보내면 취소할 수 없는 주문이고 환불이 그대로다', async () => {
    const { orderId } = placePaid([[1, 2]])
    await cancelMockOrder(BUYER, orderId, cancelKey())
    const before = snapshotOf(orderId)

    expect(await codeOf(cancelMockOrder(BUYER, orderId, cancelKey()))).toBe('ORDER_NOT_CANCELLABLE')

    expect(snapshotOf(orderId)).toEqual(before)
  })

  it('결제 완료가 아닌 주문은 확인 중·전부 취소·결제 불성립·보이지 않는 주문 모두 취소할 수 없는 주문이고 그대로다', async () => {
    const pending = place([[1, 1]], ['PENDING'])
    const hidden = place([[2, 1]], [])

    for (const orderId of [pending.orderId, hidden.orderId, 4, 5]) {
      const before = snapshotOf(orderId)
      expect(await codeOf(cancelMockOrder(BUYER, orderId, cancelKey()))).toBe('ORDER_NOT_CANCELLABLE')
      expect(snapshotOf(orderId)).toEqual(before)
    }
  })

  it('취소 멱등 키가 1~64자가 아니거나 주문 번호가 양의 정수가 아니면 주문이 있는지보다 먼저 잘못된 요청이다', async () => {
    const { orderId } = placePaid([[1, 1]], OTHER_BUYER)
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

  it('다른 회원의 결제 완료 주문과 없는 주문은 찾을 수 없고, 그 주문의 취소된 수량과 환불이 그대로다', async () => {
    const { orderId } = placePaid([[1, 2]], OTHER_BUYER)
    const before = snapshotOf(orderId, OTHER_BUYER)

    expect(await codeOf(cancelMockOrder(BUYER, orderId, cancelKey()))).toBe('ORDER_NOT_FOUND')
    expect(await codeOf(cancelMockOrder(BUYER, 9999, cancelKey()))).toBe('ORDER_NOT_FOUND')

    expect(snapshotOf(orderId, OTHER_BUYER)).toEqual(before)
    expect((await shownAs(orderId, OTHER_BUYER)).historyStatus).toBe('PAID')
  })

  it('다른 회원의 결제 전·취소된 주문도, 주인이 그 주문의 취소에 쓴 키를 실은 취소도 찾을 수 없고 그 주문과 환불이 그대로다', async () => {
    const canceled = placePaid([[1, 2]], OTHER_BUYER)
    const theirKey = cancelKey()
    await cancelMockOrder(OTHER_BUYER, canceled.orderId, theirKey)
    const unpaid = place([[2, 1]], [], OTHER_BUYER)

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

    const theirs = placePaid([[1, 1]], OTHER_BUYER)
    expect(await codeOf(cancelMockOrder(BUYER, theirs.orderId, key))).toBe('ORDER_NOT_FOUND')
  })

  it('다른 회원의 환불에 묶인 취소 멱등 키로 자기 주문을 취소하면 그 회원의 결과가 아닌 자기 취소를 받는다', async () => {
    const theirs = placePaid([[2, 1]], OTHER_BUYER)
    const key = cancelKey()
    const theirResult = await cancelMockOrder(OTHER_BUYER, theirs.orderId, key)
    const { orderId, totalPrice } = placePaid([[1, 2]])

    const mine = await cancelMockOrder(BUYER, orderId, key)

    expect(mine).toEqual({ orderId, status: 'CANCELED', refundStatus: 'PENDING', refundedAmount: totalPrice, remainingAmount: 0 })
    expect(mine).not.toEqual(theirResult)
    expect(await cancelMockOrder(OTHER_BUYER, theirs.orderId, key)).toEqual(theirResult)
  })

  it('같은 키의 두 취소를 함께 보내면 둘 다 같은 결과이고 환불이 한 번만 열린다', async () => {
    const { orderId, totalPrice } = placePaid([[1, 2]])
    const key = cancelKey()

    const [first, second] = await Promise.all([cancelMockOrder(BUYER, orderId, key), cancelMockOrder(BUYER, orderId, key)])

    expect(first).toEqual(second)
    expect(first.refundedAmount).toBe(totalPrice)
    expect(succeededRefundsOf(orderId)).toHaveLength(1)
  })

  it('다른 키의 두 취소를 함께 보내면 하나만 받아들여지고 나머지는 취소할 수 없는 주문이며 환불이 한 번만 열린다', async () => {
    const { orderId, totalPrice } = placePaid([[1, 2]])

    const results = await Promise.allSettled([
      cancelMockOrder(BUYER, orderId, cancelKey()),
      cancelMockOrder(BUYER, orderId, cancelKey()),
    ])

    const accepted = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(accepted).toHaveLength(1)
    expect(rejected.map((r) => (r.reason as OrderError).code)).toEqual(['ORDER_NOT_CANCELLABLE'])
    expect(succeededRefundsOf(orderId).map((r) => r.amount)).toEqual([totalPrice])
  })
})
