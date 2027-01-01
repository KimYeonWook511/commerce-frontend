import { useState } from 'react'
import { useAdminStock, useAdminStockHistories, useRefreshAdminStock } from '../../hooks/admin/useAdminStock'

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

/** 재고 영역이 쓰는 조회와 이력의 페이지다. 재고 영역이 사라져도 남도록 관리자 상세가 부른다. */
export function useStockSection(productId: number) {
  const [historyPage, setHistoryPage] = useState(1)
  const stock = useAdminStock(productId)
  const histories = useAdminStockHistories(productId, historyPage)
  const refresh = useRefreshAdminStock(productId)

  /** 탭으로 돌아와 다시 조회하는 동안 상품 화면이 되살아나지 않도록, 한 번 받으면 화면을 다시 열 때까지 둔다. */
  const [blockingFailure, setBlockingFailure] = useState<BlockingFailure | null>(null)
  const received = blockingFailureOf(stock.failure) ?? blockingFailureOf(histories.failure)
  if (received && !blockingFailure) setBlockingFailure(received)

  return {
    stock: toView(stock),
    /** 가장 늦게 받은 재고의 `soldOut`과 받은 시각. 그 뒤의 조회가 실패했어도 남는다 */
    lastSoldOut: stock.data && { soldOut: stock.data.soldOut, receivedAt: stock.dataUpdatedAt },
    histories: toView(histories),
    historyPage,
    setHistoryPage,
    blockingFailure,
    /** 먼저 나간 재고·이력 조회를 버리고 새로 조회한다. */
    refresh,
  }
}

export type StockSectionState = ReturnType<typeof useStockSection>
