import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { destinationOf } from '../../components/auth/returnTo'
import { useAuthStore } from '../../store/authStore'

/** 로그인돼 있으면 돌아갈 화면으로 옮긴다. 로그인에 성공한 뒤의 이동도 여기서만 한다. */
export default function GuestRoute() {
  const memberId = useAuthStore((s) => s.user?.memberId)
  const location = useLocation()
  if (memberId === undefined) return <Outlet />

  const { to, state } = destinationOf(location.state, memberId)
  return <Navigate to={to} state={state} replace />
}
