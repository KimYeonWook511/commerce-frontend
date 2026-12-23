import { useEffect, useState } from 'react'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  login,
  logout as sendLogout,
  signup,
  type AuthError,
  type Login,
  type LoginRequest,
  type SignupRequest,
} from '../api/auth'
import { RESEND, reissue, wait, type ReissueResult } from '../api/session'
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

const LOGOUT_KEY = ['logout'] as const

/**
 * `unknown`은 다시 보내도 성공 응답을 받지 못해 로그인을 그대로 둠,
 * `stopped`는 그사이 로그인이 바뀌었거나 없어져 그만둠이다. 그만둔 것은 실패가 아니므로 알리지 않는다.
 */
export type LogoutResult = 'succeeded' | 'unknown' | 'stopped'

/** 화면을 옮겨도 이어지고, 어느 화면에서든 `isLoggingOut`으로 처리 중인지 안다. */
export function useLogout() {
  const queryClient = useQueryClient()
  const { mutateAsync } = useMutation({
    mutationKey: LOGOUT_KEY,
    mutationFn: () => logoutUntilSettled(),
    networkMode: 'always',
  })
  const isLoggingOut = useIsMutating({ mutationKey: LOGOUT_KEY }) > 0

  /** 이미 처리 중이면 보내지 않고 `null`로 끝난다. */
  const logout = async (): Promise<LogoutResult | null> => {
    // 렌더된 값은 버튼이 막히기 전에 다시 누른 것을 막지 못한다.
    if (queryClient.isMutating({ mutationKey: LOGOUT_KEY }) > 0) return null
    return mutateAsync()
  }

  return { logout, isLoggingOut }
}

/** TanStack Query의 재시도는 탭이 가려진 동안 멈추므로 여기서 다시 보낸다. */
async function logoutUntilSettled(): Promise<LogoutResult> {
  const loginId = readLoginId()
  if (loginId === null) return 'stopped'

  for (let resends = 0; ; resends++) {
    try {
      await sendLogout()
      // 성공 응답이 쿠키를 지웠으므로 그사이 바뀐 로그인도 이어 갈 수 없다.
      useAuthStore.getState().endLogin()
      return 'succeeded'
    } catch {
      const isLast = resends === RESEND.resultUnknown.count
      if (!isLast) await wait(RESEND.resultUnknown.intervalMs)
      // 같은 회원이 다시 로그인한 것도 가려내도록 회원 번호가 아니라 로그인 구분 값으로 비교한다.
      if (readLoginId() !== loginId) return 'stopped'
      if (isLast) return 'unknown'
    }
  }
}

/** 다른 탭이 바꾼 기록까지 읽은 지금 로그인의 구분 값이다. */
function readLoginId(): string | null {
  useAuthStore.getState().syncFromStorage()
  return useAuthStore.getState().loginId
}

/** 앱을 열 때 저장된 로그인이 이어지는지 한 번 확인한다. 확인하는 동안은 `undefined`다. */
export function useRestoreLogin(): ReissueResult | undefined {
  const [result, setResult] = useState<ReissueResult>()

  useEffect(() => {
    void reissue().then(setResult)
  }, [])

  return result
}
