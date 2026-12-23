import type { MemberRole } from '../api/auth'
import { useAuthStore } from '../store/authStore'

/** 이메일로만 정해져, 모듈을 새로 읽어도 같은 이메일은 같은 회원 번호다. */
const memberIdOf = (email: string) => {
  let hash = 0
  for (const char of email) hash = (hash * 31 + char.charCodeAt(0)) % 2_147_483_647
  return hash + 1
}

/** 로그인시킨다. `localStorage`를 비우려면 먼저 비운다. 나중에 비우면 저장한 로그인 기록만 사라진다. */
export const signIn = (email: string, role: MemberRole = 'ROLE_USER') =>
  useAuthStore.getState().startLogin({
    accessToken: 'test-access-token',
    expiresIn: 1800,
    member: { memberId: memberIdOf(email), email, role },
  })

export const signOut = () => {
  useAuthStore.getState().endLogin()
}
