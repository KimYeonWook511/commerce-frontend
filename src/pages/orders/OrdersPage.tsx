import { motion } from 'framer-motion'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { OrderError, type OrderHistoryEntry } from '../../api/orders'
import PageLayout from '../../components/layout/PageLayout'
import CancelOrderControl from '../../components/order/CancelOrderControl'
import OrderHistoryBadge from '../../components/order/OrderHistoryBadge'
import OrderHistoryNotice from '../../components/order/OrderHistoryNotice'
import RefundLine from '../../components/order/RefundLine'
import { formatOrderedAt, formatWon } from '../../components/order/orderHistoryFormat'
import { useShowCancelResult, type TrackCancel } from '../../components/order/useShowCancelResult'
import Button from '../../components/ui/Button'
import EmptyState from '../../components/ui/EmptyState'
import Spinner from '../../components/ui/Spinner'
import { useCancelOrder, useOrderHistory, type CancelOrderOutcome } from '../../hooks/useOrders'

interface OrderCardProps {
  order: OrderHistoryEntry
  cancel: (orderId: number) => Promise<CancelOrderOutcome>
  trackCancel: TrackCancel
  isCancelling: boolean
}

/** 주문 정보 부분만 주문 상세 링크이고, 주문 취소는 링크 밖에 둔다. */
function OrderCard({ order, cancel, trackCancel, isCancelling }: OrderCardProps) {
  return (
    <article className="flex flex-col gap-3 border border-(--color-border) rounded-(--radius-lg) p-5">
      <div className="flex items-start justify-between gap-3">
        <Link to={`/orders/${order.orderId}`} className="flex flex-1 flex-col gap-1 hover:opacity-80">
          <span className="text-sm text-(--color-muted)">{formatOrderedAt(order.orderedAt)}</span>
          <span className="text-sm text-(--color-primary)">
            {order.productName}
            {order.itemCount > 1 && <span className="text-(--color-muted) ml-2">외 {order.itemCount - 1}건</span>}
          </span>
          <span className="text-sm font-semibold">{formatWon(order.totalPrice)}</span>
        </Link>
        <OrderHistoryBadge status={order.historyStatus} />
      </div>
      <OrderHistoryNotice status={order.historyStatus} />
      {order.historyStatus === 'CANCELED' && order.cancelRefund && (
        <RefundLine kind="cancel" refund={order.cancelRefund} />
      )}
      {order.rejectedRefund && <RefundLine kind="rejected" refund={order.rejectedRefund} />}
      {order.historyStatus === 'PAID' && (
        <div className="flex justify-end border-t border-(--color-border) pt-3">
          <CancelOrderControl
            orderId={order.orderId}
            cancel={cancel}
            trackCancel={trackCancel}
            isSending={isCancelling}
          />
        </div>
      )}
    </article>
  )
}

function Loading() {
  return (
    <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
      <Spinner />
    </div>
  )
}

function Reload({ message, onReload }: { message: string; onReload: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 py-20 text-center">
      <p className="text-(--color-muted)">{message}</p>
      <Button variant="secondary" onClick={onReload}>
        다시 불러오기
      </Button>
    </div>
  )
}

function OrderListSection() {
  const history = useOrderHistory()
  const { cancel, isSending, rejectedCode: cancelRejectedCode } = useCancelOrder()
  const trackCancel = useShowCancelResult()
  // 다시 조회하는 동안에는 isFetchNextPageError가 풀리므로, 마지막 실패가 더 보기였는지 기억해 둔다.
  const [moreFailed, setMoreFailed] = useState(false)

  // 계약에 없는 값은 짐작하지 않고 오류 화면을 보인다. 로그인 필요 응답은 아직 그 밖과 같이 다룬다.
  if (history.isOther || history.rejectedCode === 'UNAUTHORIZED') throw history.error
  // 취소의 다른 거절은 toast로 알리고, 로그인 필요 응답만 오류 화면으로 넘긴다.
  if (cancelRejectedCode === 'UNAUTHORIZED') throw new OrderError('UNAUTHORIZED')

  const { data, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError } = history
  if (!isFetching && moreFailed !== isFetchNextPageError) setMoreFailed(isFetchNextPageError)
  // 더 보기만 실패했으면 받은 주문을 그대로 둔다.
  const loadFailed = history.isError && !(isFetching ? moreFailed : isFetchNextPageError)
  const reload = () => void history.refetch()

  if (history.isPending || (loadFailed && isFetching)) return <Loading />
  if (loadFailed && history.rejectedCode === 'INVALID_REQUEST') return <Reload message="요청이 잘못됐습니다." onReload={reload} />
  if (loadFailed || !data) return <Reload message="주문 내역을 불러오지 못했습니다." onReload={reload} />

  const orders = data.pages.flatMap((page) => page.orders)

  if (orders.length === 0) {
    return (
      <EmptyState
        title="주문 내역이 없습니다"
        description="아직 주문하신 상품이 없어요."
        action={{ label: '상품 목록', href: '/' }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {orders.map((order) => (
        <OrderCard
          key={order.orderId}
          order={order}
          cancel={cancel}
          trackCancel={trackCancel}
          isCancelling={isSending}
        />
      ))}
      {isFetchNextPageError && (
        <p className="text-center text-sm text-(--color-muted)">주문을 더 불러오지 못했습니다.</p>
      )}
      {hasNextPage && (
        // fetchNextPage는 진행 중인 재조회를 취소하므로 재조회가 끝날 때까지 막는다
        <Button
          variant="secondary"
          loading={isFetchingNextPage}
          disabled={isFetching}
          onClick={() => fetchNextPage()}
        >
          더 보기
        </Button>
      )}
    </div>
  )
}

export default function OrdersPage() {
  return (
    <PageLayout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <h1 className="text-xl font-bold mb-6">주문 내역</h1>
        <OrderListSection />
      </motion.div>
    </PageLayout>
  )
}
