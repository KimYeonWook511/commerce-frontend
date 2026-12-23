import { useLocation, useNavigate } from 'react-router-dom'
import type { Login } from '../api/auth'
import { useAuthStore } from '../store/authStore'

const mockLoginOf = (email: string): Login => ({
  accessToken: 'mock-access-token',
  expiresIn: 1800,
  member: { memberId: 1, email, role: 'ROLE_USER' },
})

export function useLogin() {
  const startLogin = useAuthStore((state) => state.startLogin)
  const navigate = useNavigate()
  const location = useLocation()

  return (email: string) => {
    startLogin(mockLoginOf(email))
    const from = (location.state as { from?: string })?.from ?? '/'
    navigate(from, { replace: true })
  }
}

export function useSignup() {
  const startLogin = useAuthStore((state) => state.startLogin)
  const navigate = useNavigate()

  return (email: string) => {
    startLogin(mockLoginOf(email))
    navigate('/')
  }
}
