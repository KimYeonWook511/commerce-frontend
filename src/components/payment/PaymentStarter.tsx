import { useEffect } from 'react'
import { type InProgressOrder } from '../../api/orders'
import { useAuthStore } from '../../store/authStore'
import ReorderLink from '../order/ReorderLink'
import { reorderOf } from '../order/orderSheet'
import Button from '../ui/Button'
import ActionNoticeAlert from './ActionNoticeAlert'
import { orderNameOf, usePaymentStarter, type ActionNotice } from './usePaymentStarter'

/** 이 거절을 받으면 이 주문을 다시 결제하게 하지 않는다. */
const BUTTON_HIDDEN_CODES: readonly string[] = ['ORDER_NOT_FOUND', 'ORDER_ALREADY_PAID', 'ORDER_NOT_PAYABLE']

interface PaymentStarterProps {
  order: InProgressOrder
  /** 결제하기 버튼의 이름 */
  label: string
  /** 결제하기를 누르기 전까지 보일 안내 */
  initialNotice?: ActionNotice | null
  /** 결제할 수 없는 주문이면 다시 주문하기도 보인다 */
  showsReorder?: boolean
  /** 결제창을 여는 중이거나 결제창이 떠 있는지가 바뀔 때 부른다 */
  onActiveChange?: (active: boolean) => void
}

/** 결제 부품. 결제하기로 결제창을 열고, 결제 시작의 거부를 버튼 가까이에 안내한다. */
export default function PaymentStarter({
  order,
  label,
  initialNotice = null,
  showsReorder = false,
  onActiveChange,
}: PaymentStarterProps) {
  const { start, phase, rejectedCode, notice } = usePaymentStarter(initialNotice)
  const memberId = useAuthStore((state) => state.user?.memberId)

  const active = phase !== 'idle'
  useEffect(() => {
    onActiveChange?.(active)
  }, [active, onActiveChange])

  const handleStart = () => {
    void start({ orderId: order.orderId, orderName: orderNameOf(order.items.map((item) => item.productName)) })
  }

  const hidesButton = !active && rejectedCode !== null && BUTTON_HIDDEN_CODES.includes(rejectedCode)

  return (
    <div className="flex flex-col gap-3">
      {notice && (
        <ActionNoticeAlert notice={notice}>
          {showsReorder && rejectedCode === 'ORDER_NOT_PAYABLE' && memberId !== undefined && (
            <ReorderLink reorder={reorderOf(order, memberId)} />
          )}
        </ActionNoticeAlert>
      )}
      {!hidesButton && (
        <Button size="lg" className="w-full" loading={phase === 'starting'} disabled={phase === 'open'} onClick={handleStart}>
          {label}
        </Button>
      )}
    </div>
  )
}
