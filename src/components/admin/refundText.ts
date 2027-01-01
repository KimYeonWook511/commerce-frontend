import type { AdminRefund, RefundReviewReason } from '../../api/admin/refunds'

const REVIEW_REASON_LABELS: Record<RefundReviewReason, string> = {
  NOT_COMPLETED: '결제사의 거절 없이 완료되지 않음',
  PG_REJECTED: '결제사가 거절함',
}

/** 운영자 환불 대상인 이유다. 결제사가 거절했고 거절 사유가 있으면 받은 문장 그대로 붙인다. */
export const reviewTextOf = ({ reviewReason, rejectReason }: Pick<AdminRefund, 'reviewReason' | 'rejectReason'>) => {
  const label = REVIEW_REASON_LABELS[reviewReason]
  return reviewReason === 'PG_REJECTED' && rejectReason ? `${label}: ${rejectReason}` : label
}
