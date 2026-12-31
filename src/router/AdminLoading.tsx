import { Suspense } from 'react'
import { Outlet, useRouteError } from 'react-router-dom'
import PageLayout from '../components/layout/PageLayout'
import Button from '../components/ui/Button'
import Spinner from '../components/ui/Spinner'
import ErrorPage from '../pages/ErrorPage'
import { AdminLoadError } from './adminLoadError'

/** 관리자 화면의 코드를 내려받는 동안 스피너를 보인다. */
export function AdminLoading() {
  return (
    <Suspense
      fallback={
        <PageLayout>
          <div role="status" aria-label="불러오는 중" className="flex justify-center py-20">
            <Spinner />
          </div>
        </PageLayout>
      }
    >
      <Outlet />
    </Suspense>
  )
}

/** 내려받지 못했으면 페이지를 다시 열게 한다. 배포로 파일 이름이 바뀌었으면 다시 열어야 새 파일을 받는다. */
export function AdminErrorPage() {
  if (!(useRouteError() instanceof AdminLoadError)) return <ErrorPage />
  return (
    <PageLayout>
      <div className="flex flex-col items-center gap-4 py-20 text-center">
        <p className="text-(--color-muted)">화면을 불러오지 못했습니다.</p>
        <Button variant="secondary" onClick={() => window.location.reload()}>
          새로고침
        </Button>
      </div>
    </PageLayout>
  )
}
