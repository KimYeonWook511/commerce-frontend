const MAX_NUMBERS = 5

/** 지금 페이지를 가운데 두되, 처음이나 끝에 가까우면 5개가 채워지도록 옮긴다. */
export const pageNumbersAround = (page: number, totalPages: number) => {
  const length = Math.min(MAX_NUMBERS, totalPages)
  const first = Math.max(1, Math.min(page - Math.floor(MAX_NUMBERS / 2), totalPages - length + 1))
  return Array.from({ length }, (_, index) => first + index)
}

const pageClass =
  'inline-flex h-11 min-w-9 items-center justify-center rounded-(--radius-md) px-2 text-sm transition-colors'
export const currentPageClass = `${pageClass} bg-(--color-primary) font-semibold text-white`
export const otherPageClass = `${pageClass} text-(--color-muted) hover:text-(--color-primary)`
