import PageLayout from '../components/layout/PageLayout'
import EmptyState from '../components/ui/EmptyState'

export default function ForbiddenPage() {
  return (
    <PageLayout>
      <EmptyState title="권한이 없습니다" action={{ label: '홈으로 가기', href: '/' }} />
    </PageLayout>
  )
}
