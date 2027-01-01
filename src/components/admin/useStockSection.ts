import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import type { AdminStockChange } from '../../api/admin/stocks'
import {
  contentOf,
  useAdminStock,
  useAdminStockHistories,
  useChangeAdminStock,
  useRefreshAdminStock,
  type AdminStockChangeOutcome,
} from '../../hooks/admin/useAdminStock'
import { useAuthStore } from '../../store/authStore'
import { adminProductPath } from './paths'
import {
  EARLIER_UNKNOWN_MESSAGE,
  LEFT_UNKNOWN_MESSAGE,
  REFUSED_MESSAGES,
  UNKNOWN_GUIDE,
  describeChange,
  failedMessageOf,
  succeededMessageOf,
  unknownMessageOf,
} from './stockText'
import { PRODUCT_NOT_FOUND_MESSAGE } from './useChangeResult'

interface StockQuery<T> {
  data: T | undefined
  failure: { kind: string } | null
  isFetching: boolean
  isPlaceholderData: boolean
  errorUpdateCount: number
  reload: () => void
}

/** 재고나 이력의 자리에 보일 것이다. 셋 다 비었으면 아직 받지 못한 것이다. */
export interface StockQueryView<T> {
  /** 마지막으로 끝난 조회가 실패면 앞서 받은 값이 있어도 없다 */
  data: T | undefined
  isFetching: boolean
  /** 실패했고 다시 조회하고 있지 않은지 */
  hasFailed: boolean
  reload: () => void
}

const toView = <T>(query: StockQuery<T>): StockQueryView<T> => {
  const { data, failure, isFetching, isPlaceholderData, errorUpdateCount, reload } = query
  // 한 번도 받지 못한 이력 페이지를 다시 조회하면 `failure`가 비고 앞 페이지가 다시 `data`로 온다.
  const isLastFailed = failure !== null || (isPlaceholderData && errorUpdateCount > 0)
  return { data: isLastFailed ? undefined : data, isFetching, hasFailed: failure !== null && !isFetching, reload }
}

/** 상품을 더 다룰 수 없어 화면 전체를 바꾸는 실패다. */
type BlockingFailure = { kind: 'notFound' | 'forbidden' }

const blockingFailureOf = (failure: { kind: string } | null): BlockingFailure | null =>
  failure?.kind === 'notFound' || failure?.kind === 'forbidden' ? { kind: failure.kind } : null

/** 재고 변경의 결과를 알리는 안내다. */
interface StockNotice {
  /** 변경의 내용. 내용마다 안내가 하나다 */
  content: string
  change: AdminStockChange
  message: string
  /** 결과를 모르고 끝난 적이 있는지. 앞서 보낸 것이 반영됐을 수 있어 같은 내용이 성공할 때까지 지우지 않는다 */
  wasUnknown: boolean
}

const LEFT_UNKNOWN_TOAST_ID = 'admin-stock-left-unknown'
let stopWatchingLogin = () => {}

/** `memberId`의 회원이 보낸 변경의 결과를 모른다고 직접 닫을 때까지 보인다. 다른 회원이 로그인하면 닫는다. */
const showLeftUnknown = (memberId: number | undefined) => {
  toast.warning(LEFT_UNKNOWN_MESSAGE, { id: LEFT_UNKNOWN_TOAST_ID, duration: Infinity, closeButton: true })
  stopWatchingLogin()
  stopWatchingLogin = useAuthStore.subscribe(({ user }) => {
    if (user === null || user.memberId === memberId) return
    toast.dismiss(LEFT_UNKNOWN_TOAST_ID)
    stopWatchingLogin()
  })
}

