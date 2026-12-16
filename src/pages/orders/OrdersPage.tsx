import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { type OrderHistoryEntry, type OrderHistoryStatus } from '../../api/orders'
import PageLayout from '../../components/layout/PageLayout'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import EmptyState from '../../components/ui/EmptyState'
import Spinner from '../../components/ui/Spinner'
import { useCancelOrder, useOrderHistory, type CancelOrderOutcome } from '../../hooks/useOrders'

interface StatusBadge {
  label: string
  variant: 'default' | 'success' | 'danger'
}

const STATUS_BADGES: Record<OrderHistoryStatus, StatusBadge> = {
  PENDING: { label: '확인 중', variant: 'default' },
  PAID: { label: '결제 완료', variant: 'success' },
  CANCELED: { label: '전부 취소', variant: 'danger' },
  REJECTED: { label: '결제 불성립', variant: 'danger' },
}

function formatDate(isoString: string): string {
  const d = new Date(isoString)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}.${m}.${day}`
}

interface OrderCardProps {
  order: OrderHistoryEntry
  cancel: (orderId: number) => Promise<CancelOrderOutcome>
  isCancelling: boolean
}

function OrderCard({ order, cancel, isCancelling }: OrderCardProps) {
  const badge = STATUS_BADGES[order.historyStatus]

  const handleCancel = () => {
    // 화면을 떠나도 알리도록 promise로 받는다
    void cancel(order.orderId).then((outcome) => {
      if (outcome.kind === 'notSent' || !outcome.bySignedInMember) return
      if (outcome.kind === 'succeeded') toast.success('주문이 취소되었습니다')
      else toast.error('주문을 취소하지 못했습니다')
    })
  }

  return (
    <div className="border border-(--color-border) rounded-(--radius-lg) p-5">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm text-(--color-muted)">{formatDate(order.orderedAt)}</span>
        <Badge variant={badge.variant}>{badge.label}</Badge>
      </div>

      <p className="text-sm text-(--color-primary) mb-4">
        {order.productName}
        {order.itemCount > 1 && (
          <span className="text-(--color-muted) ml-2">외 {order.itemCount - 1}건</span>
        )}
      </p>

      <div className="flex items-center justify-between border-t border-(--color-border) pt-3">
        <span className="text-sm font-semibold">총 {order.totalPrice.toLocaleString()}원</span>
        {order.historyStatus === 'PAID' && (
          <Button variant="secondary" size="sm" loading={isCancelling} onClick={handleCancel}>
            주문 취소
          </Button>
        )}
      </div>
    </div>
  )
}

function OrderListSection() {
  const { data, isLoading, isFetching, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } =
    useOrderHistory()
  const { cancel, isSending } = useCancelOrder()

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    )
  }

  if (!data) {
    return <div className="py-20 text-center text-(--color-muted)">주문 내역을 불러오지 못했습니다.</div>
  }

  const orders = data.pages.flatMap((page) => page.orders)

  if (orders.length === 0) {
    return (
      <EmptyState
        title="주문 내역이 없습니다"
        description="아직 주문하신 상품이 없어요."
        action={{ label: '쇼핑하러 가기', href: '/' }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {orders.map((order) => (
        <OrderCard key={order.orderId} order={order} cancel={cancel} isCancelling={isSending} />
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
