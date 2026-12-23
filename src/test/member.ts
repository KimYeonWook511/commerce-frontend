import type { Login, MemberRole } from '../api/auth'
import { useAuthStore } from '../store/authStore'
import type { Answer } from './authServer'

/** 이메일로만 정해져, 모듈을 새로 읽어도 같은 이메일은 같은 회원 번호다. */
export const memberIdOf = (email: string) => {
  let hash = 0
  for (const char of email) hash = (hash * 31 + char.charCodeAt(0)) % 2_147_483_647
  return hash + 1
}

const loginOf = (email: string, role: MemberRole): Login => ({
  accessToken: 'test-access-token',
  expiresIn: 1800,
  member: { memberId: memberIdOf(email), email, role },
})

/** `email`의 회원이 받는 가입과 로그인의 성공 응답이다. */
export const loginAnswer = (email: string, role: MemberRole = 'ROLE_USER'): Answer => ({
  status: 200,
  body: { code: 'SUCCESS', message: '성공', data: loginOf(email, role) },
})

/** 로그인시킨다. `localStorage`를 비우려면 먼저 비운다. 나중에 비우면 저장한 로그인 기록만 사라진다. */
export const signIn = (email: string, role: MemberRole = 'ROLE_USER') =>
  useAuthStore.getState().startLogin(loginOf(email, role))

export const signOut = () => {
  useAuthStore.getState().endLogin()
}
