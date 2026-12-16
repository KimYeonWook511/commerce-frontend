import { type OrderHistoryStatus } from '../../api/orders'

const NOTICES: Partial<Record<OrderHistoryStatus, string>> = {
  PENDING: '결제 결과를 확인하고 있습니다.',
  REJECTED: '결제가 성립하지 않았습니다. 빠져나간 금액은 돌려드립니다.',
}

/** 확인 중과 결제 불성립인 주문에만 그 구분의 안내를 보인다. */
export default function OrderHistoryNotice({ status }: { status: OrderHistoryStatus }) {
  const notice = NOTICES[status]
  if (!notice) return null
  return <p className="text-sm text-(--color-muted)">{notice}</p>
}
