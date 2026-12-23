import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { type InProgressOrder } from '../../api/orders'
import PageLayout from '../../components/layout/PageLayout'
import { useRestoreCount } from '../../components/layout/useRestoreCount'
import ActionNoticeAlert from '../../components/payment/ActionNoticeAlert'
import OrderSummary from '../../components/payment/OrderSummary'
import PaymentStarter from '../../components/payment/PaymentStarter'
import { paymentResultPath } from '../../components/payment/paths'
import { authFailureNoticeOf } from '../../components/payment/usePaymentStarter'
import Spinner from '../../components/ui/Spinner'
import { useInProgressOrder } from '../../hooks/useOrders'
import { usePaymentApprovalStore } from '../../store/paymentApprovalStore'

const FAILURE_CODE_PARAM = 'code'
/** 결제사가 실패로 돌려보낼 때 주소에 붙이는 값 */
const FAILURE_PARAMS = [FAILURE_CODE_PARAM, 'message', 'orderId']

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

/** 결제사가 실패로 돌려보내 열렸으면 그 이유를 한 번 읽고, 이 주문의 보낼 차례를 지우고, 결제사가 붙인 값을 주소에서 뺀다. */
function useAuthFailure(orderId: number) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [failureNotice] = useState(() => authFailureNoticeOf(searchParams.get(FAILURE_CODE_PARAM)))
  const isReturned = searchParams.has(FAILURE_CODE_PARAM)

  useEffect(() => {
    if (!isReturned) return
    usePaymentApprovalStore.getState().clearToSendOfOrder(orderId)
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current)
        FAILURE_PARAMS.forEach((name) => next.delete(name))
        return next
      },
      { replace: true },
    )
  }, [isReturned, orderId, setSearchParams])

  return failureNotice
}

function PaymentContent({ orderId }: { orderId: number }) {
  const failureNotice = useAuthFailure(orderId)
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
        <PaymentStarter order={shownOrder} label="결제하기" initialNotice={failureNotice} showsReorder />
      </div>
    )
  }
  if (order?.pendingPaymentNumber) return <Navigate replace to={paymentResultPath(orderId, order.pendingPaymentNumber)} />

  let content: ReactNode
  if (isFetchedAfterMount && isError) {
    content = <Message text="주문을 불러오지 못했습니다." link={{ label: '주문 내역', to: '/orders' }} />
  } else if (!settled) {
    content = (
      <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
        <Spinner />
      </div>
    )
  } else {
    content = <Message text="결제할 수 있는 주문이 없습니다." link={{ label: '주문 내역', to: '/orders' }} />
  }
  return (
    <>
      {failureNotice && <ActionNoticeAlert notice={failureNotice} />}
      {content}
    </>
  )
}

export default function PaymentPage() {
  const { orderId } = useParams<{ orderId: string }>()
  const restoreCount = useRestoreCount()

  return (
    <PageLayout>
      <div className="mx-auto max-w-xl">
        <h1 className="mb-6 text-xl font-bold">결제</h1>
        {/* 다른 주문으로 바뀌거나 브라우저가 되살리면 새로 그려 앞 화면의 조회 결과와 결제창을 남기지 않는다. */}
        <PaymentContent key={`${orderId}/${restoreCount}`} orderId={Number(orderId)} />
      </div>
    </PageLayout>
  )
}
