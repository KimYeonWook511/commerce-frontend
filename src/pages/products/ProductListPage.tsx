import { motion } from 'framer-motion'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Badge from '../../components/ui/Badge'
import PageLayout from '../../components/layout/PageLayout'
import { useProducts } from '../../hooks/useProducts'

const CATEGORIES = ['전체', '상의', '하의', '아우터', '가방', '신발'] as const
const SORT_OPTIONS = [
  { value: 'latest', label: '최신순' },
  { value: 'price_asc', label: '가격 낮은 순' },
  { value: 'price_desc', label: '가격 높은 순' },
]

export default function ProductListPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()

  const activeCategory = searchParams.get('category') ?? ''
  const activeSort = searchParams.get('sort') ?? 'latest'

  const { data: products = [] } = useProducts(
    activeCategory || undefined,
    activeSort !== 'latest' ? activeSort : undefined,
  )

  const handleCategoryClick = (category: string) => {
    const params = new URLSearchParams(searchParams)
    if (category === '전체') {
      params.delete('category')
    } else {
      params.set('category', category)
    }
    setSearchParams(params)
  }

  const handleSortChange = (sort: string) => {
    const params = new URLSearchParams(searchParams)
    if (sort === 'latest') {
      params.delete('sort')
    } else {
      params.set('sort', sort)
    }
    setSearchParams(params)
  }

  return (
    <PageLayout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        {/* 타이틀 + 정렬 */}
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-xl font-bold">New Arrivals</h1>
          <select
            value={activeSort}
            onChange={(e) => handleSortChange(e.target.value)}
            className="text-sm border border-(--color-border) rounded-(--radius-md) px-3 py-1.5 text-(--color-primary) outline-none cursor-pointer"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* 카테고리 탭 */}
        <div className="flex gap-1 overflow-x-auto pb-2 mb-6 scrollbar-none">
          {CATEGORIES.map((cat) => {
            const isActive = cat === '전체' ? !activeCategory : activeCategory === cat
            return (
              <button
                key={cat}
                onClick={() => handleCategoryClick(cat)}
                className={`shrink-0 px-4 py-2 text-sm border-b-2 transition-colors cursor-pointer ${
                  isActive
                    ? 'border-(--color-primary) font-semibold text-(--color-primary)'
                    : 'border-transparent text-(--color-muted) hover:text-(--color-primary)'
                }`}
              >
                {cat}
              </button>
            )
          })}
        </div>

        {/* 상품 그리드 */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
          {products.map((product) => (
            <div
              key={product.productId}
              onClick={() => navigate(`/products/${product.productId}`)}
              className="cursor-pointer group"
            >
              <div className="aspect-[3/4] overflow-hidden rounded-(--radius-md) bg-(--color-surface) mb-3">
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              </div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-(--color-primary) line-clamp-2">{product.name}</p>
                  <p className="text-sm text-(--color-muted) mt-0.5">{product.price.toLocaleString()}원</p>
                </div>
                <Badge variant="default">{product.category}</Badge>
              </div>
            </div>
          ))}
        </div>

        {products.length === 0 && (
          <div className="py-20 text-center text-(--color-muted)">
            해당 카테고리 상품이 없습니다.
          </div>
        )}
      </motion.div>
    </PageLayout>
  )
}
