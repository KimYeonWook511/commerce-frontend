import { useMutation } from '@tanstack/react-query'
import { login, signup, type AuthError, type Login, type LoginRequest, type SignupRequest } from '../api/auth'
import { useAuthStore } from '../store/authStore'

/**
 * 로그인은 `mutate`에 넘기는 콜백이 아니라 여기서 시작해야 응답 전에 화면을 떠나도 적용된다.
 * `gcTime`은 보낸 비밀번호가 cache에 남지 않게 0으로 둔다.
 */
const useStartLogin = <Request>(request: (body: Request) => Promise<Login>) => {
  const startLogin = useAuthStore((state) => state.startLogin)
  return useMutation<Login, AuthError, Request>({
    mutationFn: (body) => request(body),
    onSuccess: (received) => startLogin(received),
    gcTime: 0,
    networkMode: 'always',
  })
}

export const useLogin = () => useStartLogin<LoginRequest>(login)

export const useSignup = () => useStartLogin<SignupRequest>(signup)
