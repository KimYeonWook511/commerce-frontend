import { motion } from 'framer-motion'
import { useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import type { AdminProductInput } from '../../api/admin/products'
import ListLink from '../../components/admin/ListLink'
import ProductForm from '../../components/admin/ProductForm'
import ProductStatusBadges from '../../components/admin/ProductStatusBadges'
import StockSection from '../../components/admin/StockSection'
import UnknownResultNotice from '../../components/admin/UnknownResultNotice'
import { ADMIN_PRODUCTS_PATH } from '../../components/admin/paths'
import { unknownMessageOf } from '../../components/admin/stockText'
import { CHANGE_MESSAGES, PRODUCT_NOT_FOUND_MESSAGE, useChangeResult } from '../../components/admin/useChangeResult'
import { useLeftUnknownToast, useStockSection } from '../../components/admin/useStockSection'
import PageLayout from '../../components/layout/PageLayout'
import ProductImage from '../../components/product/ProductImage'
import { productIdOf } from '../../components/product/productIdParam'
import { listPathOf } from '../../components/product/productList'
import Button from '../../components/ui/Button'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import Spinner from '../../components/ui/Spinner'
import { useAdminProduct, useDeleteAdminProduct, useUpdateAdminProduct } from '../../hooks/admin/useAdminProducts'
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

function AdminProductDetail({ productId }: { productId: number }) {
  const listPath = listPathOf(useLocation().state, ADMIN_PRODUCTS_PATH)
  const { data: product, dataUpdatedAt: productReceivedAt, failure: queryFailure, reload } = useAdminProduct(productId)
  const stockSection = useStockSection(productId)
  const navigate = useNavigate()
  const { update, isSending: isSaving } = useUpdateAdminProduct(productId)
  const { remove, isSending: isDeleting } = useDeleteAdminProduct(productId)
  const toSaveResult = useChangeResult('update')
  const toDeleteResult = useChangeResult('delete')
  const [isConfirming, setIsConfirming] = useState(false)
  const [notice, setNotice] = useState<ReactNode>(null)
  /** 더 고칠 수 없게 된 저장이나 삭제의 실패 */
  const [changeFailure, setChangeFailure] = useState<{ kind: 'notFound' | 'forbidden' } | null>(null)

  const save = async (input: AdminProductInput) => {
    const result = toSaveResult(await update(input))
    switch (result?.kind) {
      case 'succeeded':
        // 판매 상태를 바꾸면 품절로 보이는지가 달라진다.
        void stockSection.refresh()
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
        setChangeFailure({ kind: result.kind })
    }
    return result
  }

  const deleteProduct = async () => {
    setNotice(null)
    const result = toDeleteResult(await remove())
    switch (result?.kind) {
      case 'succeeded':
        // 뒤로 가기로 삭제한 상품에 돌아오지 않도록 방문 기록을 바꾼다.
        void navigate(listPath, { replace: true })
        toast.success(CHANGE_MESSAGES.delete.succeeded)
        break
      case 'unknown':
        setNotice(
          <UnknownResultNotice
            message={`${CHANGE_MESSAGES.delete.unknown} 다시 삭제하거나 상품 목록에서 확인해 주세요.`}
          />,
        )
        break
      case 'notFound':
      case 'forbidden':
        setChangeFailure({ kind: result.kind })
    }
  }

  const failure = changeFailure ?? stockSection.blockingFailure ?? queryFailure
  useLeftUnknownToast(stockSection, failure?.kind === 'forbidden')
  if (failure) {
    switch (failure.kind) {
      case 'forbidden':
        return <ForbiddenPage />
      case 'notFound':
        return (
          <WithoutProduct>
            <p className="text-(--color-muted)">{PRODUCT_NOT_FOUND_MESSAGE}</p>
            {stockSection.notices
              .filter(({ wasUnknown }) => wasUnknown)
              .map(({ content, change }) => (
                <p key={content} className="max-w-full break-words">
                  {unknownMessageOf(change)}
                </p>
              ))}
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

  /** 상품과 재고 가운데 나중에 받은 값이다. */
  const { lastSoldOut } = stockSection
  const soldOut = lastSoldOut && lastSoldOut.receivedAt >= productReceivedAt ? lastSoldOut.soldOut : product.soldOut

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
          <ProductStatusBadges status={product.status} soldOut={soldOut} />
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[12rem_1fr] md:gap-8">
          <div className="aspect-[3/4] w-40 overflow-hidden rounded-(--radius-lg) bg-(--color-surface) md:w-full">
            <ProductImage imageUrl={product.imageUrl} name={product.name} />
          </div>
          <div className="flex flex-col gap-3">
            <ProductForm
              product={product}
              isSending={isSaving}
              isBlocked={isDeleting}
              submitLabel="저장"
              notice={notice}
              onNoticeChange={setNotice}
              onSubmit={save}
            />
            <Button variant="secondary" loading={isDeleting} disabled={isSaving} onClick={() => setIsConfirming(true)}>
              삭제
            </Button>
          </div>
        </div>
        <StockSection section={stockSection} productName={product.name} isBlocked={isDeleting} />
      </motion.div>
      {isConfirming && (
        <ConfirmDialog
          title="상품을 삭제할까요?"
          confirmLabel="삭제"
          onConfirm={() => void deleteProduct()}
          onClose={() => setIsConfirming(false)}
        >
          <p className="break-words font-medium">{product.name}</p>
          <p className="mt-2 text-(--color-muted)">
            삭제하면 되돌릴 수 없습니다. 지난 주문에는 상품 이름이 남습니다.
          </p>
        </ConfirmDialog>
      )}
    </PageLayout>
  )
}

export default function AdminProductDetailPage() {
  const { productId } = useParams<{ productId: string }>()

  // 다른 상품으로 바로 옮기면 새로 그려 앞 상품의 폼, 안내, 다시 보내기를 이어받지 않는다.
  return <AdminProductDetail key={productId} productId={productIdOf(productId)} />
}
