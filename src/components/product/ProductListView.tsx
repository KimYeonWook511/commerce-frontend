import { motion } from 'framer-motion'
import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { ProductConditions, ProductQueryFailure } from '../../api/products'
import PageLayout from '../layout/PageLayout'
import Button from '../ui/Button'
import Spinner from '../ui/Spinner'
import Pagination from './Pagination'
import ProductSearchForm from './ProductSearchForm'
import { SORT_OPTIONS, hasKeyword, pageNumberOf, productListPath, searchedConditions, shownSortOf } from './productList'

function Notice({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 py-20 text-center">
      <p className="text-(--color-muted)">{message}</p>
      {children}
    </div>
  )
}

function ListLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="text-sm font-medium text-(--color-primary) hover:underline">
      {children}
    </Link>
  )
}

interface FailureNoticeProps {
  failure: ProductQueryFailure
  listPath: string
  hasConditions: boolean
  onReload: () => void
}

function FailureNotice({ failure, listPath, hasConditions, onReload }: FailureNoticeProps) {
  const firstListLink = <ListLink to={listPath}>상품 목록 처음으로</ListLink>

  switch (failure.kind) {
    case 'failed':
      return (
        <Notice message="상품을 불러오지 못했습니다.">
          <Button variant="secondary" onClick={onReload}>
            다시 불러오기
          </Button>
        </Notice>
      )
    case 'invalid':
      // 검색어가 거부된 이유는 검색 칸 아래에 보인다.
      if (failure.keywordReason !== null) return null
      return <Notice message="주소가 잘못됐습니다.">{firstListLink}</Notice>
    default:
      return <Notice message="문제가 생겨 상품을 보여 주지 못했습니다.">{hasConditions && firstListLink}</Notice>
  }
}

interface ProductListData<Product> {
  totalCount: number
  totalPages: number
  products: Product[]
}

interface ProductsProps<Product> {
  data: ProductListData<Product>
  conditions: ProductConditions
  listPath: string
  renderProducts: (products: Product[]) => ReactNode
  onReload: () => void
}

function Products<Product>({ data, conditions, listPath, renderProducts, onReload }: ProductsProps<Product>) {
  const { products, totalCount, totalPages } = data

  if (products.length === 0) {
    if (totalCount === 0) {
      return <Notice message={hasKeyword(conditions) ? '검색 결과가 없습니다.' : '상품이 없습니다.'} />
    }
    return (
      <Notice message="이 페이지에는 상품이 없습니다.">
        <ListLink to={productListPath({ ...conditions, page: undefined }, listPath)}>첫 페이지로</ListLink>
      </Notice>
    )
  }

  return (
    <>
      {renderProducts(products)}
      <Pagination
        page={pageNumberOf(conditions)}
        totalPages={totalPages}
        pathOf={(page) => productListPath({ ...conditions, page: String(page) }, listPath)}
        onReselect={onReload}
      />
    </>
  )
}

interface ProductListViewProps<Product> {
  title: string
  /** 제목 줄의 오른쪽 끝에 둔다 */
  headerAction?: ReactNode
  /** 조건이 없는 목록의 주소 */
  listPath: string
  /** 주소에서 읽어 조회에 쓴 조건 */
  conditions: ProductConditions
  data: ProductListData<Product> | undefined
  /** 있으면 `data`가 있어도 실패를 보인다 */
  failure: ProductQueryFailure | null
  /** 불러오는 중부터 다시 조회한다 */
  reload: () => void
  /** 상품이 하나 이상일 때만 부른다 */
  renderProducts: (products: Product[]) => ReactNode
}

/** 상품을 검색하고 정렬하고 나눠 보는 목록 화면이다. */
export default function ProductListView<Product>({
  title,
  headerAction,
  listPath,
  conditions,
  data,
  failure,
  reload,
  renderProducts,
}: ProductListViewProps<Product>) {
  const navigate = useNavigate()

  const page = pageNumberOf(conditions)
  const shownPageRef = useRef(page)
  useEffect(() => {
    if (shownPageRef.current === page) return
    shownPageRef.current = page
    window.scrollTo(0, 0)
  }, [page])

  const change = (next: ProductConditions) => {
    const path = productListPath(next, listPath)
    if (path === productListPath(conditions, listPath)) reload()
    else void navigate(path)
  }

  const keywordReason = failure?.kind === 'invalid' ? failure.keywordReason : null
  const hasProducts = !failure && data !== undefined && data.products.length > 0

  return (
    <PageLayout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <div className="mb-4 flex items-baseline gap-3">
          <h1 className="text-xl font-bold">{title}</h1>
          {hasProducts && (
            <p className="text-sm text-(--color-muted)">상품 {data.totalCount.toLocaleString()}개</p>
          )}
          {headerAction && <div className="ml-auto">{headerAction}</div>}
        </div>

        <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-start">
          <ProductSearchForm
            keyword={conditions.keyword ?? ''}
            error={keywordReason ?? undefined}
            onSearch={(keyword) => change(searchedConditions(conditions, keyword))}
          />
          <select
            aria-label="정렬"
            value={shownSortOf(conditions)}
            onChange={(event) => change({ keyword: conditions.keyword, sort: event.target.value })}
            className="min-h-[44px] cursor-pointer self-end rounded-(--radius-md) border border-(--color-border) px-3 py-1.5 text-sm text-(--color-primary) outline-none md:self-auto"
          >
            {SORT_OPTIONS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {failure ? (
          <FailureNotice
            failure={failure}
            listPath={listPath}
            hasConditions={Object.values(conditions).some((value) => value !== undefined)}
            onReload={reload}
          />
        ) : data ? (
          <Products
            data={data}
            conditions={conditions}
            listPath={listPath}
            renderProducts={renderProducts}
            onReload={reload}
          />
        ) : (
          <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
            <Spinner />
          </div>
        )}
      </motion.div>
    </PageLayout>
  )
}
