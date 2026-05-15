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

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  refreshToken: localStorage.getItem('refreshToken'),
  user: null,

  setTokens: (accessToken, refreshToken) => {
    localStorage.setItem('refreshToken', refreshToken)
    try {
      const payload = JSON.parse(atob(accessToken.split('.')[1]))
      set({ accessToken, refreshToken, user: { email: payload.sub, role: payload.role } })
    } catch {
      set({ accessToken, refreshToken, user: null })
    }
  },

  setAccessToken: (accessToken) => {
    try {
      const payload = JSON.parse(atob(accessToken.split('.')[1]))
      set({ accessToken, user: { email: payload.sub, role: payload.role } })
    } catch {
      set({ accessToken, user: null })
    }
  },

  clearAuth: () => {
    localStorage.removeItem('refreshToken')
    set({ accessToken: null, refreshToken: null, user: null })
  },
}))
