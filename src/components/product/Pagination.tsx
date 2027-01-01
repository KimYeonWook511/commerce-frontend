import { Link } from 'react-router-dom'
import { currentPageClass, otherPageClass, pageNumbersAround } from './pageNumbers'

interface PaginationProps {
  /** 지금 페이지 */
  page: number
  totalPages: number
  pathOf: (page: number) => string
  /** 지금 페이지의 번호를 눌렀을 때 부른다 */
  onReselect: () => void
}

export default function Pagination({ page, totalPages, pathOf, onReselect }: PaginationProps) {
  if (totalPages <= 1) return null

  return (
    <nav aria-label="페이지 이동" className="mt-10 flex items-center justify-center gap-1">
      {page > 1 && (
        <Link to={pathOf(page - 1)} className={otherPageClass}>
          이전
        </Link>
      )}
      {pageNumbersAround(page, totalPages).map((number) =>
        number === page ? (
          <Link
            key={number}
            to={pathOf(number)}
            aria-current="page"
            onClick={onReselect}
            className={currentPageClass}
          >
            {number}
          </Link>
        ) : (
          <Link key={number} to={pathOf(number)} className={otherPageClass}>
            {number}
          </Link>
        ),
      )}
      {page < totalPages && (
        <Link to={pathOf(page + 1)} className={otherPageClass}>
          다음
        </Link>
      )}
    </nav>
  )
}