/** 재고 영역이 쓰는 조회, 이력의 페이지, 재고 변경과 그 안내다. 재고 영역이 사라져도 남도록 관리자 상세가 부른다. */
export function useStockSection(productId: number) {
  const [historyPage, setHistoryPage] = useState(1)
  const stock = useAdminStock(productId)
  const histories = useAdminStockHistories(productId, historyPage)
  const refresh = useRefreshAdminStock(productId)
  const { change: changeStock, isSending, hasUnknown } = useChangeAdminStock(productId)
  const memberId = useAuthStore((state) => state.user?.memberId)
  // toast는 화면이 사라진 뒤에도 남으므로 여기서 받은 함수를 toast에 넘긴다.
  const navigate = useNavigate()
  const [notices, setNotices] = useState<StockNotice[]>([])

  /** 탭으로 돌아와 다시 조회하는 동안 상품 화면이 되살아나지 않도록, 한 번 받으면 화면을 다시 열 때까지 둔다. */
  const [blockingFailure, setBlockingFailure] = useState<BlockingFailure | null>(null)
  const received = blockingFailureOf(stock.failure) ?? blockingFailureOf(histories.failure)
  if (received && !blockingFailure) setBlockingFailure(received)

  const removeNotice = (change: AdminStockChange) =>
    setNotices((current) => current.filter(({ content }) => content !== contentOf(change)))

  const putNotice = (change: AdminStockChange, message: string, wasUnknown: boolean) => {
    removeNotice(change)
    setNotices((current) => [...current, { content: contentOf(change), change, message, wasUnknown }])
  }

  /** 거부를 안내에 보인다. 이유를 칸 아래에 보였으면 `reason`을 주지 않는다. */
  const addRefusal = (change: AdminStockChange, isEarlierUnknown: boolean, reason?: string) => {
    const texts = [reason, isEarlierUnknown && EARLIER_UNKNOWN_MESSAGE].filter(Boolean)
    if (texts.length > 0) putNotice(change, `${describeChange(change)}: ${texts.join(' ')}`, isEarlierUnknown)
  }

  /** 화면을 떠난 뒤 온 결과를 toast로만 알린다. */
  const showAfterLeaving = (
    outcome: Exclude<AdminStockChangeOutcome, { kind: 'notSent' }>,
    requested: AdminStockChange,
    productName: string,
  ) => {
    const { kind, bySignedInMember, isEarlierUnknown } = outcome
    if (!bySignedInMember) {
      const isUnknown = kind === 'unknown' || (isEarlierUnknown && kind !== 'succeeded')
      if (isUnknown && useAuthStore.getState().user === null) showLeftUnknown(memberId)
      return
    }

    const withEarlier = (message: string) => (isEarlierUnknown ? `${message} ${EARLIER_UNKNOWN_MESSAGE}` : message)
    switch (kind) {
      case 'succeeded':
        toast.success(`${productName} ${succeededMessageOf(requested)}`)
        break
      case 'unknown':
        toast.warning(withEarlier(`${productName} ${unknownMessageOf(requested)}`), {
          action: {
            label: '재고 보기',
            onClick: () => {
              void navigate(adminProductPath(productId))
              // 이미 그 상세를 보고 있으면 옮겨 가는 것만으로는 조회가 나가지 않는다.
              void refresh()
            },
          },
        })
        break
      case 'notFound':
        toast.error(withEarlier(`${productName}: ${PRODUCT_NOT_FOUND_MESSAGE}`))
        break
      case 'notEnough':
      case 'limitExceeded':
      case 'keyConflict':
        toast.error(withEarlier(`${productName}: ${REFUSED_MESSAGES[kind]}`))
        break
      default:
        toast.error(withEarlier(`${productName} ${failedMessageOf(requested)}`))
    }
  }

  /** 확인 창에서 확인한 변경을 보낸다. 폼이 칸에 보일 결과만 돌려준다. `productName`은 화면을 떠난 뒤의 알림에 쓴다. */
  const change = async (requested: AdminStockChange, productName: string) => {
    setNotices((current) => current.filter(({ wasUnknown }) => wasUnknown))
    const outcome = await changeStock(requested)
    if (outcome.kind === 'notSent') return null
    if (!outcome.isOnScreen) {
      showAfterLeaving(outcome, requested, productName)
      return null
    }

    // 새 이력 줄은 1페이지에 있다.
    setHistoryPage(1)
    switch (outcome.kind) {
      case 'succeeded':
        removeNotice(requested)
        toast.success(succeededMessageOf(requested))
        return outcome
      case 'rejected':
        return outcome
      case 'notEnough':
      case 'limitExceeded':
      case 'keyConflict':
        addRefusal(requested, outcome.isEarlierUnknown, REFUSED_MESSAGES[outcome.kind])
        return null
      case 'unknown':
        putNotice(requested, `${unknownMessageOf(requested)} ${UNKNOWN_GUIDE}`, true)
        return null
      case 'notFound':
      case 'forbidden':
        setBlockingFailure({ kind: outcome.kind })
    }
    return null
  }

  return {
    stock: toView(stock),
    /** 가장 늦게 받은 재고의 `soldOut`과 받은 시각. 그 뒤의 조회가 실패했어도 남는다 */
    lastSoldOut: stock.data && { soldOut: stock.data.soldOut, receivedAt: stock.dataUpdatedAt },
    histories: toView(histories),
    historyPage,
    setHistoryPage,
    blockingFailure,
    change,
    /** 같은 내용이 답을 기다리고 있는지 */
    isSending,
    hasUnknown,
    notices,
    addRefusal,
    /** 먼저 나간 재고·이력 조회를 버리고 새로 조회한다. */
    refresh,
  }
}

export type StockSectionState = ReturnType<typeof useStockSection>

/**
 * 결과를 모르는 변경이 있는데 관리자 상세가 권한 없음이나 로그인 화면으로 바뀌면 남는 toast로 알린다.
 * 상품의 조회, 저장, 삭제로도 권한 없음이 되므로 관리자 상세가 `isForbidden`을 준다.
 */
export function useLeftUnknownToast({ notices, hasUnknown }: StockSectionState, isForbidden: boolean) {
  const memberId = useAuthStore((state) => state.user?.memberId)
  const unknownCount = notices.filter(({ wasUnknown }) => wasUnknown).length

  useEffect(() => {
    if (isForbidden && unknownCount > 0) showLeftUnknown(memberId)
  }, [isForbidden, memberId, unknownCount])

  useEffect(
    () => () => {
      const { user } = useAuthStore.getState()
      // 같은 회원이 더는 운영자가 아니면 관리자 상세 대신 권한 없음이 보인다.
      const isBlocked = user === null || (user.memberId === memberId && user.role !== 'ROLE_ADMIN')
      if (isBlocked && hasUnknown()) showLeftUnknown(memberId)
    },
    [hasUnknown, memberId],
  )
}
