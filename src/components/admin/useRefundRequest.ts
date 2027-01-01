import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import type { AdminRefund } from '../../api/admin/refunds'
import { useRetryAdminRefund } from '../../hooks/admin/useAdminRefunds'
import { ADMIN_REFUNDS_PATH } from './paths'
import {
  UNKNOWN_GUIDE,
  completedMessageOf,
  forbiddenMessageOf,
  notRetryableMessageOf,
  pendingMessageOf,
  reviewTextOf,
  unknownMessageOf,
} from './refundText'

/** 완료가 아닌 결과는 이유까지 읽을 수 있게 오래 보인다. */
const NOT_COMPLETED_TOAST_MS = 10_000

/** 운영자 환불을 보내고 결과를 toast로 알린다. 화면을 떠났어도 알리고, 보낸 회원이 지금 로그인한 회원이 아니면 알리지 않는다. */
export function useRefundRequest() {
  // toast는 화면이 사라진 뒤에도 남으므로 여기서 받은 함수를 toast에 넘긴다.
  const navigate = useNavigate()
  const { retry, isSending, reloadList } = useRetryAdminRefund()
  const [isForbidden, setIsForbidden] = useState(false)

  const request = async ({ refundId, orderId }: AdminRefund) => {
    const outcome = await retry(refundId)
    if (outcome.kind === 'notSent' || !outcome.bySignedInMember) return

    const duration = NOT_COMPLETED_TOAST_MS
    switch (outcome.kind) {
      case 'completed':
        toast.success(completedMessageOf(orderId))
        break
      case 'pending':
        toast.warning(pendingMessageOf(orderId), { description: reviewTextOf(outcome), duration })
        break
      case 'notRetryable':
        toast.error(notRetryableMessageOf(orderId), { duration })
        break
      case 'unknown':
        toast.warning(unknownMessageOf(orderId), {
          description: UNKNOWN_GUIDE,
          duration,
          action: outcome.isOnScreen
            ? undefined
            : {
                label: '환불 관리',
                onClick: () => {
                  void navigate(ADMIN_REFUNDS_PATH)
                  // 이미 그 목록을 보고 있으면 옮겨 가는 것만으로는 조회가 나가지 않는다.
                  reloadList()
                },
              },
        })
        break
      case 'forbidden':
        if (outcome.isOnScreen) setIsForbidden(true)
        else toast.error(forbiddenMessageOf(orderId), { duration })
    }
  }

  return {
    request,
    /** 그 환불이 답을 기다리고 있는지 */
    isSending,
    /** 이 화면에서 보낸 운영자 환불이 권한이 없다는 답을 받은 적이 있는지 */
    isForbidden,
  }
}
