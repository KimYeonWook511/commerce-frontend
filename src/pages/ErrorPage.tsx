import EmptyState from '../components/ui/EmptyState'

/** 오류를 낸 것이 머리글일 수도 있어 머리글 없이 그린다. */
export default function ErrorPage() {
  return (
    <main className="max-w-6xl mx-auto px-4 md:px-8 py-8">
      <EmptyState
        title="문제가 생겼습니다"
        description="화면을 보여 주지 못했습니다"
        action={{ label: '홈으로 가기', href: '/' }}
      />
    </main>
  )
}
