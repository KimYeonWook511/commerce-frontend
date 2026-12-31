import { motion } from 'framer-motion'
import { useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import type { AdminProductInput } from '../../api/admin/products'
import ListLink from '../../components/admin/ListLink'
import ProductForm from '../../components/admin/ProductForm'
import UnknownResultNotice from '../../components/admin/UnknownResultNotice'
import { ADMIN_PRODUCTS_PATH, adminProductPath } from '../../components/admin/paths'
import { CHANGE_MESSAGES, useChangeResult } from '../../components/admin/useChangeResult'
import PageLayout from '../../components/layout/PageLayout'
import { listPathOf } from '../../components/product/productList'
import { useCreateAdminProduct } from '../../hooks/admin/useAdminProducts'
import ForbiddenPage from '../ForbiddenPage'

export default function AdminProductCreatePage() {
  const { state } = useLocation()
  const navigate = useNavigate()
  const { create, isSending } = useCreateAdminProduct()
  const toResult = useChangeResult('create')
  const [notice, setNotice] = useState<ReactNode>(null)
  /** 등록한 뒤 상세로 바뀌기 전에 다시 눌러 상품이 둘 생기지 않게 막는다 */
  const [isCreated, setIsCreated] = useState(false)
  const [isForbidden, setIsForbidden] = useState(false)

  const createProduct = async (input: AdminProductInput) => {
    const result = toResult(await create(input))
    switch (result?.kind) {
      case 'succeeded':
        setIsCreated(true)
        // 뒤로 가기로 등록 화면에 돌아오지 않도록 방문 기록을 바꾼다. 보던 목록의 조건은 state로 이어진다.
        void navigate(adminProductPath(result.product.productId), { replace: true, state })
        toast.success(CHANGE_MESSAGES.create.succeeded)
        break
      case 'unknown':
        setNotice(
          <UnknownResultNotice
            message={`${CHANGE_MESSAGES.create.unknown} 다시 누르기 전에 상품 목록에서 확인해 주세요.`}
          />,
        )
        break
      case 'forbidden':
        setIsForbidden(true)
    }
    return result
  }

  if (isForbidden) return <ForbiddenPage />

  return (
    <PageLayout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="mx-auto max-w-xl"
      >
        <ListLink to={listPathOf(state, ADMIN_PRODUCTS_PATH)} />
        <h1 className="mb-6 mt-6 text-xl font-bold">상품 등록</h1>
        <ProductForm
          isSending={isSending}
          isBlocked={isCreated}
          submitLabel="등록"
          notice={notice}
          onNoticeChange={setNotice}
          onSubmit={createProduct}
        />
      </motion.div>
    </PageLayout>
  )
}
