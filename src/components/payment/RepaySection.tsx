import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { type InProgressOrder } from '../../api/orders'
import { useInProgressOrder } from '../../hooks/useOrders'
import ReorderLink from '../order/ReorderLink'
import { type OrderSheetState } from '../order/orderSheet'
import Spinner from '../ui/Spinner'
import OrderSummary from './OrderSummary'
import PaymentStarter from './PaymentStarter'

interface RepaySectionProps {
  orderId: number
  onActiveChange: (active: boolean) => void
  /** 다시 결제할 주문이 없을 때 다시 주문할 상품. 들고 있지 않으면 `null`이다 */
  reorder: OrderSheetState | null
}

/** 결제 결과 화면에서 결과와 나눠 주소의 주문을 보이고 그 자리에서 다시 결제한다. */
export default function RepaySection({ orderId, onActiveChange, reorder }: RepaySectionProps) {
  const headingId = useId()
  const { data, isFetchedAfterMount, isError } = useInProgressOrder(true)
  /** 다시 결제할 수 있다고 보인 주문. 결제창을 연 뒤 주문 조회의 결과가 바뀌어도 결제 부품과 결제창을 그대로 둔다 */
  const [shownOrder, setShownOrder] = useState<InProgressOrder | null>(null)

  // 앞서 cache에 남은 결과로 판단하지 않고 이 부분을 연 뒤의 조회를 기다린다.
  const settled = isFetchedAfterMount && !isError
  const order = settled && data?.orderId === orderId ? data : null
  if (shownOrder === null && order) setShownOrder(order)

  let content
  if (shownOrder) {
    content = (
      <div className="flex flex-col gap-4">
        <OrderSummary order={shownOrder} />
        <PaymentStarter order={shownOrder} label="다시 결제하기" onActiveChange={onActiveChange} />
      </div>
    )
  } else if (isFetchedAfterMount && isError) {
    content = <p className="text-sm text-(--color-muted)">주문을 불러오지 못했습니다.</p>
  } else if (!settled) {
    content = (
      <div role="status" aria-label="주문을 불러오는 중" className="flex justify-center py-6">
        <Spinner />
      </div>
    )
  } else {
    content = (
      <div className="flex flex-col gap-2 text-sm">
        <p className="text-(--color-muted)">다시 결제할 수 있는 주문이 없습니다.</p>
        <div className="flex gap-4">
          {reorder && <ReorderLink reorder={reorder} />}
          <Link to="/orders" className="font-medium underline">
            주문 내역
          </Link>
          <Link to="/" className="font-medium underline">
            상품 목록
          </Link>
        </div>
      </div>
    )
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-lg font-bold">
        다시 결제
      </h2>
      {content}
    </section>
  )
}
