import axios, { isAxiosError, type AxiosRequestConfig, type AxiosResponse } from 'axios'
import { useAuthStore } from '../store/authStore'
import { RequestAbandonedError } from './errors'
import { reissue, type ReissueResult } from './session'

/** 로그인이 필요 없는 요청을 보낸다. 로그인이 필요한 요청은 `requestAsMember`로 보낸다. */
const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
})

export default apiClient

type LoginErrorReason = Exclude<ReissueResult, 'continued'>

/** 요청을 시작한 회원의 로그인이 이어지지 않는다. */
export class LoginError extends Error {
  readonly reason: LoginErrorReason

  constructor(reason: LoginErrorReason) {
    super('요청을 시작한 회원의 로그인이 이어지지 않습니다')
    this.name = 'LoginError'
    this.reason = reason
  }
}

export interface RequestAsMemberOptions {
  /** `UNAUTHORIZED`를 받으면 한 번 다시 보낼지 */
  resend?: boolean
  /** 보내기 직전마다 불러 `false`면 보내지 않고 `RequestAbandonedError`를 던진다. */
  isWanted?: () => boolean
}

/**
 * 화면이 보고 있는 회원(`memberId`)의 요청을 보낸다. 지금 회원이 다르면 보내지 않는다.
 * `UNAUTHORIZED`를 받은 요청은 `resend`가 `true`일 때만 한 번 다시 보낸다.
 */
export async function requestAsMember<T = unknown>(
  memberId: number,
  config: AxiosRequestConfig,
  { resend = false, isWanted }: RequestAsMemberOptions = {},
): Promise<AxiosResponse<T>> {
  const accessToken = await prepareToSend(memberId, isWanted)
  try {
    return await send<T>(config, accessToken)
  } catch (error) {
    if (!isUnauthorized(error)) throw error

    assertSameMember(memberId)
    const latest = usableAccessToken()
    if (latest === null || latest === accessToken) await continueLogin()
    if (!resend) throw error
    return send<T>(config, await prepareToSend(memberId, isWanted))
  }
}

/** 보내기 직전마다 불러, 지금 회원과 요청이 아직 필요한지를 확인하고 실을 access token을 돌려준다. */
async function prepareToSend(memberId: number, isWanted?: () => boolean): Promise<string> {
  assertSameMember(memberId)
  if (usableAccessToken() === null) {
    await continueLogin()
    assertSameMember(memberId)
  }
  const { accessToken } = useAuthStore.getState()
  // 재발급 직후 다른 탭에서 다시 로그인하면 이 탭의 토큰은 버려진다.
  if (accessToken === null) throw new LoginError('changed')
  if (isWanted?.() === false) throw new RequestAbandonedError()
  return accessToken
}

function assertSameMember(memberId: number) {
  useAuthStore.getState().syncFromStorage()
  const { user } = useAuthStore.getState()
  if (user === null) throw new LoginError('ended')
  if (user.memberId !== memberId) throw new LoginError('changed')
}

function usableAccessToken(): string | null {
  const { accessToken, accessTokenExpiresAt } = useAuthStore.getState()
  return accessTokenExpiresAt !== null && Date.now() < accessTokenExpiresAt ? accessToken : null
}

async function continueLogin() {
  const result = await reissue()
  if (result !== 'continued') throw new LoginError(result)
}

const send = <T>(config: AxiosRequestConfig, accessToken: string) =>
  apiClient.request<T>({ ...config, headers: { ...config.headers, Authorization: `Bearer ${accessToken}` } })

function isUnauthorized(error: unknown): boolean {
  if (!isAxiosError<{ code?: unknown } | null>(error)) return false
  return error.response?.status === 401 && error.response.data?.code === 'UNAUTHORIZED'
}
