import { useState } from 'react'
import type { AdminRefund } from '../../api/admin/refunds'
import { formatOrderedAt, formatWon } from '../order/orderHistoryFormat'
import Button from '../ui/Button'
import ConfirmDialog from '../ui/ConfirmDialog'
import { reviewTextOf } from './refundText'

const REQUEST_LABEL = '운영자 환불'

interface RefundRowProps {
  refund: AdminRefund
  isSending: boolean
  onSelect: () => void
}

function RefundRow({ refund, isSending, onSelect }: RefundRowProps) {
  const { orderId, paymentNumber, refundedAmount, openedAt } = refund

  return (
    <li className="flex items-center gap-3 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="font-medium">주문 {orderId}</span>
          <span className="font-semibold">{formatWon(refundedAmount)}</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 text-(--color-muted)">
          <span>{formatOrderedAt(openedAt)}</span>
          <span className="min-w-0 break-words">결제 번호 {paymentNumber}</span>
        </div>
        <p className="mt-1 break-words">{reviewTextOf(refund)}</p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        loading={isSending}
        aria-label={`주문 ${orderId} ${REQUEST_LABEL}`}
        onClick={onSelect}
        className="shrink-0"
      >
        {REQUEST_LABEL}
      </Button>
    </li>
  )
}

function RefundSummary({ refund }: { refund: AdminRefund }) {
  const rows = [
    ['주문 번호', refund.orderId],
    ['환불 금액', formatWon(refund.refundedAmount)],
    ['결제 번호', refund.paymentNumber],
    ['열린 때', formatOrderedAt(refund.openedAt)],
    ['이유', reviewTextOf(refund)],
  ]

  return (
    <dl className="flex flex-col gap-1">
      {rows.map(([name, value]) => (
        <div key={name} className="flex gap-3">
          <dt className="w-16 shrink-0 text-(--color-muted)">{name}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

interface RefundListProps {
  refunds: AdminRefund[]
  isSending: (refundId: number) => boolean
  /** 확인 창에서 확인하면 창을 연 때의 환불로 부른다 */
  onRequest: (refund: AdminRefund) => void
}

/** 받은 순서대로 보인다. */
export default function RefundList({ refunds, isSending, onRequest }: RefundListProps) {
  /** 확인 창을 연 때의 환불. 창이 닫혀 있으면 `null`이다 */
  const [confirming, setConfirming] = useState<AdminRefund | null>(null)

  return (
    <>
      <ul className="divide-y divide-(--color-border) border-y border-(--color-border)">
        {refunds.map((refund) => (
          <RefundRow
            key={refund.refundId}
            refund={refund}
            isSending={isSending(refund.refundId)}
            onSelect={() => setConfirming(refund)}
          />
        ))}
      </ul>
      {confirming && (
        <ConfirmDialog
          title="운영자 환불을 요청할까요?"
          confirmLabel={REQUEST_LABEL}
          onConfirm={() => onRequest(confirming)}
          onClose={() => setConfirming(null)}
        >
          <RefundSummary refund={confirming} />
        </ConfirmDialog>
      )}
    </>
  )
}
