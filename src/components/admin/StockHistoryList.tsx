import type { AdminStockHistory } from '../../api/admin/stocks'
import { formatOrderedAt } from '../order/orderHistoryFormat'
import { STOCK_REASON_LABELS } from './stockText'

const changedByOf = ({ operator, orderId }: AdminStockHistory) =>
  operator ? `${operator.username}(회원 ${operator.memberId})` : `주문 ${orderId}`

function HistoryRow({ history }: { history: AdminStockHistory }) {
  const { changedAt, changeQuantity, stockQuantity, reason, memo } = history

  return (
    <li className="py-3 text-sm">
      <div className="flex items-baseline gap-2">
        <span className="font-medium">{STOCK_REASON_LABELS[reason]}</span>
        <span className={`font-semibold ${changeQuantity > 0 ? 'text-green-700' : 'text-red-600'}`}>
          {changeQuantity > 0 && '+'}
          {changeQuantity.toLocaleString()}
        </span>
        <span className="ml-auto shrink-0">재고 {stockQuantity.toLocaleString()}개</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-(--color-muted)">
        <span>{formatOrderedAt(changedAt)}</span>
        <span className="min-w-0 break-words">{changedByOf(history)}</span>
      </div>
      {memo !== null && <p className="mt-1 break-words">{memo}</p>}
    </li>
  )
}

/** 받은 순서대로 보인다. */
export default function StockHistoryList({ histories }: { histories: AdminStockHistory[] }) {
  return (
    <ul className="divide-y divide-(--color-border) border-y border-(--color-border)">
      {histories.map((history, index) => (
        // 이력에는 번호가 없고, 줄은 상태를 갖지 않는다.
        <HistoryRow key={index} history={history} />
      ))}
    </ul>
  )
}
