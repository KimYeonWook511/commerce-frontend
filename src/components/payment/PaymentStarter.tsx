import { useEffect } from 'react'
import { type InProgressOrder } from '../../api/orders'
import { useAuthStore } from '../../store/authStore'
import ReorderLink from '../order/ReorderLink'
import { reorderOf } from '../order/orderSheet'
import Button from '../ui/Button'
import ActionNoticeAlert from './ActionNoticeAlert'
import MockCheckout from './MockCheckout'
import { orderNameOf, usePaymentStarter } from './usePaymentStarter'

/** 이 거절을 받으면 이 주문을 다시 결제하게 하지 않는다. */
const BUTTON_HIDDEN_CODES: readonly string[] = ['ORDER_NOT_FOUND', 'ORDER_ALREADY_PAID', 'ORDER_NOT_PAYABLE']

interface PaymentStarterProps {
  order: InProgressOrder
  /** 결제하기 버튼의 이름 */
  label: string
  /** 결제 시작 응답을 기다리거나 결제창이 떠 있는지가 바뀔 때 부른다 */
  onActiveChange?: (active: boolean) => void
}

/** 결제 부품. 결제하기로 결제창을 열고, 결제 시작의 거부를 버튼 가까이에 안내한다. */
export default function PaymentStarter({ order, label, onActiveChange }: PaymentStarterProps) {
  const { start, busy, checkout, authenticate, failAuth, close, rejectedCode, notice } = usePaymentStarter()
  const memberId = useAuthStore((state) => state.user?.memberId)

  const active = busy || checkout !== null
  useEffect(() => {
    onActiveChange?.(active)
  }, [active, onActiveChange])

  const handleStart = () => {
    if (memberId === undefined) return
    void start({
      orderId: order.orderId,
      orderName: orderNameOf(order.items.map((item) => item.productName)),
      reorder: reorderOf(order, memberId),
    })
  }

  const hidesButton = !busy && rejectedCode !== null && BUTTON_HIDDEN_CODES.includes(rejectedCode)

  return (
    <div className="flex flex-col gap-3">
      {notice && (
        <ActionNoticeAlert notice={notice}>
          {rejectedCode === 'ORDER_NOT_PAYABLE' && memberId !== undefined && (
            <ReorderLink reorder={reorderOf(order, memberId)} />
          )}
        </ActionNoticeAlert>
      )}
      {!hidesButton && (
        <Button size="lg" className="w-full" loading={busy} disabled={checkout !== null} onClick={handleStart}>
          {label}
        </Button>
      )}
      {checkout && (
        <MockCheckout
          orderName={checkout.orderName}
          amount={checkout.amount}
          onAuthenticated={authenticate}
          onAuthFailed={failAuth}
          onClose={close}
        />
      )}
    </div>
  )
}
