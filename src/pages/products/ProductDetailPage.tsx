import { motion } from 'framer-motion'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { LOGIN_PATH, useAuthScreenState } from '../../components/auth/returnTo'
import AddToCartButton from '../../components/cart/AddToCartButton'
import { useCartAddition } from '../../components/cart/useCartAddition'
import PageLayout from '../../components/layout/PageLayout'
import { ORDER_SHEET_PATH, type OrderSheetState } from '../../components/order/orderSheet'
import ActionNoticeAlert from '../../components/payment/ActionNoticeAlert'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'
import { useProduct } from '../../hooks/useProducts'
import { useAuthStore } from '../../store/authStore'

const MAX_ORDER_QUANTITY = 99

export default function ProductDetailPage() {
  const { productId } = useParams<{ productId: string }>()
  const navigate = useNavigate()
  const authScreenState = useAuthScreenState()
  const { data: product, isLoading, isError, isNotFound, isSoldOut } = useProduct(Number(productId))
  const cartAddition = useCartAddition(Number(productId))
  const user = useAuthStore((state) => state.user)

  const [quantity, setQuantity] = useState(1)

  if (isLoading) {
    return (
      <PageLayout>
        <div className="flex justify-center py-20">
          <Spinner />
        </div>
      </PageLayout>
    )
  }

  // 다시 조회가 실패해도 TanStack Query는 앞서 받은 상품을 남겨 두므로 isError부터 본다.
  if (isError || !product) {
    return (
      <PageLayout>
        <div className="flex flex-col items-center gap-4 py-20 text-center">
          <p className="text-(--color-muted)">
            {isNotFound ? '상품을 찾을 수 없습니다.' : '상품을 불러오지 못했습니다.'}
          </p>
          <Link to="/" className="text-sm text-(--color-muted) hover:text-(--color-primary) transition-colors">
            ← 목록으로
          </Link>
        </div>
      </PageLayout>
    )
  }

  // 주문 수량은 1~99이고 재고보다 많이 고르지 않는다.
  const maxQty = Math.max(1, Math.min(product.stockQuantity ?? MAX_ORDER_QUANTITY, MAX_ORDER_QUANTITY))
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
          to="/"
          className="inline-flex items-center gap-1 text-sm text-(--color-muted) hover:text-(--color-primary) mb-6 transition-colors"
        >
          ← 목록으로
        </Link>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12">
          {/* 이미지 */}
          <div className="aspect-[3/4] overflow-hidden rounded-(--radius-lg) bg-(--color-surface)">
            <img
              src={product.imageUrl}
              alt={product.name}
              className="w-full h-full object-cover"
            />
          </div>

          {/* 상품 정보 */}
          <div className="flex flex-col gap-6">
            <div>
              <Badge variant="default" className="mb-3">{product.category}</Badge>
              <h1 className="text-2xl font-bold text-(--color-primary) mb-2">{product.name}</h1>
              <p className="text-2xl font-semibold">{product.price.toLocaleString()}원</p>
            </div>

            <p className="text-sm text-(--color-muted) leading-relaxed">{product.description}</p>

            {/* 수량 선택 */}
            <div>
              <p className="text-sm font-medium mb-2">수량</p>
              <div className="flex items-center gap-3">
                <button
                  aria-label="수량 줄이기"
                  onClick={() => setQuantity((v) => Math.max(1, v - 1))}
                  className="w-9 h-9 border border-(--color-border) rounded-(--radius-md) flex items-center justify-center hover:bg-(--color-surface) transition-colors cursor-pointer"
                >
                  −
                </button>
                <span className="w-8 text-center font-medium">{quantity}</span>
                <button
                  aria-label="수량 늘리기"
                  onClick={() => setQuantity((v) => Math.min(maxQty, v + 1))}
                  className="w-9 h-9 border border-(--color-border) rounded-(--radius-md) flex items-center justify-center hover:bg-(--color-surface) transition-colors cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex gap-3">
                <AddToCartButton
                  isSoldOut={isSoldOut}
                  isSending={cartAddition.isSending}
                  onClick={() => void cartAddition.add(quantity)}
                />
                <Button size="lg" className="flex-1 px-3!" onClick={handleOrder}>
                  주문하기
                </Button>
              </div>
              {cartAddition.notice && <ActionNoticeAlert notice={cartAddition.notice} />}
            </div>
          </div>
        </div>
      </motion.div>
    </PageLayout>
  )
}
