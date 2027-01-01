import { currentPageClass, otherPageClass, pageNumbersAround } from '../product/pageNumbers'

interface StockHistoryPaginationProps {
  /** 지금 페이지 */
  page: number
  totalPages: number
  onPageChange: (page: number) => void
}

/** 이력을 넘긴 만큼 뒤로 가기를 누르지 않아도 되도록 주소를 바꾸지 않는다. */
export default function StockHistoryPagination({ page, totalPages, onPageChange }: StockHistoryPaginationProps) {
  if (totalPages <= 1) return null

  const pageButton = (target: number, label: string | number) => (
    <button
      key={label}
      type="button"
      aria-current={target === page ? 'page' : undefined}
      onClick={() => onPageChange(target)}
      className={`cursor-pointer ${target === page ? currentPageClass : otherPageClass}`}
    >
      {label}
    </button>
  )

  return (
    <nav aria-label="이력 페이지 이동" className="mt-6 flex items-center justify-center gap-1">
      {page > 1 && pageButton(page - 1, '이전')}
      {pageNumbersAround(page, totalPages).map((number) => pageButton(number, number))}
      {page < totalPages && pageButton(page + 1, '다음')}
    </nav>
  )
}
