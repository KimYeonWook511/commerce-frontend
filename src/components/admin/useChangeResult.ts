import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  useRefreshAdminProducts,
  type AdminProductDeleteOutcome,
  type AdminProductSaveOutcome,
} from '../../hooks/admin/useAdminProducts'
import { ADMIN_PRODUCTS_PATH } from './paths'

export const CHANGE_MESSAGES = {
  create: {
    succeeded: '상품을 등록했습니다.',
    unknown: '상품이 등록됐는지 확인하지 못했습니다.',
    failed: '상품을 등록하지 못했습니다.',
  },
  update: {
    succeeded: '저장했습니다.',
    unknown: '저장됐는지 확인하지 못했습니다.',
    failed: '저장하지 못했습니다.',
  },
  delete: {
    succeeded: '상품을 삭제했습니다.',
    unknown: '삭제됐는지 확인하지 못했습니다.',
    failed: '삭제하지 못했습니다.',
  },
}

export const PRODUCT_NOT_FOUND_MESSAGE = '삭제됐거나 없는 상품입니다.'

/** 화면에 보일 결과다. */
type ShownResult<Outcome> = Exclude<Outcome, { kind: 'notSent' }>
export type SaveResult = ShownResult<AdminProductSaveOutcome>

/**
 * 변경의 결과 가운데 떠 있는 화면이 보일 것만 돌려주는 함수를 준다.
 * 화면을 떠난 뒤 온 결과는 toast로만 알리고, 보낸 회원이 지금 로그인한 회원이 아니면 알리지 않는다.
 */
export function useChangeResult(change: keyof typeof CHANGE_MESSAGES) {
  // toast는 화면이 사라진 뒤에도 남으므로 여기서 받은 함수를 toast에 넘긴다.
  const navigate = useNavigate()
  const refreshProducts = useRefreshAdminProducts()

  return useCallback(
    <Outcome extends AdminProductSaveOutcome | AdminProductDeleteOutcome>(
      outcome: Outcome,
    ): ShownResult<Outcome> | null => {
      if (outcome.kind === 'notSent' || !outcome.bySignedInMember) return null
      if (outcome.isOnScreen) return outcome as ShownResult<Outcome>

      const messages = CHANGE_MESSAGES[change]
      switch (outcome.kind) {
        case 'succeeded':
          toast.success(messages.succeeded)
          break
        case 'unknown':
          toast.warning(messages.unknown, {
            action: {
              label: '상품 목록',
              onClick: () => {
                void navigate(ADMIN_PRODUCTS_PATH)
                // 이미 그 목록을 보고 있으면 옮겨 가는 것만으로는 조회가 나가지 않는다.
                refreshProducts()
              },
            },
          })
          break
        case 'notFound':
          toast.error(PRODUCT_NOT_FOUND_MESSAGE)
          break
        case 'rejected':
        case 'forbidden':
          toast.error(messages.failed)
      }
      return null
    },
    [change, navigate, refreshProducts],
  )
}
