import { type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { type InProgressOrder } from '../../api/orders'
import ActionNoticeAlert from '../payment/ActionNoticeAlert'
import OrderSummary from '../payment/OrderSummary'
import { paymentPagePath, paymentResultPath } from '../payment/paths'
import { type ActionNotice } from '../payment/usePaymentStarter'
import Button from '../ui/Button'

const LINK_CLASS =
  'inline-flex min-h-[52px] items-center justify-center rounded-(--radius-md) bg-(--color-primary) px-6 py-3 text-base font-medium text-white hover:bg-(--color-primary-hover) aria-disabled:cursor-not-allowed aria-disabled:opacity-50'

interface InProgressNoticeProps {
  order: InProgressOrder
  notice: ActionNotice | null
  /** 새로 하기를 처리하는 동안 두 동작을 막는다 */
  abandoning: boolean
  /** 이어서 하기를 눌렀을 때 부른다. 새 탭·새 창으로 여는 클릭이면 `true`를 넘긴다. `false`면 이동하지 않는다 */
  onContinue: (opensElsewhere: boolean) => boolean
  onAbandon: () => void
}

/** 주문서에서 진행 중인 주문을 보이고 이어서 할지 새로 할지 고르게 한다. 결제를 확인 중이면 새로 하기 대신 그 결제의 결과로 간다. */
export default function InProgressNotice({ order, notice, abandoning, onContinue, onAbandon }: InProgressNoticeProps) {
  const handleContinue = (event: MouseEvent) => {
    const opensElsewhere = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    if (abandoning || !onContinue(opensElsewhere)) event.preventDefault()
  }

  if (order.pendingPaymentNumber) {
    return (
      <section className="flex flex-col gap-4">
        <p role="status" className="font-semibold">
          결제 결과를 확인하고 있는 주문이 있습니다.
        </p>
        <OrderSummary order={order} />
        {notice && <ActionNoticeAlert notice={notice} />}
        <Link to={paymentResultPath(order.orderId, order.pendingPaymentNumber)} className={LINK_CLASS}>
          결제 결과 보기
        </Link>
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-4">
      <p role="status" className="font-semibold">
        결제하지 않은 주문이 있습니다.
      </p>
      <OrderSummary order={order} />
      {notice && <ActionNoticeAlert notice={notice} />}
      <div className="flex flex-col gap-3">
        <Link
          to={paymentPagePath(order.orderId)}
          aria-disabled={abandoning}
          onClick={handleContinue}
          className={LINK_CLASS}
        >
          이어서 하기
        </Link>
        <Button variant="secondary" size="lg" loading={abandoning} onClick={onAbandon}>
          새로 하기
        </Button>
      </div>
    </section>
  )
}
