import { validate as isUuid } from 'uuid'
import { parseOrderCancelResult, type OrderCancelResult } from '../../api/orders'

export const cancelResultPath = (orderId: number): string => `/orders/${orderId}/cancel-result`

/** 취소 결과 화면을 여는 곳이 방문 기록의 state에 싣는 값이다. */
export interface CancelResultState {
  /** 이번 방문을 가리키는 UUID */
  visitId: string
  /** 방금 받은 취소 응답. 화면이 한 번 옮겨 쓰고 방문 기록에서 지운다 */
  result?: OrderCancelResult
}

/** 방문 값이 UUID가 아니면 `null`이다. 취소 응답의 모양이 어긋나거나 `orderId`의 것이 아니면 응답만 없는 것으로 본다. */
export const parseCancelResultState = (state: unknown, orderId: number): CancelResultState | null => {
  if (typeof state !== 'object' || state === null) return null
  const { visitId, result } = state as Record<string, unknown>
  if (typeof visitId !== 'string' || !isUuid(visitId)) return null
  const parsed = parseOrderCancelResult(result, orderId)
  return parsed ? { visitId, result: parsed } : { visitId }
}
