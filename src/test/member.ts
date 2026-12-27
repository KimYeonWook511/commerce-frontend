import type { Login, MemberRole } from '../api/auth'
import { useAuthStore } from '../store/authStore'
import { handleWith, type Answer } from './authServer'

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

export const LOGOUT_ANSWER: Answer = { status: 200, body: { code: 'SUCCESS', message: '성공', data: null } }

/** 로그인시킨다. `localStorage`를 비우려면 먼저 비운다. 나중에 비우면 저장한 로그인 기록만 사라진다. */
export const signIn = (email: string, role: MemberRole = 'ROLE_USER') =>
  useAuthStore.getState().startLogin(loginOf(email, role))

export const signOut = () => {
  useAuthStore.getState().endLogin()
}

/** 재발급에는 지금 로그인한 회원으로, 로그아웃에는 성공으로 답한다. 앱의 실제 경로를 그리는 테스트가 먼저 부른다. */
export const answerAsMember = () => {
  handleWith('/auth/reissue', async () => {
    const { user } = useAuthStore.getState()
    if (!user) throw new Error('로그인하지 않았는데 재발급을 보냈습니다')
    return loginAnswer(user.email, user.role)
  })
  handleWith('/auth/logout', async () => LOGOUT_ANSWER)
}

/** 요청에 실린 토큰은 회원마다 다르지 않아, 요청을 받은 때 로그인한 회원의 것으로 본다. */
export const signedInEmail = () => {
  const { user } = useAuthStore.getState()
  if (!user) throw new Error('로그인하지 않았는데 요청을 보냈습니다')
  return user.email
}
