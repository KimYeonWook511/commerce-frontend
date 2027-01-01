import type { StockReason } from '../../api/admin/stocks'

export const STOCK_REASON_LABELS: Record<StockReason, string> = {
  INBOUND: '입고',
  DISPOSAL: '폐기',
  ADJUSTMENT: '조정',
  ORDER_CREATED: '주문 생성',
  ORDER_EXPIRED: '주문 만료',
  ORDER_ABANDONED: '기존 주문 포기',
  ORDER_CANCELED: '주문 취소',
}
