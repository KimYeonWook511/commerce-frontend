import { motion } from 'framer-motion'
import { useEffect, useRef, type ComponentProps } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { AdminRefundPage } from '../../api/admin/refunds'
import RefundList from '../../components/admin/RefundList'
import { ADMIN_REFUNDS_PATH, adminRefundsPath } from '../../components/admin/paths'
import { useRefundRequest } from '../../components/admin/useRefundRequest'
import PageLayout from '../../components/layout/PageLayout'
import Pagination from '../../components/product/Pagination'
import { pageNumberOf } from '../../components/product/productList'
import Button from '../../components/ui/Button'
import Notice from '../../components/ui/Notice'
import Spinner from '../../components/ui/Spinner'
import { useAdminRefunds } from '../../hooks/admin/useAdminRefunds'
import ErrorPage from '../ErrorPage'
import ForbiddenPage from '../ForbiddenPage'

function FirstPageLink() {
  return (
    <Link to={ADMIN_REFUNDS_PATH} className="text-sm font-medium text-(--color-primary) hover:underline">
      첫 페이지로
    </Link>
  )
}

interface RefundsProps extends Pick<ComponentProps<typeof RefundList>, 'isSending' | 'onRequest'> {
  data: AdminRefundPage
  page: number
  onReload: () => void
}

function Refunds({ data, page, onReload, isSending, onRequest }: RefundsProps) {
  const { refunds, totalCount, totalPages } = data
  if (refunds.length === 0) {
    if (totalCount === 0) return <Notice message="운영자 환불할 환불이 없습니다." />
    return (
      <Notice message="이 페이지에는 환불이 없습니다.">
        <FirstPageLink />
      </Notice>
    )
  }

  return (
    <>
      <RefundList refunds={refunds} isSending={isSending} onRequest={onRequest} />
      <Pagination page={page} totalPages={totalPages} pathOf={adminRefundsPath} onReselect={onReload} />
    </>
  )
}

export default function AdminRefundsPage() {
  const [searchParams] = useSearchParams()
  // 잘못된 값도 그대로 보낸다. 서버가 거부한다.
  const pageParam = searchParams.get('page') ?? undefined
  const { data, failure, reload } = useAdminRefunds(pageParam)
  const { request, isSending, isForbidden } = useRefundRequest()

  const page = pageNumberOf({ page: pageParam })
  const shownPageRef = useRef(page)
  useEffect(() => {
    if (shownPageRef.current === page) return
    shownPageRef.current = page
    window.scrollTo(0, 0)
  }, [page])

  if (isForbidden || failure?.kind === 'forbidden') return <ForbiddenPage />
  if (failure?.kind === 'other') return <ErrorPage />

  return (
    <PageLayout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <div className="mb-4 flex items-baseline gap-3">
          <h1 className="text-xl font-bold">환불 관리</h1>
          {!failure && data && data.refunds.length > 0 && (
            <p className="text-sm text-(--color-muted)">환불 {data.totalCount.toLocaleString()}건</p>
          )}
        </div>

        {failure?.kind === 'failed' ? (
          <Notice message="환불을 불러오지 못했습니다.">
            <Button variant="secondary" onClick={reload}>
              다시 불러오기
            </Button>
          </Notice>
        ) : failure?.kind === 'invalid' ? (
          <Notice message="주소가 잘못됐습니다.">
            <FirstPageLink />
          </Notice>
        ) : data ? (
          <Refunds
            data={data}
            page={page}
            onReload={reload}
            isSending={isSending}
            onRequest={(refund) => void request(refund)}
          />
        ) : (
          <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
            <Spinner />
          </div>
        )}
      </motion.div>
    </PageLayout>
  )
}
