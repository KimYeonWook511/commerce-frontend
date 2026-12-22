import { type RefundSummary } from '../../api/orders'
import { REFUND_STATUS_LABELS, formatWon } from './orderHistoryFormat'

const KIND_LABELS = { cancel: '취소 환불', rejected: '불성립 환불' } as const

interface RefundLineProps {
  kind: keyof typeof KIND_LABELS
  refund: RefundSummary
}

/** "취소 환불 12,000원 · 환불 진행 중"처럼 환불 하나를 한 줄로 보인다. */
export default function RefundLine({ kind, refund }: RefundLineProps) {
  return (
    <p className="text-sm">
      {`${KIND_LABELS[kind]} ${formatWon(refund.amount)} · ${REFUND_STATUS_LABELS[refund.status]}`}
    </p>
  )
}
