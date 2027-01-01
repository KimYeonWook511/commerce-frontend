import type { AdminRefund } from '../../api/admin/refunds'
import { formatOrderedAt, formatWon } from '../order/orderHistoryFormat'
import { reviewTextOf } from './refundText'

function RefundRow({ refund }: { refund: AdminRefund }) {
  const { orderId, paymentNumber, refundedAmount, openedAt } = refund

  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-medium">주문 {orderId}</span>
        <span className="font-semibold">{formatWon(refundedAmount)}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-(--color-muted)">
        <span>{formatOrderedAt(openedAt)}</span>
        <span className="min-w-0 break-words">결제 번호 {paymentNumber}</span>
      </div>
      <p className="mt-1 break-words">{reviewTextOf(refund)}</p>
    </li>
  )
}

/** 받은 순서대로 보인다. */
export default function RefundList({ refunds }: { refunds: AdminRefund[] }) {
  return (
    <ul className="divide-y divide-(--color-border) border-y border-(--color-border)">
      {refunds.map((refund) => (
        <RefundRow key={refund.refundId} refund={refund} />
      ))}
    </ul>
  )
}
