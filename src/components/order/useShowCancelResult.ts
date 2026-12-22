import { useCallback, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { v4 as uuidv4 } from 'uuid'
import { type OrderCancelResult } from '../../api/orders'
import { cancelResultPath, type CancelResultState } from './cancelResult'

/** 취소를 누를 때 부르고, 취소가 받아들여지면 돌려받은 함수에 응답을 넘긴다. */
export type TrackCancel = () => (result: OrderCancelResult) => void

/**
 * 받아들여진 취소의 결과를 보인다. 취소 버튼은 다시 조회한 주문에 따라 먼저 사라질 수 있어 페이지가 부른다.
 * 누른 뒤로 페이지가 같은 주소로 계속 떠 있었으면 취소 결과 화면으로 가고, 한 번이라도 떠났으면 돌아와 있어도 알리기만 한다.
 */
export function useShowCancelResult(): TrackCancel {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  /** 페이지가 이 주소로 떠 있는 동안만 같은 값이다. 떠났다가 돌아오면 새 값이 된다 */
  const stayRef = useRef<symbol | null>(null)

  useLayoutEffect(() => {
    stayRef.current = Symbol(pathname)
    return () => {
      stayRef.current = null
    }
  }, [pathname])

  return useCallback(() => {
    const stay = stayRef.current
    return (result) => {
      const path = cancelResultPath(result.orderId)
      if (stay !== null && stayRef.current === stay) {
        const state: CancelResultState = { visitId: uuidv4(), result }
        void navigate(path, { state })
        return
      }
      // 버튼을 누를 때는 환불 상태가 바뀌었을 수 있어 응답을 싣지 않는다.
      toast.success('주문을 취소했습니다.', {
        action: { label: '취소 결과', onClick: () => void navigate(path) },
      })
    }
  }, [navigate])
}
