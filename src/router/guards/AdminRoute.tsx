import { Outlet } from 'react-router-dom'
import ForbiddenPage from '../../pages/ForbiddenPage'
import { useAuthStore } from '../../store/authStore'
import MemberOnly from './MemberOnly'

export default function AdminRoute() {
  const isAdmin = useAuthStore((s) => s.user?.role === 'ROLE_ADMIN')
  return <MemberOnly>{isAdmin ? <Outlet /> : <ForbiddenPage />}</MemberOnly>
}
