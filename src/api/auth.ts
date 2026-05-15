import apiClient from './client'

export interface SignupRequest {
  email: string
  password: string
  username: string
}

export interface LoginRequest {
  email: string
  password: string
}

export interface TokenResponse {
  accessToken: string
  refreshToken: string
}

export const signup = async (body: SignupRequest): Promise<TokenResponse> => {
  const res = await apiClient.post('/auth/signup', body)
  return res.data.data
}

export const login = async (body: LoginRequest): Promise<TokenResponse> => {
  const res = await apiClient.post('/auth/login', body)
  return res.data.data
}
