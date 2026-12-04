import { useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { type InProgressOrder } from '../../api/orders'
import PageLayout from '../../components/layout/PageLayout'
import PaymentStarter from '../../components/payment/PaymentStarter'
import { paymentResultPath } from '../../components/payment/paths'
import Spinner from '../../components/ui/Spinner'
import { useInProgressOrder } from '../../hooks/useOrders'

function Message({ text, link }: { text: string; link?: { label: string; to: string } }) {
  return (
    <div className="flex flex-col items-center gap-4 py-20 text-center">
      <p className="text-(--color-muted)">{text}</p>
      {link && (
        <Link to={link.to} className="text-sm font-medium underline">
          {link.label}
        </Link>
      )}
    </div>
  )
}

function OrderSummary({ order }: { order: InProgressOrder }) {
  return (
    <section className="rounded-(--radius-lg) border border-(--color-border) p-5">
      <p className="mb-3 text-sm text-(--color-muted)">주문 번호 {order.orderId}</p>
      <ul className="flex flex-col gap-2">
        {order.items.map((item) => (
          <li key={item.productId} className="flex justify-between gap-4 text-sm">
            <span>
              {item.productName} <span className="text-(--color-muted)">× {item.quantity}</span>
            </span>
            <span>{(item.unitPrice * item.quantity).toLocaleString()}원</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-between border-t border-(--color-border) pt-3 font-semibold">
        <span>주문 금액</span>
        <span>{order.totalPrice.toLocaleString()}원</span>
      </div>
    </section>
  )
}

function PaymentContent({ orderId }: { orderId: number }) {
  const { data, isFetchedAfterMount, isError } = useInProgressOrder(true)
  /** 결제할 수 있다고 보인 주문. 결제창을 연 뒤 주문 조회의 결과가 바뀌어도 결제 부품과 결제창을 그대로 둔다 */
  const [shownOrder, setShownOrder] = useState<InProgressOrder | null>(null)

  // 앞서 cache에 남은 결과로 판단하지 않고 이 화면을 연 뒤의 조회를 기다린다.
  const settled = isFetchedAfterMount && !isError
  const order = settled && data?.orderId === orderId ? data : null
  if (shownOrder === null && order && !order.pendingPaymentNumber) setShownOrder(order)

  if (shownOrder) {
    return (
      <div className="flex flex-col gap-6">
        <OrderSummary order={shownOrder} />
        <PaymentStarter order={shownOrder} label="결제하기" />
      </div>
    )
  }
  if (isFetchedAfterMount && isError) return <Message text="주문을 불러오지 못했습니다." />
  if (!settled) {
    return (
      <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
        <Spinner />
      </div>
    )
  }
  if (order?.pendingPaymentNumber) return <Navigate replace to={paymentResultPath(orderId, order.pendingPaymentNumber)} />
  return <Message text="결제할 수 있는 주문이 없습니다." link={{ label: '주문 내역', to: '/orders' }} />
}

export default function PaymentPage() {
  const { orderId } = useParams<{ orderId: string }>()

  return (
    <PageLayout>
      <div className="mx-auto max-w-xl">
        <h1 className="mb-6 text-xl font-bold">결제</h1>
        {/* 다른 주문으로 바뀌면 새로 그려 앞 주문의 조회 결과와 결제 멱등 키를 쓰지 않는다. */}
        <PaymentContent key={orderId} orderId={Number(orderId)} />
      </div>
    </PageLayout>
  )
}
