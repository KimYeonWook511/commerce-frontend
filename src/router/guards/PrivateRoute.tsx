import { Outlet } from 'react-router-dom'
import MemberOnly from './MemberOnly'

export default function PrivateRoute() {
  return (
    <MemberOnly>
      <Outlet />
    </MemberOnly>
  )
}
