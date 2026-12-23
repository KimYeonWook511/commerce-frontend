import { ORDER_SOURCES, type InProgressOrder, type OrderItem, type OrderSource } from '../../api/orders'

export const ORDER_SHEET_PATH = '/order-sheet'

/** 주문서를 여는 곳이 방문 기록의 state에 싣는 값이다. */
export interface OrderSheetState {
  items: OrderItem[]
  orderSource: OrderSource
  /** 상품을 고른 회원. 방문 기록은 회원이 바뀌어도 남아, 다른 회원이 쓰지 못하게 함께 싣는다 */
  memberId: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const toItem = (item: unknown): OrderItem | null => {
  if (!isRecord(item)) return null
  const { productId, quantity } = item
  if (!isPositiveInteger(productId) || !isPositiveInteger(quantity) || quantity > 99) return null
  return { productId, quantity }
}

/**
 * 방문 기록의 state다. 상품이 없거나, 같은 상품이 두 번 들었거나, 값이 어긋나면 `null`이다.
 * 지금 회원인 `currentMemberId`가 고른 상품이 아니어도 `null`이다.
 */
export const parseOrderSheetState = (state: unknown, currentMemberId: number | undefined): OrderSheetState | null => {
  if (!isRecord(state) || !Array.isArray(state.items) || state.items.length === 0) return null
  const { memberId } = state
  if (!isPositiveInteger(memberId) || memberId !== currentMemberId) return null
  if (!(ORDER_SOURCES as readonly unknown[]).includes(state.orderSource)) return null
  const items = state.items.map(toItem)
  if (items.some((item) => item === null)) return null
  const parsed = items as OrderItem[]
  if (new Set(parsed.map((item) => item.productId)).size !== parsed.length) return null
  return { items: parsed, orderSource: state.orderSource as OrderSource, memberId }
}

/** 다시 주문하기로 열 주문서의 state다. 진행 중인 주문의 품목과 주문 경로를 그대로 쓴다. */
export const reorderOf = (order: InProgressOrder, memberId: number): OrderSheetState => ({
  items: order.items.map(({ productId, quantity }) => ({ productId, quantity })),
  orderSource: order.orderSource,
  memberId,
})

/** 결제 부품이 결제 결과 화면으로 갈 때 방문 기록의 state에 싣는 값이다. */
export interface PaymentResultState {
  reorder: OrderSheetState
}

/** 결제 결과 화면이 받은 방문 기록의 state에서 다시 주문할 상품이다. 주문서의 state 조건을 어기면 `null`이다. */
export const parseReorderState = (state: unknown, currentMemberId: number | undefined): OrderSheetState | null =>
  isRecord(state) ? parseOrderSheetState(state.reorder, currentMemberId) : null
