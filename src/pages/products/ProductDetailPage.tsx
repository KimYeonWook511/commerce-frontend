import { motion } from 'framer-motion'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { v4 as uuidv4 } from 'uuid'
import PageLayout from '../../components/layout/PageLayout'
import { paymentPagePath } from '../../components/payment/paths'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'
import { useCreateOrder } from '../../hooks/useOrders'
import { useProduct } from '../../hooks/useProducts'
import { useAuthStore } from '../../store/authStore'

export default function ProductDetailPage() {
  const { productId } = useParams<{ productId: string }>()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { data: product, isLoading, isError, isNotFound } = useProduct(Number(productId))
  const { mutateAsync: createOrder, isPending: isOrdering } = useCreateOrder()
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

  const maxQty = product.stockQuantity ?? 99

  const handleOrder = () => {
    if (!user) {
      navigate('/login', { state: { from: pathname } })
      return
    }
    // 이동은 이 화면에 있을 때만 하고, 실패 알림은 화면을 떠나도 띄운다
    createOrder(
      {
        body: {
          items: [{ productId: product.productId, quantity }],
          expectedAmount: product.price * quantity,
          orderSource: 'DIRECT',
        },
        idempotencyKey: uuidv4(),
      },
      { onSuccess: ({ orderId }) => navigate(paymentPagePath(orderId)) },
    ).catch(() => toast.error('주문을 만들지 못했습니다'))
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
                  onClick={() => setQuantity((v) => Math.max(1, v - 1))}
                  className="w-9 h-9 border border-(--color-border) rounded-(--radius-md) flex items-center justify-center hover:bg-(--color-surface) transition-colors cursor-pointer"
                >
                  −
                </button>
                <span className="w-8 text-center font-medium">{quantity}</span>
                <button
                  onClick={() => setQuantity((v) => Math.min(maxQty, v + 1))}
                  className="w-9 h-9 border border-(--color-border) rounded-(--radius-md) flex items-center justify-center hover:bg-(--color-surface) transition-colors cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            <Button size="lg" className="w-full" loading={isOrdering} onClick={handleOrder}>
              주문하기
            </Button>
          </div>
        </div>
      </motion.div>
    </PageLayout>
  )
}
