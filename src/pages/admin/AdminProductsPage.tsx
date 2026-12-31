import { Link, useLocation, useSearchParams } from 'react-router-dom'
import type { AdminProduct } from '../../api/admin/products'
import ProductStatusBadges from '../../components/admin/ProductStatusBadges'
import { ADMIN_PRODUCTS_PATH, NEW_ADMIN_PRODUCT_PATH, adminProductPath } from '../../components/admin/paths'
import ProductImage from '../../components/product/ProductImage'
import ProductListView from '../../components/product/ProductListView'
import { conditionsOf, type ProductDetailState } from '../../components/product/productList'
import { useAdminProducts } from '../../hooks/admin/useAdminProducts'
import ErrorPage from '../ErrorPage'
import ForbiddenPage from '../ForbiddenPage'

function ProductRow({ product, state }: { product: AdminProduct; state: ProductDetailState }) {
  const { productId, name, price, imageUrl, status, soldOut } = product

  return (
    <Link
      to={adminProductPath(productId)}
      state={state}
      className="flex items-center gap-4 py-3 transition-colors hover:bg-(--color-surface)"
    >
      <div className="h-16 w-14 shrink-0 overflow-hidden rounded-(--radius-sm) bg-(--color-surface) text-center">
        <ProductImage imageUrl={imageUrl} name={name} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 break-words text-sm font-medium text-(--color-primary)">{name}</p>
        <p className="mt-0.5 text-sm text-(--color-muted)">{price.toLocaleString()}원</p>
      </div>
      <div className="flex max-w-24 shrink-0 flex-wrap justify-end gap-1 md:max-w-none">
        <ProductStatusBadges status={status} soldOut={soldOut} />
      </div>
    </Link>
  )
}

export default function AdminProductsPage() {
  const [searchParams] = useSearchParams()
  const { search } = useLocation()
  const conditions = conditionsOf(searchParams)
  const { data, failure, reload } = useAdminProducts(conditions)
  const state: ProductDetailState = { listSearch: search }

  if (failure?.kind === 'forbidden') return <ForbiddenPage />
  // `notFound`는 상세 조회에만 온다.
  if (failure?.kind === 'other' || failure?.kind === 'notFound') return <ErrorPage />

  return (
    <ProductListView
      title="상품 관리"
      headerAction={
        <Link
          to={NEW_ADMIN_PRODUCT_PATH}
          state={state}
          className="inline-flex min-h-[44px] items-center rounded-(--radius-md) bg-(--color-primary) px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-(--color-primary-hover)"
        >
          상품 등록
        </Link>
      }
      listPath={ADMIN_PRODUCTS_PATH}
      conditions={conditions}
      data={data}
      failure={failure}
      reload={reload}
      renderProducts={(products) => (
        <ul className="divide-y divide-(--color-border) border-y border-(--color-border)">
          {products.map((product) => (
            <li key={product.productId}>
              <ProductRow product={product} state={state} />
            </li>
          ))}
        </ul>
      )}
    />
  )
}
