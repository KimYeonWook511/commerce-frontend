import { motion } from 'framer-motion'
import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import type { ProductConditions, ProductPage, ProductQueryFailure, ProductSummary } from '../../api/products'
import PageLayout from '../../components/layout/PageLayout'
import Pagination from '../../components/product/Pagination'
import ProductImage from '../../components/product/ProductImage'
import ProductSearchForm from '../../components/product/ProductSearchForm'
import {
  PRODUCT_LIST_PATH,
  SORT_OPTIONS,
  conditionsOf,
  hasKeyword,
  pageNumberOf,
  productListPath,
  searchedConditions,
  shownSortOf,
  type ProductDetailState,
} from '../../components/product/productList'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'
import { useProducts } from '../../hooks/useProducts'

function ProductCard({ product, listSearch }: { product: ProductSummary; listSearch: string }) {
  const { productId, name, price, imageUrl, soldOut } = product
  const state: ProductDetailState = { listSearch }

  return (
    <Link to={`/products/${productId}`} state={state} className="group block">
      <div className="relative mb-3 aspect-[3/4] overflow-hidden rounded-(--radius-md) bg-(--color-surface)">
        <ProductImage
          imageUrl={imageUrl}
          name={name}
          className={`transition-transform duration-300 group-hover:scale-105 ${soldOut ? 'opacity-40' : ''}`}
        />
        {soldOut && (
          <Badge variant="danger" className="absolute top-2 left-2">
            품절
          </Badge>
        )}
      </div>
      <p className="line-clamp-2 break-words text-sm font-medium text-(--color-primary)">{name}</p>
      <p className="mt-0.5 text-sm text-(--color-muted)">{price.toLocaleString()}원</p>
    </Link>
  )
}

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

const FirstListLink = () => <ListLink to={PRODUCT_LIST_PATH}>상품 목록 처음으로</ListLink>

interface FailureNoticeProps {
  failure: ProductQueryFailure
  hasConditions: boolean
  onReload: () => void
}

/** 오류 화면의 홈 링크는 이 목록이라 계약 밖 응답도 여기서 알린다. */
function FailureNotice({ failure, hasConditions, onReload }: FailureNoticeProps) {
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
      return (
        <Notice message="주소가 잘못됐습니다.">
          <FirstListLink />
        </Notice>
      )
    default:
      return <Notice message="문제가 생겨 상품을 보여 주지 못했습니다.">{hasConditions && <FirstListLink />}</Notice>
  }
}

interface ProductsProps {
  data: ProductPage
  conditions: ProductConditions
  listSearch: string
  onReload: () => void
}

function Products({ data, conditions, listSearch, onReload }: ProductsProps) {
  const { products, totalCount, totalPages } = data

  if (products.length === 0) {
    if (totalCount === 0) {
      return <Notice message={hasKeyword(conditions) ? '검색 결과가 없습니다.' : '상품이 없습니다.'} />
    }
    return (
      <Notice message="이 페이지에는 상품이 없습니다.">
        <ListLink to={productListPath({ ...conditions, page: undefined })}>첫 페이지로</ListLink>
      </Notice>
    )
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-6 lg:grid-cols-4">
        {products.map((product) => (
          <ProductCard key={product.productId} product={product} listSearch={listSearch} />
        ))}
      </div>
      <Pagination
        page={pageNumberOf(conditions)}
        totalPages={totalPages}
        pathOf={(page) => productListPath({ ...conditions, page: String(page) })}
        onReselect={onReload}
      />
    </>
  )
}

export default function ProductListPage() {
  const [searchParams] = useSearchParams()
  const { search } = useLocation()
  const navigate = useNavigate()
  const conditions = conditionsOf(searchParams)
  const { data, failure, reload } = useProducts(conditions)

  const page = pageNumberOf(conditions)
  const shownPageRef = useRef(page)
  useEffect(() => {
    if (shownPageRef.current === page) return
    shownPageRef.current = page
    window.scrollTo(0, 0)
  }, [page])

  const change = (next: ProductConditions) => {
    const path = productListPath(next)
    if (path === productListPath(conditions)) reload()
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
          <h1 className="text-xl font-bold">상품</h1>
          {hasProducts && (
            <p className="text-sm text-(--color-muted)">상품 {data.totalCount.toLocaleString()}개</p>
          )}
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
            hasConditions={Object.values(conditions).some((value) => value !== undefined)}
            onReload={reload}
          />
        ) : data ? (
          <Products data={data} conditions={conditions} listSearch={search} onReload={reload} />
        ) : (
          <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
            <Spinner />
          </div>
        )}
      </motion.div>
    </PageLayout>
  )
}
