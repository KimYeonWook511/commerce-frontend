import axios, { isAxiosError } from 'axios'
import { logError } from '../logError'
import { MalformedResponseError } from './errors'

export interface SignupRequest {
  email: string
  password: string
  username: string
}

export interface LoginRequest {
  email: string
  password: string
}

const MEMBER_ROLES = ['ROLE_USER', 'ROLE_ADMIN'] as const

export type MemberRole = (typeof MEMBER_ROLES)[number]

export interface Member {
  memberId: number
  email: string
  role: MemberRole
}

export interface Login {
  accessToken: string
  /** 응답을 받은 때부터 access token을 쓸 수 있는 시간(초) */
  expiresIn: number
  member: Member
}

/** 화면이 이유를 구분해 보이거나 로그인을 끝낼 `code`다. 나머지 실패는 모두 결과를 모름이다. */
const REJECTION_CODES = {
  signup: ['INVALID_REQUEST', 'EMAIL_ALREADY_REGISTERED', 'MEMBER_CREATED_WITHOUT_LOGIN'],
  login: ['INVALID_REQUEST', 'INVALID_CREDENTIALS', 'LOGIN_UNAVAILABLE'],
  reissue: ['REFRESH_TOKEN_REJECTED'],
  logout: [],
} as const

/** 계약에 있지만 결과를 모름으로 다루는 `code`다. 계약에 없는 것과 달리 console에 남기지 않는다. */
const UNKNOWN_RESULT_CODES = {
  signup: ['INTERNAL_ERROR'],
  login: ['INTERNAL_ERROR'],
  reissue: ['INTERNAL_ERROR', 'LOGIN_UNAVAILABLE'],
  logout: ['INTERNAL_ERROR', 'LOGIN_UNAVAILABLE'],
} as const

type AuthRequestKind = keyof typeof REJECTION_CODES

export type AuthRejectionCode = (typeof REJECTION_CODES)[AuthRequestKind][number]

const REQUEST_FIELDS = ['email', 'password', 'username'] as const

/** `INVALID_REQUEST`가 알려 준 칸별 사유 */
export type FieldReasons = Partial<Record<(typeof REQUEST_FIELDS)[number], string>>

/** axios 오류에는 보낸 비밀번호와 받은 토큰이 들어 있어, 분류한 결과만 옮겨 담는다. */
export class AuthError extends Error {
  /** `RESULT_UNKNOWN`이면 서버가 처리했는지 모른다. */
  readonly code: AuthRejectionCode | 'RESULT_UNKNOWN'
  readonly fieldReasons: FieldReasons

  constructor(code: AuthRejectionCode | 'RESULT_UNKNOWN', fieldReasons: FieldReasons = {}) {
    super('인증 요청이 성공하지 못했습니다')
    this.name = 'AuthError'
    this.code = code
    this.fieldReasons = fieldReasons
  }
}

const authClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
  withCredentials: true,
  timeout: 10_000,
})

export const signup = ({ email, password, username }: SignupRequest): Promise<Login> =>
  send('signup', { email, password, username }, parseLogin)

export const login = ({ email, password }: LoginRequest): Promise<Login> =>
  send('login', { email, password }, parseLogin)

export const reissue = (): Promise<Login> => send('reissue', undefined, parseLogin)

export const logout = async (): Promise<void> => {
  await send('logout', undefined, (body, status) => (status === 200 && body.code === 'SUCCESS' ? true : null))
}

/** `parse`는 성공 응답의 모양이 어긋나면 `null`을 돌려준다. */
async function send<T>(
  request: AuthRequestKind,
  requestBody: SignupRequest | LoginRequest | undefined,
  parse: (body: Record<string, unknown>, status: number) => T | null,
): Promise<T> {
  let response
  try {
    response = await authClient.post<unknown>(`/auth/${request}`, requestBody)
  } catch (error) {
    throw toAuthError(request, error)
  }

  const result = isRecord(response.data) ? parse(response.data, response.status) : null
  if (result === null) {
    logError(new MalformedResponseError())
    throw new AuthError('RESULT_UNKNOWN')
  }
  return result
}

function toAuthError(request: AuthRequestKind, error: unknown): AuthError {
  const body: unknown = isAxiosError(error) ? error.response?.data : undefined
  if (!isRecord(body) || typeof body.code !== 'string' || body.code === '') return new AuthError('RESULT_UNKNOWN')

  const rejection = (REJECTION_CODES[request] as readonly AuthRejectionCode[]).find((code) => code === body.code)
  if (rejection) return new AuthError(rejection, rejection === 'INVALID_REQUEST' ? toFieldReasons(body.data) : {})

  if (!(UNKNOWN_RESULT_CODES[request] as readonly string[]).includes(body.code)) {
    logError(new Error('인증 요청이 계약에 없는 code를 받았습니다'))
  }
  return new AuthError('RESULT_UNKNOWN')
}

function toFieldReasons(data: unknown): FieldReasons {
  const reasons: FieldReasons = {}
  if (!isRecord(data)) return reasons
  for (const field of REQUEST_FIELDS) {
    const reason = data[field]
    if (typeof reason === 'string') reasons[field] = reason
  }
  return reasons
}

function parseLogin({ data }: Record<string, unknown>): Login | null {
  if (!isRecord(data)) return null
  const { accessToken, expiresIn } = data
  const member = parseMember(data.member)
  if (typeof accessToken !== 'string' || accessToken === '' || !isPositiveInteger(expiresIn) || !member) return null
  return { accessToken, expiresIn, member }
}

/** 모양이 어긋나면 `null`이다. */
export function parseMember(value: unknown): Member | null {
  if (!isRecord(value)) return null
  const { memberId, email } = value
  const role = MEMBER_ROLES.find((known) => known === value.role)
  if (!isPositiveInteger(memberId) || typeof email !== 'string' || email === '' || !role) return null
  return { memberId, email, role }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0
}
