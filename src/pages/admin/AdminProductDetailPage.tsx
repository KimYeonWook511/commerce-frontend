import { motion } from 'framer-motion'
import { useState, type ReactNode } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import type { AdminProductInput } from '../../api/admin/products'
import ProductForm from '../../components/admin/ProductForm'
import ProductStatusBadges from '../../components/admin/ProductStatusBadges'
import UnknownResultNotice from '../../components/admin/UnknownResultNotice'
import { ADMIN_PRODUCTS_PATH } from '../../components/admin/paths'
import { CHANGE_MESSAGES, PRODUCT_NOT_FOUND_MESSAGE, useChangeResult } from '../../components/admin/useChangeResult'
import PageLayout from '../../components/layout/PageLayout'
import ProductImage from '../../components/product/ProductImage'
import { productIdOf } from '../../components/product/productIdParam'
import { listPathOf } from '../../components/product/productList'
import Button from '../../components/ui/Button'
import Spinner from '../../components/ui/Spinner'
import { useAdminProduct, useUpdateAdminProduct } from '../../hooks/admin/useAdminProducts'
import ErrorPage from '../ErrorPage'
import ForbiddenPage from '../ForbiddenPage'

/** 상품을 보일 수 없는 동안의 화면이다. */
function WithoutProduct({ children }: { children: ReactNode }) {
  return (
    <PageLayout>
      <div className="flex flex-col items-center gap-4 py-20 text-center">{children}</div>
    </PageLayout>
  )
}

function ListLink({ to }: { to: string }) {
  return (
    <Link to={to} className="text-sm text-(--color-muted) transition-colors hover:text-(--color-primary)">
      ← 목록으로
    </Link>
  )
}

function AdminProductDetail({ productId }: { productId: number }) {
  const listPath = listPathOf(useLocation().state, ADMIN_PRODUCTS_PATH)
  const { data: product, failure: queryFailure, reload } = useAdminProduct(productId)
  const { update, isSending } = useUpdateAdminProduct(productId)
  const toResultOnScreen = useChangeResult('update')
  const [notice, setNotice] = useState<ReactNode>(null)
  /** 더 고칠 수 없게 된 저장의 실패 */
  const [saveFailure, setSaveFailure] = useState<{ kind: 'notFound' | 'forbidden' } | null>(null)

  const save = async (input: AdminProductInput) => {
    const result = toResultOnScreen(await update(input))
    switch (result?.kind) {
      case 'succeeded':
        toast.success(CHANGE_MESSAGES.update.succeeded)
        break
      case 'unknown':
        setNotice(
          <UnknownResultNotice
            message={`${CHANGE_MESSAGES.update.unknown} 다시 저장하거나 상품 목록에서 이 상품을 열어 확인해 주세요.`}
          />,
        )
        break
      case 'notFound':
      case 'forbidden':
        setSaveFailure({ kind: result.kind })
    }
    return result
  }

  const failure = saveFailure ?? queryFailure
  if (failure) {
    switch (failure.kind) {
      case 'forbidden':
        return <ForbiddenPage />
      case 'notFound':
        return (
          <WithoutProduct>
            <p className="text-(--color-muted)">{PRODUCT_NOT_FOUND_MESSAGE}</p>
            <ListLink to={listPath} />
          </WithoutProduct>
        )
      case 'failed':
        return (
          <WithoutProduct>
            <p className="text-(--color-muted)">상품을 불러오지 못했습니다.</p>
            <Button variant="secondary" onClick={reload}>
              다시 불러오기
            </Button>
            <ListLink to={listPath} />
          </WithoutProduct>
        )
      default:
        return <ErrorPage />
    }
  }

  if (!product) {
    return (
      <WithoutProduct>
        <div role="status" aria-label="불러오는 중">
          <Spinner />
        </div>
      </WithoutProduct>
    )
  }

  return (
    <PageLayout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="mx-auto max-w-3xl"
      >
        <ListLink to={listPath} />
        <div className="mb-6 mt-6 flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 break-words text-xl font-bold">{product.name}</h1>
          <ProductStatusBadges status={product.status} soldOut={product.soldOut} />
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[12rem_1fr] md:gap-8">
          <div className="aspect-[3/4] w-40 overflow-hidden rounded-(--radius-lg) bg-(--color-surface) md:w-full">
            <ProductImage imageUrl={product.imageUrl} name={product.name} />
          </div>
          <ProductForm
            product={product}
            isSending={isSending}
            submitLabel="저장"
            notice={notice}
            onNoticeChange={setNotice}
            onSubmit={save}
          />
        </div>
      </motion.div>
    </PageLayout>
  )
}

export default function AdminProductDetailPage() {
  const { productId } = useParams<{ productId: string }>()

  // 다른 상품으로 바로 옮기면 새로 그려 앞 상품의 폼, 안내, 다시 보내기를 이어받지 않는다.
  return <AdminProductDetail key={productId} productId={productIdOf(productId)} />
}
