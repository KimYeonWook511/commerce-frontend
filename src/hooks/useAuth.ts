import { useLocation, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'

function createFakeToken(email: string): string {
  const payload = btoa(JSON.stringify({ sub: email, role: 'ROLE_USER' }))
  return `mock.${payload}.mock`
}

export function useLogin() {
  const setTokens = useAuthStore((state) => state.setTokens)
  const navigate = useNavigate()
  const location = useLocation()

  return (email: string) => {
    const token = createFakeToken(email)
    setTokens(token, token)
    const from = (location.state as { from?: string })?.from ?? '/'
    navigate(from, { replace: true })
  }
}

export function useSignup() {
  const setTokens = useAuthStore((state) => state.setTokens)
  const navigate = useNavigate()

  return (email: string) => {
    const token = createFakeToken(email)
    setTokens(token, token)
    navigate('/')
  }
}
