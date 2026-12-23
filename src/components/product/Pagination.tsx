import { Link } from 'react-router-dom'

const MAX_NUMBERS = 5

interface PaginationProps {
  /** 지금 페이지 */
  page: number
  totalPages: number
  pathOf: (page: number) => string
  /** 지금 페이지의 번호를 눌렀을 때 부른다 */
  onReselect: () => void
}

/** 지금 페이지를 가운데 두되, 처음이나 끝에 가까우면 5개가 채워지도록 옮긴다. */
const numbersAround = (page: number, totalPages: number) => {
  const length = Math.min(MAX_NUMBERS, totalPages)
  const first = Math.max(1, Math.min(page - Math.floor(MAX_NUMBERS / 2), totalPages - length + 1))
  return Array.from({ length }, (_, index) => first + index)
}

const linkClass =
  'inline-flex h-11 min-w-9 items-center justify-center rounded-(--radius-md) px-2 text-sm transition-colors'
const otherClass = `${linkClass} text-(--color-muted) hover:text-(--color-primary)`

export default function Pagination({ page, totalPages, pathOf, onReselect }: PaginationProps) {
  if (totalPages <= 1) return null

  return (
    <nav aria-label="페이지 이동" className="mt-10 flex items-center justify-center gap-1">
      {page > 1 && (
        <Link to={pathOf(page - 1)} className={otherClass}>
          이전
        </Link>
      )}
      {numbersAround(page, totalPages).map((number) =>
        number === page ? (
          <Link
            key={number}
            to={pathOf(number)}
            aria-current="page"
            onClick={onReselect}
            className={`${linkClass} bg-(--color-primary) font-semibold text-white`}
          >
            {number}
          </Link>
        ) : (
          <Link key={number} to={pathOf(number)} className={otherClass}>
            {number}
          </Link>
        ),
      )}
      {page < totalPages && (
        <Link to={pathOf(page + 1)} className={otherClass}>
          다음
        </Link>
      )}
    </nav>
  )
}
