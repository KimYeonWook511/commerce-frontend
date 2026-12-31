import { Link, useLocation, useSearchParams } from 'react-router-dom'
import type { ProductSummary } from '../../api/products'
import ProductImage from '../../components/product/ProductImage'
import ProductListView from '../../components/product/ProductListView'
import { PRODUCT_LIST_PATH, conditionsOf, type ProductDetailState } from '../../components/product/productList'
import Badge from '../../components/ui/Badge'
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

/** 오류 화면의 홈 링크는 이 목록이라 계약 밖 응답도 오류 화면으로 바꾸지 않고 목록 안에서 알린다. */
export default function ProductListPage() {
  const [searchParams] = useSearchParams()
  const { search } = useLocation()
  const conditions = conditionsOf(searchParams)
  const { data, failure, reload } = useProducts(conditions)

  return (
    <ProductListView
      title="상품"
      listPath={PRODUCT_LIST_PATH}
      conditions={conditions}
      data={data}
      failure={failure}
      reload={reload}
      renderProducts={(products) => (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-6 lg:grid-cols-4">
          {products.map((product) => (
            <ProductCard key={product.productId} product={product} listSearch={search} />
          ))}
        </div>
      )}
    />
  )
}
