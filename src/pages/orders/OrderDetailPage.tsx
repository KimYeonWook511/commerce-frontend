import { Link, useParams } from 'react-router-dom'
import { OrderError, type OrderHistoryDetail } from '../../api/orders'
import PageLayout from '../../components/layout/PageLayout'
import CancelOrderControl from '../../components/order/CancelOrderControl'
import OrderHistoryBadge from '../../components/order/OrderHistoryBadge'
import OrderHistoryNotice from '../../components/order/OrderHistoryNotice'
import RefundLine from '../../components/order/RefundLine'
import { formatOrderedAt, formatWon } from '../../components/order/orderHistoryFormat'
import { orderIdOf } from '../../components/order/orderIdParam'
import { useShowCancelResult, type TrackCancel } from '../../components/order/useShowCancelResult'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'
import { useCancelOrder, useOrderDetail, type CancelOrderOutcome } from '../../hooks/useOrders'

function OrdersLink() {
  return (
    <Link to="/orders" className="text-sm font-medium underline">
      주문 내역
    </Link>
  )
}

function Message({ text, onReload }: { text: string; onReload?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 py-20 text-center">
      <p className="text-(--color-muted)">{text}</p>
      {onReload && (
        <Button variant="secondary" onClick={onReload}>
          다시 불러오기
        </Button>
      )}
      <OrdersLink />
    </div>
  )
}

interface OrderDetailProps {
  order: OrderHistoryDetail
  cancel: (orderId: number) => Promise<CancelOrderOutcome>
  trackCancel: TrackCancel
  isCancelling: boolean
}

function OrderDetail({ order, cancel, trackCancel, isCancelling }: OrderDetailProps) {
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-sm">주문 번호 {order.orderId}</span>
            <span className="text-sm text-(--color-muted)">{formatOrderedAt(order.orderedAt)}</span>
          </div>
          <OrderHistoryBadge status={order.historyStatus} />
        </div>
        <OrderHistoryNotice status={order.historyStatus} />
      </section>

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-(--color-border) text-left text-(--color-muted)">
            <th className="py-2 font-normal">상품</th>
            <th className="py-2 font-normal text-right">단가</th>
            <th className="py-2 font-normal text-right">주문 수량</th>
            <th className="py-2 font-normal text-right">취소된 수량</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item) => (
            <tr key={item.orderItemId} className="border-b border-(--color-border)">
              <td className="py-2">{item.productName}</td>
              <td className="py-2 text-right">{formatWon(item.unitPrice)}</td>
              <td className="py-2 text-right">{item.quantity}</td>
              <td className="py-2 text-right">{item.cancelledQuantity}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="flex flex-col gap-2">
        <p className="flex justify-between text-sm font-semibold">
          <span>주문 금액</span>
          <span>{formatWon(order.totalPrice)}</span>
        </p>
        {order.cancelRefund && <RefundLine kind="cancel" refund={order.cancelRefund} />}
        {order.rejectedRefund && <RefundLine kind="rejected" refund={order.rejectedRefund} />}
      </section>

      <div className="flex items-center justify-between border-t border-(--color-border) pt-4">
        <OrdersLink />
        {order.historyStatus === 'PAID' && (
          <CancelOrderControl
            orderId={order.orderId}
            cancel={cancel}
            trackCancel={trackCancel}
            isSending={isCancelling}
          />
        )}
      </div>
    </div>
  )
}

function OrderDetailSection({ orderId }: { orderId: number }) {
  const detail = useOrderDetail(orderId)
  // 다시 조회가 실패해 주문이 내려가도 결과를 모르는 취소의 취소 멱등 키를 잃지 않게 여기서 부른다.
  const { cancel, isSending, rejectedCode: cancelRejectedCode } = useCancelOrder()
  const trackCancel = useShowCancelResult()

  // 계약에 없는 값은 짐작하지 않고 오류 화면을 보인다. 로그인 필요 응답은 아직 그 밖과 같이 다룬다.
  if (detail.isOther || detail.rejectedCode === 'UNAUTHORIZED') throw detail.error
  // 취소의 다른 거절은 toast로 알리고, 로그인 필요 응답만 오류 화면으로 넘긴다.
  if (cancelRejectedCode === 'UNAUTHORIZED') throw new OrderError('UNAUTHORIZED')

  if (detail.isPending || (detail.isError && detail.isFetching)) {
    return (
      <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
        <Spinner />
      </div>
    )
  }
  if (detail.rejectedCode === 'ORDER_NOT_FOUND') return <Message text="주문을 찾을 수 없습니다." />
  if (detail.rejectedCode === 'INVALID_REQUEST') return <Message text="요청이 잘못됐습니다." />
  // 보이던 주문을 다시 조회하다 실패해도 지난 값과 주문 취소를 치운다.
  if (detail.isError || !detail.data) {
    return <Message text="주문을 불러오지 못했습니다." onReload={() => void detail.refetch()} />
  }
  return <OrderDetail order={detail.data} cancel={cancel} trackCancel={trackCancel} isCancelling={isSending} />
}

export default function OrderDetailPage() {
  const { orderId } = useParams<{ orderId: string }>()

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl">
        <h1 className="mb-6 text-xl font-bold">주문 상세</h1>
        <OrderDetailSection orderId={orderIdOf(orderId)} />
      </div>
    </PageLayout>
  )
}
