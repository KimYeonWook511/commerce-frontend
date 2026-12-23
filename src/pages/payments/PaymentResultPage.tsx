import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { classifyPaymentQueryError, type PaymentApproveRequest } from '../../api/payments'
import PageLayout from '../../components/layout/PageLayout'
import { useRestoreCount } from '../../components/layout/useRestoreCount'
import PaymentResultNotice, { type PaymentResultView } from '../../components/payment/PaymentResultNotice'
import RepaySection from '../../components/payment/RepaySection'
import { usePaymentApproval } from '../../hooks/usePayments'

const PAYMENT_KEY_PARAM = 'paymentKey'
const AMOUNT_PARAM = 'amount'
/** 인증을 마친 결제사가 주소에 붙이는 값 */
const PG_PARAMS = [PAYMENT_KEY_PARAM, AMOUNT_PARAM, 'paymentType', 'orderId']

type Approval = ReturnType<typeof usePaymentApproval>

/** 결과 아래에 다시 결제하는 부분을 두는 상태 */
const REPAYABLE_VIEWS: readonly PaymentResultView['kind'][] = [
  'pgUnavailable',
  'notProcessed',
  'unconfirmed',
  'failed',
  'rejected',
  'closed',
]

/** 결제 상태도 승인 요청의 답도 아닌 상태 */
const NO_ANSWER_VIEWS: readonly PaymentResultView['kind'][] = ['confirming', 'loadFailed', 'notFound']

const sameView = (a: PaymentResultView, b: PaymentResultView | null) => JSON.stringify(a) === JSON.stringify(b)

const REJECTION_VIEWS = {
  INVALID_REQUEST: { kind: 'invalid' },
  PAYMENT_NOT_FOUND: { kind: 'notFound' },
  ORDER_NOT_PAYABLE: { kind: 'notPayable' },
  PAYMENT_ATTEMPT_CLOSED: { kind: 'closed' },
} as const satisfies Record<NonNullable<Approval['rejectedCode']>, PaymentResultView>

/**
 * 승인 요청과 결제 상태 조회의 답으로 보일 상태를 고른다.
 * `READY`면 기록이 결제사 장애인지, 처리되지 않음인지, 결과를 모르는 결제인지 순서로 본다.
 * 조회가 계약에 없는 값을 받으면 그 값으로 상태를 바꾸지 않고 이 화면이 앞서 보인 `shown`을 그대로 보인다. 그것도 없을 때만 오류를 던져 오류 화면을 보인다.
 */
function selectView(approval: Approval, openedAt: number, shown: PaymentResultView | null): PaymentResultView {
  const { payment, isSending, record, rejectedCode, isResultUnknown } = approval
  if (isSending) return { kind: 'confirming' }
  if (rejectedCode) return REJECTION_VIEWS[rejectedCode]

  const isPgUnavailable = record?.state === 'PG_UNAVAILABLE'
  const isNotProcessed = record?.state === 'NOT_PROCESSED'
  // 앞서 cache에 남은 결과가 아니라 이 화면을 연 뒤에 받은 답만 쓴다.
  const data = payment.isFetchedAfterMount && payment.dataUpdatedAt >= openedAt ? payment.data : undefined
  if (data) {
    switch (data.status) {
      case 'SUCCEEDED':
        return { kind: 'succeeded' }
      case 'PENDING':
        return { kind: 'pending' }
      case 'FAILED':
        return { kind: 'failed', failureReason: data.failureReason }
      case 'REJECTED':
        return { kind: 'rejected', refundAmount: data.refundAmount }
      case 'EXPIRED':
        return { kind: 'closed' }
      case 'READY':
        if (isPgUnavailable) return { kind: 'pgUnavailable' }
        if (isNotProcessed) return { kind: 'notProcessed' }
        return isResultUnknown ? { kind: 'unconfirmed' } : { kind: 'ready' }
    }
  }
  if (!payment.isFetchedAfterMount || !payment.isError) return { kind: 'confirming' }
  const failure = classifyPaymentQueryError(payment.error)
  if (failure.kind === 'rejected' && failure.code === 'PAYMENT_NOT_FOUND') return { kind: 'notFound' }
  if (isResultUnknown || isPgUnavailable || isNotProcessed) return { kind: 'unconfirmed' }
  if (failure.kind === 'other') {
    if (shown) return shown
    throw payment.error
  }
  return { kind: 'loadFailed' }
}

/** 주소의 결제 키와 결제창 금액. 둘 중 하나라도 없으면 `null`이다. */
const requestOf = (paymentKey: string | null, amount: string | null): PaymentApproveRequest | null =>
  paymentKey && amount ? { paymentKey, amount: Number(amount) } : null

function PaymentResultContent({ orderId, paymentNumber }: { orderId: number; paymentNumber: string }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const paymentKey = searchParams.get(PAYMENT_KEY_PARAM)
  const amount = searchParams.get(AMOUNT_PARAM)
  const request = useMemo(() => requestOf(paymentKey, amount), [paymentKey, amount])
  const approval = usePaymentApproval(paymentNumber, request)
  const [openedAt] = useState(() => Date.now())
  /** 다시 결제하는 동안이다. 앞 결제의 상태가 바뀌어도 다시 결제하는 부분과 결제창을 그대로 둔다 */
  const [repaying, setRepaying] = useState(false)

  /** 이 화면이 마지막으로 보인 결제 상태나 승인 요청의 답. 기록이 바뀌어 결과를 모름이 풀려도 남는다 */
  const [shown, setShown] = useState<PaymentResultView | null>(null)

  const view = selectView(approval, openedAt, shown)
  if (!NO_ANSWER_VIEWS.includes(view.kind) && !sameView(view, shown)) setShown(view)
  const hasPgParams = PG_PARAMS.some((name) => searchParams.has(name))

  // 이 화면이 떠 있을 때만 주소를 바꾼다. 떠난 뒤 온 응답은 지금 화면의 주소와 방문 기록을 바꾸지 않는다.
  useEffect(() => {
    if (!approval.shouldRemoveRequestFromUrl || !hasPgParams) return
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current)
        PG_PARAMS.forEach((name) => next.delete(name))
        return next
      },
      { replace: true },
    )
  }, [approval.shouldRemoveRequestFromUrl, hasPgParams, setSearchParams])

  const showsRepay = repaying || REPAYABLE_VIEWS.includes(view.kind)

  return (
    <div className="flex flex-col gap-6">
      <PaymentResultNotice
        view={view}
        onResend={approval.canResend ? approval.resend : undefined}
        resendFailed={approval.resendFailed}
      />
      {showsRepay && <RepaySection orderId={orderId} onActiveChange={setRepaying} />}
    </div>
  )
}

export default function PaymentResultPage() {
  const { orderId, paymentNumber = '' } = useParams<{ orderId: string; paymentNumber: string }>()
  const restoreCount = useRestoreCount()

  return (
    <PageLayout>
      <div className="mx-auto max-w-xl">
        <h1 className="mb-6 text-xl font-bold">결제 결과</h1>
        {/* 결제 번호나 주문이 바뀌거나 브라우저가 되살리면 새로 그려 앞 결제의 상태, 결제 멱등 키, 결제창을 남기지 않는다. */}
        <PaymentResultContent
          key={`${orderId}/${paymentNumber}/${restoreCount}`}
          orderId={Number(orderId)}
          paymentNumber={paymentNumber}
        />
      </div>
    </PageLayout>
  )
}
