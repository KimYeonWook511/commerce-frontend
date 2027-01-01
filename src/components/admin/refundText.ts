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

export const completedMessageOf = (orderId: number) => `주문 ${orderId}의 환불이 완료됐습니다.`
export const pendingMessageOf = (orderId: number) => `주문 ${orderId}의 환불이 아직 완료되지 않았습니다.`
export const notRetryableMessageOf = (orderId: number) => `주문 ${orderId}: 운영자 환불할 수 없는 환불입니다.`
export const unknownMessageOf = (orderId: number) => `주문 ${orderId}의 환불이 완료됐는지 확인하지 못했습니다.`
export const forbiddenMessageOf = (orderId: number) => `주문 ${orderId}: 권한이 없어 환불을 요청하지 못했습니다.`

export const UNKNOWN_GUIDE = '환불 관리에 남아 있으면 다시 요청할 수 있습니다.'
