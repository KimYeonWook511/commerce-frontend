import { type OrderHistoryStatus } from '../../api/orders'
import Badge from '../ui/Badge'

const BADGES: Record<OrderHistoryStatus, { label: string; variant: 'default' | 'success' | 'danger' }> = {
  PENDING: { label: '확인 중', variant: 'default' },
  PAID: { label: '결제 완료', variant: 'success' },
  CANCELED: { label: '전부 취소', variant: 'danger' },
  REJECTED: { label: '결제 불성립', variant: 'danger' },
}

/** 주문 내역 구분의 배지 */
export default function OrderHistoryBadge({ status }: { status: OrderHistoryStatus }) {
  const badge = BADGES[status]
  return <Badge variant={badge.variant}>{badge.label}</Badge>
}
