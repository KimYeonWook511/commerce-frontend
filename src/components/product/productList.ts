import type { ProductConditions } from '../../api/products'
import { isBlank } from '../auth/authForm'

export const PRODUCT_LIST_PATH = '/'

const DEFAULT_SORT = 'LATEST'

export const SORT_OPTIONS = [
  { value: DEFAULT_SORT, label: '최신순' },
  { value: 'PRICE_ASC', label: '가격 낮은 순' },
  { value: 'PRICE_DESC', label: '가격 높은 순' },
]

const isSort = (value: string | undefined) => SORT_OPTIONS.some((option) => option.value === value)

/** 상품 상세의 방문 기록의 state다. */
export interface ProductDetailState {
  /** 보던 목록의 주소에서 `?`부터 뒤. 조건이 없으면 빈 문자열이다 */
  listSearch: string
}

/** 상품 상세에서 돌아갈 목록이다. 방문 기록의 값은 무엇이든 올 수 있어, 쓸 수 없으면 처음 목록이다. */
export const listPathOf = (state: unknown, listPath = PRODUCT_LIST_PATH): string => {
  const listSearch =
    typeof state === 'object' && state !== null && 'listSearch' in state ? state.listSearch : undefined
  return typeof listSearch === 'string' && listSearch.startsWith('?') ? `${listPath}${listSearch}` : listPath
}

/** 잘못된 값도 그대로 읽는다. 서버가 거부한다. */
export const conditionsOf = (searchParams: URLSearchParams): ProductConditions => ({
  keyword: searchParams.get('keyword') ?? undefined,
  sort: searchParams.get('sort') ?? undefined,
  page: searchParams.get('page') ?? undefined,
})

export const hasKeyword = ({ keyword }: ProductConditions) => keyword !== undefined && !isBlank(keyword)

export const productListPath = (conditions: ProductConditions, listPath = PRODUCT_LIST_PATH): string => {
  const { keyword, sort, page } = conditions
  const searchParams = new URLSearchParams()
  if (keyword !== undefined && hasKeyword(conditions)) searchParams.set('keyword', keyword)
  if (sort !== undefined) searchParams.set('sort', sort)
  if (page !== undefined && page !== '1') searchParams.set('page', page)
  const search = searchParams.toString()
  return search === '' ? listPath : `${listPath}?${search}`
}

/** 정렬 칸에 보일 값이다. */
export const shownSortOf = ({ sort }: ProductConditions) => (sort !== undefined && isSort(sort) ? sort : DEFAULT_SORT)

/** 잘못된 정렬은 버린다. 화면에 보이는 정렬과 보내는 값을 맞추려는 것이다. */
export const searchedConditions = ({ sort }: ProductConditions, keyword: string): ProductConditions => ({
  keyword,
  sort: isSort(sort) ? sort : undefined,
})

/** 서버가 받아들인 페이지 번호를 읽는다. */
export const pageNumberOf = ({ page }: ProductConditions) => {
  const number = Number(page ?? 1)
  return Number.isSafeInteger(number) && number > 0 ? number : 1
}
