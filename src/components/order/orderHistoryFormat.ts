import { type RefundStatus } from '../../api/orders'

const pad = (n: number) => String(n).padStart(2, '0')

/** 받은 시각을 이 기기의 시간대로 `yyyy.MM.dd HH:mm`으로 쓴다. */
export function formatOrderedAt(orderedAt: string): string {
  const time = new Date(orderedAt)
  const date = `${time.getFullYear()}.${pad(time.getMonth() + 1)}.${pad(time.getDate())}`
  return `${date} ${pad(time.getHours())}:${pad(time.getMinutes())}`
}

/** `12,000원` */
export const formatWon = (amount: number): string => `${amount.toLocaleString('ko-KR')}원`

export const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  PENDING: '환불 진행 중',
  SUCCEEDED: '환불 완료',
}
