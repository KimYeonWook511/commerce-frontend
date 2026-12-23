import { describe, expect, it } from 'vitest'
import { type InProgressOrder } from '../../api/orders'
import { parseOrderSheetState, reorderOf } from './orderSheet'

const BUYER_ID = 7
const SHEET_WITHOUT_MEMBER = { items: [{ productId: 1, quantity: 2 }], orderSource: 'CART' } as const
const SHEET = { ...SHEET_WITHOUT_MEMBER, memberId: BUYER_ID }

describe('주문서의 상품', () => {
  it('고른 회원이 읽으면 그대로 돌려준다', () => {
    expect(parseOrderSheetState(SHEET, BUYER_ID)).toEqual(SHEET)
  })

  it('다른 회원이 읽거나 로그인하지 않았으면 없는 것으로 본다', () => {
    expect(parseOrderSheetState(SHEET, 8)).toBeNull()
    expect(parseOrderSheetState(SHEET, undefined)).toBeNull()
  })

  it('회원 번호가 없으면 지금 회원의 것으로 보지 않는다', () => {
    expect(parseOrderSheetState(SHEET_WITHOUT_MEMBER, BUYER_ID)).toBeNull()
    expect(parseOrderSheetState(SHEET_WITHOUT_MEMBER, undefined)).toBeNull()
  })

  it.each([0, -1, 1.5, Number.NaN, '7', null])('회원 번호가 양의 정수가 아닌 %s면 없는 것으로 본다', (memberId) => {
    expect(parseOrderSheetState({ ...SHEET, memberId }, BUYER_ID)).toBeNull()
    expect(parseOrderSheetState({ ...SHEET, memberId }, memberId as number)).toBeNull()
  })
})

it('다시 주문할 상품에 진행 중인 주문의 상품·수량·주문 경로와 고른 회원의 번호를 싣는다', () => {
  const order = {
    orderId: 3,
    orderSource: 'CART',
    items: [{ productId: 1, productName: '오버핏 코튼 티셔츠', quantity: 2 }],
  } as InProgressOrder

  expect(reorderOf(order, BUYER_ID)).toEqual(SHEET)
})
