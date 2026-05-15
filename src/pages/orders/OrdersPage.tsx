import { motion } from 'framer-motion'
import PageLayout from '../../components/layout/PageLayout'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import EmptyState from '../../components/ui/EmptyState'
import { useCancelOrder, useOrders } from '../../hooks/useOrders'

function formatDate(isoString: string): string {
  const d = new Date(isoString)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}.${m}.${day}`
}

export default function OrdersPage() {
  const orders = useOrders()
  const cancelOrder = useCancelOrder()

  return (
    <PageLayout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <h1 className="text-xl font-bold mb-6">주문 내역</h1>

        {orders.length === 0 ? (
          <EmptyState
            title="주문 내역이 없습니다"
            description="아직 주문하신 상품이 없어요."
            action={{ label: '쇼핑하러 가기', href: '/' }}
          />
        ) : (
          <div className="flex flex-col gap-4">
            {orders.map((order) => (
              <div
                key={order.orderId}
                className="border border-(--color-border) rounded-(--radius-lg) p-5"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm text-(--color-muted)">{formatDate(order.createdAt)}</span>
                  <Badge variant={order.status === 'PAID' ? 'success' : 'danger'}>
                    {order.status === 'PAID' ? '결제완료' : '취소됨'}
                  </Badge>
                </div>

                <div className="flex flex-col gap-2 mb-4">
                  {order.items.map((item) => (
                    <div key={`${item.productId}-${item.size}`} className="flex items-center justify-between text-sm">
                      <span className="text-(--color-primary)">
                        {item.productName}
                        <span className="text-(--color-muted) ml-2">/ {item.size} / {item.quantity}개</span>
                      </span>
                      <span className="font-medium">{(item.price * item.quantity).toLocaleString()}원</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between border-t border-(--color-border) pt-3">
                  <span className="text-sm font-semibold">
                    총 {order.totalPrice.toLocaleString()}원
                  </span>
                  {order.status === 'PAID' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => cancelOrder(order.orderId)}
                    >
                      주문 취소
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </motion.div>
    </PageLayout>
  )
}
