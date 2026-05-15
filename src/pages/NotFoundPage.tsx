import { motion } from 'framer-motion'
import PageLayout from '../components/layout/PageLayout'
import EmptyState from '../components/ui/EmptyState'

export default function NotFoundPage() {
  return (
    <PageLayout>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <EmptyState
          title="404"
          description="페이지를 찾을 수 없습니다"
          action={{ label: '홈으로 가기', href: '/' }}
        />
      </motion.div>
    </PageLayout>
  )
}
