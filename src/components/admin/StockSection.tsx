import type { AdminStock, AdminStockHistoryPage } from '../../api/admin/stocks'
import Badge from '../ui/Badge'
import Button from '../ui/Button'
import Spinner from '../ui/Spinner'
import StockChangeForm from './StockChangeForm'
import StockHistoryList from './StockHistoryList'
import StockHistoryPagination from './StockHistoryPagination'
import type { StockQueryView, StockSectionState } from './useStockSection'

function Loading({ label }: { label: string }) {
  return (
    <span role="status" aria-label={label} className="inline-flex">
      <Spinner size="sm" />
    </span>
  )
}

function LoadFailed({ message, onReload }: { message: string; onReload: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-(--color-muted)">{message}</p>
      <Button variant="secondary" size="sm" onClick={onReload}>
        다시 불러오기
      </Button>
    </div>
  )
}

function StockQuantity({ stock }: { stock: StockQueryView<AdminStock> }) {
  const { data, isFetching, hasFailed, reload } = stock
  if (hasFailed) return <LoadFailed message="재고를 불러오지 못했습니다." onReload={reload} />

  return (
    <div className="flex min-h-7 flex-wrap items-center gap-2">
      {data && <p className="font-medium">지금 재고 {data.stockQuantity.toLocaleString()}개</p>}
      {data?.soldOut && <Badge variant="danger">품절로 보임</Badge>}
      {(isFetching || !data) && <Loading label="재고 불러오는 중" />}
    </div>
  )
}

interface StockHistoriesProps {
  histories: StockQueryView<AdminStockHistoryPage>
  page: number
  onPageChange: (page: number) => void
}

function StockHistories({ histories, page, onPageChange }: StockHistoriesProps) {
  const { data, isFetching, hasFailed, reload } = histories

  return (
    <section aria-labelledby="stock-histories-title" className="mt-8">
      <div className="mb-3 flex min-h-6 items-center gap-2">
        <h3 id="stock-histories-title" className="font-semibold">
          재고 변경 이력
        </h3>
        {data && <p className="text-sm text-(--color-muted)">전체 {data.totalCount.toLocaleString()}건</p>}
        {(isFetching || (!data && !hasFailed)) && <Loading label="재고 변경 이력 불러오는 중" />}
      </div>
      {hasFailed && <LoadFailed message="재고 변경 이력을 불러오지 못했습니다." onReload={reload} />}
      {data && (
        <>
          <div aria-busy={isFetching} className={`transition-opacity ${isFetching ? 'opacity-50' : ''}`}>
            {data.totalCount === 0 ? (
              <p className="text-sm text-(--color-muted)">재고 변경 이력이 없습니다.</p>
            ) : (
              <StockHistoryList histories={data.histories} />
            )}
          </div>
          <StockHistoryPagination page={page} totalPages={data.totalPages} onPageChange={onPageChange} />
        </>
      )}
    </section>
  )
}

interface StockSectionProps {
  section: StockSectionState
  productName: string
  /** 상품을 삭제하는 동안 재고를 바꾸지 못하게 막는다 */
  isBlocked: boolean
}

/**
 * 관리자 상세의 재고 수량, 재고를 바꾸는 폼, 재고 변경 이력이다. 수량과 이력은 따로 조회해 한쪽이 실패해도 다른 쪽은 보인다.
 * 재고가 모자라거나 상한을 넘는지는 서버가 판정하므로, 수량을 받지 못했어도 폼은 쓸 수 있다.
 */
export default function StockSection({ section, productName, isBlocked }: StockSectionProps) {
  return (
    <section aria-labelledby="stock-title" className="mt-10 border-t border-(--color-border) pt-8">
      <h2 id="stock-title" className="mb-3 text-lg font-bold">
        재고
      </h2>
      <StockQuantity stock={section.stock} />
      <StockChangeForm section={section} productName={productName} isBlocked={isBlocked} />
      <StockHistories
        histories={section.histories}
        page={section.historyPage}
        onPageChange={section.setHistoryPage}
      />
    </section>
  )
}
