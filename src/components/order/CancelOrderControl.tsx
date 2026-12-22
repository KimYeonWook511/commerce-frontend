import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { type CancelOrderOutcome, type CancelRejectedCode } from '../../hooks/useOrders'
import Button from '../ui/Button'
import { type TrackCancel } from './useShowCancelResult'

/** 로그인 필요 응답은 페이지가 오류 화면으로 넘긴다. */
const REJECTED_MESSAGES: Record<Exclude<CancelRejectedCode, 'UNAUTHORIZED'>, string> = {
  INVALID_REQUEST: '요청을 처리할 수 없습니다.',
  CANCEL_ITEMS_INVALID: '요청을 처리할 수 없습니다.',
  ORDER_NOT_FOUND: '주문을 찾을 수 없습니다.',
  CANCEL_IDEMPOTENCY_KEY_CONFLICT: '주문을 취소하지 못했습니다.',
  ORDER_NOT_CANCELLABLE: '이미 취소됐거나 취소할 수 없는 주문입니다.',
  CANCEL_QUANTITY_EXCEEDED: '남은 수량이 바뀌었습니다.',
  FORBIDDEN: '주문을 취소하지 못했습니다.',
  REFUND_NOT_FOUND: '주문을 취소하지 못했습니다.',
  REFUND_NOT_RETRYABLE: '주문을 취소하지 못했습니다.',
}

interface CancelOrderControlProps {
  orderId: number
  cancel: (orderId: number) => Promise<CancelOrderOutcome>
  /** 받아들여진 취소의 결과는 페이지가 보인다 */
  trackCancel: TrackCancel
  /** 이 페이지의 어느 주문이든 취소를 보내는 중인지다 */
  isSending: boolean
}

export default function CancelOrderControl({ orderId, cancel, trackCancel, isSending }: CancelOrderControlProps) {
  // Toaster가 라우터 밖에 있고 이 component가 사라진 뒤에도 toast가 남으므로 여기서 받은 이동 함수를 toast에 넘긴다.
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  /** 이 component에서 누른 뒤 아직 끝나지 않은 `cancel`의 수 */
  const callsRef = useRef(0)

  const notify = (
    outcome: Exclude<CancelOrderOutcome, { kind: 'notSent' }>,
    showResult: ReturnType<TrackCancel>,
  ) => {
    if (!outcome.bySignedInMember) return
    if (outcome.kind === 'succeeded') {
      showResult(outcome.result)
      return
    }
    const action = { label: '주문 내역', onClick: () => void navigate('/orders') }
    if (outcome.kind === 'unknown') {
      toast.warning('취소됐는지 확인하지 못했습니다. 주문 내역을 다시 확인해 주세요.', { action })
    } else if (outcome.code !== 'UNAUTHORIZED') {
      toast.error(REJECTED_MESSAGES[outcome.code], { action })
    }
  }

  const handleConfirm = () => {
    callsRef.current += 1
    setSubmitting(true)
    const showResult = trackCancel()
    // 화면을 떠나도 알리도록 mutate의 callback이 아니라 promise로 받는다.
    void cancel(orderId).then((outcome) => {
      callsRef.current -= 1
      if (outcome.kind === 'notSent') {
        // 다른 취소가 보내는 중이라 이 누름은 아무것도 하지 않았다.
        if (callsRef.current === 0) setSubmitting(false)
        return
      }
      setSubmitting(false)
      setConfirming(false)
      notify(outcome, showResult)
    })
  }

  if (!confirming) {
    return (
      <Button variant="secondary" size="sm" disabled={isSending} onClick={() => setConfirming(true)}>
        주문 취소
      </Button>
    )
  }

  return (
    <div role="group" aria-label="주문 취소 확인" className="flex flex-col items-end gap-2">
      <p className="text-sm">이 주문을 취소할까요? 남은 상품이 모두 취소됩니다.</p>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={isSending} onClick={() => setConfirming(false)}>
          돌아가기
        </Button>
        <Button size="sm" loading={submitting && isSending} disabled={isSending} onClick={handleConfirm}>
          취소하기
        </Button>
      </div>
    </div>
  )
}
