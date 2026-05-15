import { create } from 'zustand'

interface User {
  email: string
  role: string
}

interface AuthState {
  accessToken: string | null
  refreshToken: string | null
  user: User | null
  setTokens: (accessToken: string, refreshToken: string) => void
  setAccessToken: (accessToken: string) => void
  clearAuth: () => void
}

function restoreUser(): User | null {
  const raw = localStorage.getItem('user')
  if (!raw) return null
  try {
    return JSON.parse(raw) as User
  } catch {
    return null
  }
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  refreshToken: localStorage.getItem('refreshToken'),
  user: restoreUser(),

  setTokens: (accessToken, refreshToken) => {
    try {
      const payload = JSON.parse(atob(accessToken.split('.')[1]))
      const user: User = { email: payload.sub, role: payload.role }
      localStorage.setItem('refreshToken', refreshToken)
      localStorage.setItem('user', JSON.stringify(user))
      set({ accessToken, refreshToken, user })
    } catch {
      localStorage.removeItem('refreshToken')
      localStorage.removeItem('user')
      set({ accessToken: null, refreshToken: null, user: null })
    }
  },

  setAccessToken: (accessToken) => {
    try {
      const payload = JSON.parse(atob(accessToken.split('.')[1]))
      const user: User = { email: payload.sub, role: payload.role }
      localStorage.setItem('user', JSON.stringify(user))
      set({ accessToken, user })
    } catch {
      localStorage.removeItem('user')
      set({ accessToken: null, user: null })
    }
  },

  clearAuth: () => {
    localStorage.removeItem('refreshToken')
    localStorage.removeItem('user')
    set({ accessToken: null, refreshToken: null, user: null })
  },
}))
