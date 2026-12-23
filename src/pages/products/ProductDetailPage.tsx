import { motion } from 'framer-motion'
import { useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { LOGIN_PATH, useAuthScreenState } from '../../components/auth/returnTo'
import AddToCartButton from '../../components/cart/AddToCartButton'
import { useCartAddition } from '../../components/cart/useCartAddition'
import PageLayout from '../../components/layout/PageLayout'
import { ORDER_SHEET_PATH, type OrderSheetState } from '../../components/order/orderSheet'
import ActionNoticeAlert from '../../components/payment/ActionNoticeAlert'
import ProductImage from '../../components/product/ProductImage'
import { productIdOf } from '../../components/product/productIdParam'
import { listPathOf } from '../../components/product/productList'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'
import { useProduct } from '../../hooks/useProducts'
import { useAuthStore } from '../../store/authStore'

const MAX_ORDER_QUANTITY = 99

const STEPPER_CLASS =
  'w-9 h-9 border border-(--color-border) rounded-(--radius-md) flex items-center justify-center hover:bg-(--color-surface) transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'

/** 상품을 보일 수 없는 동안의 화면이다. */
function WithoutProduct({ children }: { children: ReactNode }) {
  return (
    <PageLayout>
      <div className="flex flex-col items-center gap-4 py-20 text-center">{children}</div>
    </PageLayout>
  )
}

export default function ProductDetailPage() {
  const params = useParams<{ productId: string }>()
  const productId = productIdOf(params.productId)
  const navigate = useNavigate()
  const listPath = listPathOf(useLocation().state)
  const authScreenState = useAuthScreenState()
  const { data: product, error, failure, reload } = useProduct(productId)
  const cartAddition = useCartAddition(productId)
  const user = useAuthStore((state) => state.user)

  const [quantity, setQuantity] = useState(1)

  const cartNotice = cartAddition.notice && <ActionNoticeAlert notice={cartAddition.notice} />

  if (failure) {
    // 담기의 결과를 알리기 전에는 오류 화면으로 바꾸지 않는다.
    if (failure.kind === 'other' && !cartAddition.isSending && !cartAddition.notice) throw error

    const isNotFound = failure.kind === 'notFound'
    return (
      <WithoutProduct>
        <p className="text-(--color-muted)">
          {isNotFound ? '상품을 찾을 수 없습니다.' : '상품을 불러오지 못했습니다.'}
        </p>
        {!isNotFound && (
          <Button variant="secondary" onClick={reload}>
            다시 불러오기
          </Button>
        )}
        <Link to={listPath} className="text-sm text-(--color-muted) hover:text-(--color-primary) transition-colors">
          ← 목록으로
        </Link>
        {cartNotice}
      </WithoutProduct>
    )
  }

  if (!product) {
    return (
      <WithoutProduct>
        <div role="status" aria-label="불러오는 중">
          <Spinner />
        </div>
        {cartNotice}
      </WithoutProduct>
    )
  }

  // 주문 수량은 1~99이고 재고보다 많이 고르지 않는다.
  const maxQty = Math.max(1, Math.min(product.stockQuantity, MAX_ORDER_QUANTITY))
  // 보이는 값만 줄이면 재고가 다시 늘 때 앞서 고른 수량으로 돌아가므로 고른 수량 자체를 줄인다.
  if (quantity > maxQty) setQuantity(maxQty)

  const handleOrder = () => {
    if (!user) {
      navigate(LOGIN_PATH, { state: authScreenState })
      return
    }
    const sheet: OrderSheetState = {
      items: [{ productId: product.productId, quantity }],
      orderSource: 'DIRECT',
      memberId: user.memberId,
    }
    navigate(ORDER_SHEET_PATH, { state: sheet })
  }

  return (
    <PageLayout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <Link
          to={listPath}
          className="inline-flex items-center gap-1 text-sm text-(--color-muted) hover:text-(--color-primary) mb-6 transition-colors"
        >
          ← 목록으로
        </Link>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12">
          {/* 이미지 */}
          <div className="aspect-[3/4] overflow-hidden rounded-(--radius-lg) bg-(--color-surface)">
            <ProductImage imageUrl={product.imageUrl} name={product.name} />
          </div>

          {/* 상품 정보 */}
          <div className="flex flex-col gap-6">
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h1 className="min-w-0 break-words text-2xl font-bold text-(--color-primary)">{product.name}</h1>
                {product.soldOut && <Badge variant="danger">품절</Badge>}
              </div>
              <p className="text-2xl font-semibold">{product.price.toLocaleString()}원</p>
            </div>

            {product.description && (
              <p className="whitespace-pre-wrap break-words text-sm text-(--color-muted) leading-relaxed">
                {product.description}
              </p>
            )}

            {/* 수량 선택 */}
            <div>
              <p className="text-sm font-medium mb-2">수량</p>
              <div className="flex items-center gap-3">
                <button
                  aria-label="수량 줄이기"
                  onClick={() => setQuantity((v) => Math.max(1, v - 1))}
                  disabled={product.soldOut}
                  className={STEPPER_CLASS}
                >
                  −
                </button>
                <span className="w-8 text-center font-medium">{quantity}</span>
                <button
                  aria-label="수량 늘리기"
                  onClick={() => setQuantity((v) => Math.min(maxQty, v + 1))}
                  disabled={product.soldOut}
                  className={STEPPER_CLASS}
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex gap-3">
                <AddToCartButton
                  isSoldOut={product.soldOut}
                  isSending={cartAddition.isSending}
                  onClick={() => void cartAddition.add(quantity)}
                />
                <Button size="lg" className="flex-1 px-3!" disabled={product.soldOut} onClick={handleOrder}>
                  주문하기
                </Button>
              </div>
              {cartNotice}
            </div>
          </div>
        </div>
      </motion.div>
    </PageLayout>
  )
}
