import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { type OrderCancelResult, type RefundStatus } from '../../api/orders'
import PageLayout from '../../components/layout/PageLayout'
import { parseCancelResultState } from '../../components/order/cancelResult'
import { REFUND_STATUS_LABELS, formatWon } from '../../components/order/orderHistoryFormat'
import { orderIdOf } from '../../components/order/orderIdParam'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'
import { useCancelResultDetail } from '../../hooks/useOrders'

/** `orderId`가 없으면 주문 내역 링크만 보인다. */
function Links({ orderId }: { orderId?: number }) {
  return (
    <div className="flex gap-4 text-sm font-medium">
      {orderId !== undefined && (
        <Link to={`/orders/${orderId}`} className="underline">
          주문 상세
        </Link>
      )}
      <Link to="/orders" className="underline">
        주문 내역
      </Link>
    </div>
  )
}

interface MessageProps {
  text: string
  orderId?: number
  onReload?: () => void
}

function Message({ text, orderId, onReload }: MessageProps) {
  return (
    <div className="flex flex-col items-center gap-4 py-20 text-center">
      <p className="text-(--color-muted)">{text}</p>
      {onReload && (
        <Button variant="secondary" onClick={onReload}>
          다시 불러오기
        </Button>
      )}
      <Links orderId={orderId} />
    </div>
  )
}

interface RefundResultProps {
  orderId: number
  /** 취소 응답의 금액은 이번 취소 하나의 것이고, 조회한 금액은 그 주문에서 취소로 환불한 합이라 이름이 다르다 */
  amountLabel: '환불 금액' | '취소 환불 금액'
  amount: number
  status: RefundStatus
}

function RefundResult({ orderId, amountLabel, amount, status }: RefundResultProps) {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm">주문 번호 {orderId}</p>
      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex justify-between font-semibold">
          <dt>{amountLabel}</dt>
          <dd>{formatWon(amount)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>환불 상태</dt>
          <dd>{REFUND_STATUS_LABELS[status]}</dd>
        </div>
      </dl>
      <div className="flex flex-col gap-1 text-sm text-(--color-muted)">
        <p>결제한 수단으로 돌아가며, 카드사에 따라 영업일 3~4일이 걸릴 수 있습니다.</p>
        {status === 'PENDING' && <p>환불이 늦어지면 쇼핑몰에서 확인해 처리합니다.</p>}
      </div>
      <div className="border-t border-(--color-border) pt-4">
        <Links orderId={orderId} />
      </div>
    </div>
  )
}

function QueriedResult({ orderId }: { orderId: number }) {
  const detail = useCancelResultDetail(orderId)

  // 계약에 없는 값은 짐작하지 않고 오류 화면을 보인다. 로그인 필요 응답은 아직 그 밖과 같이 다룬다.
  if (detail.isOther || detail.rejectedCode === 'UNAUTHORIZED') throw detail.error

  if (detail.isPending || detail.isFetching) {
    return (
      <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
        <Spinner />
      </div>
    )
  }
  if (detail.rejectedCode === 'ORDER_NOT_FOUND') return <Message text="주문을 찾을 수 없습니다." />
  if (detail.rejectedCode === 'INVALID_REQUEST') return <Message text="요청이 잘못됐습니다." />
  if (detail.isError) {
    return <Message text="취소 결과를 불러오지 못했습니다." onReload={() => void detail.refetch()} />
  }
  const { cancelRefund } = detail.data
  if (!cancelRefund) return <Message text="취소한 내역이 없습니다." orderId={orderId} />
  return (
    <RefundResult
      orderId={orderId}
      amountLabel="취소 환불 금액"
      amount={cancelRefund.amount}
      status={cancelRefund.status}
    />
  )
}

interface CancelResultContentProps {
  orderId: number
  /** 이 방문을 연 취소 응답. 방문 기록에서 지워진 뒤에도 처음 받은 것을 보인다 */
  received?: OrderCancelResult
}

function CancelResultContent({ orderId, received }: CancelResultContentProps) {
  const [result] = useState(received)

  if (!result) return <QueriedResult orderId={orderId} />
  return (
    <div className="flex flex-col gap-2">
      <p className="font-semibold">주문을 취소했습니다.</p>
      <RefundResult
        orderId={orderId}
        amountLabel="환불 금액"
        amount={result.refundedAmount}
        status={result.refundStatus}
      />
    </div>
  )
}

/** 브라우저가 떠 있던 화면을 통째로 되살린 횟수다. */
function useRestoreCount() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setCount((current) => current + 1)
    }
    window.addEventListener('pageshow', handlePageShow)
    return () => window.removeEventListener('pageshow', handlePageShow)
  }, [])

  return count
}

export default function CancelResultPage() {
  const { orderId: orderIdParam } = useParams<{ orderId: string }>()
  const orderId = orderIdOf(orderIdParam)
  const location = useLocation()
  const navigate = useNavigate()
  const restoreCount = useRestoreCount()
  const state = parseCancelResultState(location.state, orderId)

  // 다시 열면 지금 상태를 조회하도록 취소 응답은 방문 기록에 남기지 않는다.
  const visitId = state?.visitId
  const hasResult = state?.result !== undefined
  useEffect(() => {
    if (hasResult) void navigate(location, { replace: true, state: { visitId } })
  }, [hasResult, location, navigate, visitId])

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl">
        <h1 className="mb-6 text-xl font-bold">취소 결과</h1>
        {/* location.key는 취소 응답을 지울 때 바뀌므로 방문 값이 있으면 그것으로 방문을 가른다. */}
        <CancelResultContent
          key={`${orderId}/${visitId ?? location.key}/${restoreCount}`}
          orderId={orderId}
          received={state?.result}
        />
      </div>
    </PageLayout>
  )
}
