import { Fragment, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { LOGIN_PATH, authScreenStateFrom } from '../../components/auth/returnTo'
import { useAuthStore } from '../../store/authStore'

/** 로그인하지 않았으면 로그인 화면으로 보내고, 회원이 바뀌면 `children`을 새로 그린다. */
export default function MemberOnly({ children }: { children: ReactNode }) {
  const memberId = useAuthStore((s) => s.user?.memberId)
  const location = useLocation()
  /** 마지막으로 이 화면을 본 회원. 로그인이 끝난 뒤에도 남는다 */
  const [viewerId, setViewerId] = useState(memberId)
  if (memberId !== undefined && memberId !== viewerId) setViewerId(memberId)

  if (memberId === undefined) {
    return <Navigate to={LOGIN_PATH} state={authScreenStateFrom(location, viewerId)} replace />
  }
  return <Fragment key={memberId}>{children}</Fragment>
}
