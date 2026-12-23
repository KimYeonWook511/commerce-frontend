import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { NO_ANSWER, answerWith, sentRequests, type Answer } from '../test/authServer'
import { AuthError, login, logout, reissue, signup } from './auth'

const EMAIL = ' Buyer@Example.com '
const PASSWORD = '  pass word  '
const USERNAME = '  홍 길동 '
const ACCESS_TOKEN = 'secret-access-token'
const MEMBER = { memberId: 7, email: 'buyer@example.com', role: 'ROLE_USER' }
const DATA = { accessToken: ACCESS_TOKEN, expiresIn: 1800, member: { ...MEMBER, username: '홍 길동' } }
const LOGIN = { accessToken: ACCESS_TOKEN, expiresIn: 1800, member: MEMBER }

const succeed = (data: unknown, status = 200): Answer => ({ status, body: { code: 'SUCCESS', message: '성공', data } })
const fail = (status: number, code: string, data: unknown = null): Answer => ({
  status,
  body: { code, message: `${EMAIL} 요청 실패`, data },
})

const REQUESTS = {
  signup: () => signup({ email: EMAIL, password: PASSWORD, username: USERNAME }),
  login: () => login({ email: EMAIL, password: PASSWORD }),
  reissue: () => reissue(),
  logout: () => logout(),
}
type RequestName = keyof typeof REQUESTS
const REQUEST_NAMES = Object.keys(REQUESTS) as RequestName[]
const LOGIN_REQUEST_NAMES = REQUEST_NAMES.filter((name) => name !== 'logout')

const failureOf = async (request: Promise<unknown>): Promise<AuthError> => {
  const error = await request.then(
    () => null,
    (reason: unknown) => reason,
  )
  if (!(error instanceof AuthError)) throw new Error('AuthError로 끝나지 않았습니다')
  return error
}

/** 정한 답을 받은 요청의 실패 */
const failureFrom = (name: RequestName, answer: Answer) => {
  answerWith(`/auth/${name}`, answer)
  return failureOf(REQUESTS[name]())
}

let consoleError: MockInstance<typeof console.error>

beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('보내는 요청', () => {
  it('가입은 적은 이메일, 비밀번호, 이름을 다듬지 않고 보낸다', async () => {
    answerWith('/auth/signup', succeed(DATA, 201))
    await REQUESTS.signup()

    expect(sentRequests()).toHaveLength(1)
    expect(sentRequests()[0].body).toEqual({ email: EMAIL, password: PASSWORD, username: USERNAME })
  })

  it('로그인은 적은 이메일과 비밀번호를 다듬지 않고 보낸다', async () => {
    answerWith('/auth/login', succeed(DATA))
    await REQUESTS.login()

    expect(sentRequests()).toHaveLength(1)
    expect(sentRequests()[0].body).toEqual({ email: EMAIL, password: PASSWORD })
  })

  it.each(['reissue', 'logout'] as const)('%s는 본문 없이 보낸다', async (name) => {
    answerWith(`/auth/${name}`, succeed(name === 'logout' ? null : DATA))
    await REQUESTS[name]()

    expect(sentRequests()).toHaveLength(1)
    expect(sentRequests()[0].body).toBeUndefined()
  })

  it.each(REQUEST_NAMES)('%s는 앞서 받은 access token이 있어도 쿠키만 주고받고 토큰을 싣지 않는다', async (name) => {
    answerWith('/auth/login', succeed(DATA))
    await REQUESTS.login()
    answerWith(`/auth/${name}`, succeed(name === 'logout' ? null : DATA))
    await REQUESTS[name]()

    const request = sentRequests()[1]
    expect(request).toMatchObject({
      method: 'POST',
      url: `${import.meta.env.VITE_API_BASE_URL ?? ''}/auth/${name}`,
      withCredentials: true,
    })
    expect(Object.keys(request.headers)).not.toContain('authorization')
    expect(JSON.stringify(request)).not.toContain(ACCESS_TOKEN)
  })
})

describe('성공 응답', () => {
  it.each([
    ['signup', 201],
    ['login', 200],
    ['reissue', 200],
  ] as const)('%s는 토큰, 유효 시간, 회원 번호·이메일·역할만 돌려준다', async (name, status) => {
    answerWith(`/auth/${name}`, succeed(DATA, status))

    await expect(REQUESTS[name]()).resolves.toEqual(LOGIN)
  })

  it('운영자의 역할과 계약의 상한을 넘는 유효 시간도 받은 그대로 돌려준다', async () => {
    const member = { ...MEMBER, role: 'ROLE_ADMIN' }
    answerWith('/auth/login', succeed({ ...DATA, expiresIn: 3600, member }))

    await expect(REQUESTS.login()).resolves.toEqual({ ...LOGIN, expiresIn: 3600, member })
  })

  it.each([
    ['data가 없다', null],
    ['access token이 없다', { ...DATA, accessToken: undefined }],
    ['access token이 빈 문자열이다', { ...DATA, accessToken: '' }],
    ['유효 시간이 0이다', { ...DATA, expiresIn: 0 }],
    ['유효 시간이 정수가 아니다', { ...DATA, expiresIn: 1.5 }],
    ['유효 시간이 문자열이다', { ...DATA, expiresIn: '1800' }],
    ['회원이 없다', { ...DATA, member: undefined }],
    ['회원 번호가 0이다', { ...DATA, member: { ...MEMBER, memberId: 0 } }],
    ['회원 번호가 문자열이다', { ...DATA, member: { ...MEMBER, memberId: '7' } }],
    ['이메일이 빈 문자열이다', { ...DATA, member: { ...MEMBER, email: '' } }],
    ['역할이 계약의 값이 아니다', { ...DATA, member: { ...MEMBER, role: 'USER' } }],
  ])('%s면 가입, 로그인, 재발급 모두 결과를 모름이고 console에 남긴다', async (_, data) => {
    for (const name of LOGIN_REQUEST_NAMES) {
      consoleError.mockClear()

      expect((await failureFrom(name, succeed(data))).code).toBe('RESULT_UNKNOWN')
      expect(consoleError).toHaveBeenCalledTimes(1)
    }
  })

  it('로그아웃은 상태 200이고 code가 SUCCESS일 때만 성공이다', async () => {
    answerWith('/auth/logout', succeed(null))
    await expect(logout()).resolves.toBeUndefined()

    for (const answer of [succeed(null, 202), { status: 200 }, { status: 200, body: { code: 'OK' } }]) {
      expect((await failureFrom('logout', answer)).code).toBe('RESULT_UNKNOWN')
    }
  })
})

describe('실패 분류', () => {
  it.each([
    ['signup', 400, 'INVALID_REQUEST'],
    ['signup', 409, 'EMAIL_ALREADY_REGISTERED'],
    ['signup', 500, 'MEMBER_CREATED_WITHOUT_LOGIN'],
    ['login', 400, 'INVALID_REQUEST'],
    ['login', 401, 'INVALID_CREDENTIALS'],
    ['login', 503, 'LOGIN_UNAVAILABLE'],
    ['reissue', 401, 'REFRESH_TOKEN_REJECTED'],
  ] as const)('%s가 %i %s를 받으면 그 code의 거부다', async (name, status, code) => {
    expect((await failureFrom(name, fail(status, code))).code).toBe(code)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each([
    ['signup', 500, 'INTERNAL_ERROR'],
    ['login', 500, 'INTERNAL_ERROR'],
    ['reissue', 500, 'INTERNAL_ERROR'],
    ['reissue', 503, 'LOGIN_UNAVAILABLE'],
    ['logout', 500, 'INTERNAL_ERROR'],
    ['logout', 503, 'LOGIN_UNAVAILABLE'],
  ] as const)('%s가 %i %s를 받으면 결과를 모름이다', async (name, status, code) => {
    expect((await failureFrom(name, fail(status, code))).code).toBe('RESULT_UNKNOWN')
    expect(consoleError).not.toHaveBeenCalled()
  })

  it.each([
    ['signup', 401, 'INVALID_CREDENTIALS'],
    ['login', 409, 'EMAIL_ALREADY_REGISTERED'],
    ['reissue', 401, 'UNAUTHORIZED'],
    ['logout', 401, 'REFRESH_TOKEN_REJECTED'],
    ['login', 418, 'SOMETHING_NEW'],
  ] as const)('%s가 그 요청의 계약에 없는 %i %s를 받으면 결과를 모름이고 console에 남긴다', async (name, status, code) => {
    expect((await failureFrom(name, fail(status, code))).code).toBe('RESULT_UNKNOWN')
    expect(consoleError).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(code)
  })

  it.each(REQUEST_NAMES)('%s가 code 없는 503을 받으면 결과를 모름이다', async (name) => {
    expect((await failureFrom(name, { status: 503 })).code).toBe('RESULT_UNKNOWN')
  })

  it('INVALID_REQUEST면 칸별 사유만 담고, 사유가 없거나 모양이 어긋난 칸은 뺀다', async () => {
    const reasons = { email: '이메일 형식이 아닙니다', password: '8자 이상이어야 합니다' }
    const failure = await failureFrom('signup', fail(400, 'INVALID_REQUEST', { ...reasons, username: 3, other: '모르는 칸' }))
    expect(failure.fieldReasons).toEqual(reasons)

    expect((await failureFrom('signup', fail(400, 'INVALID_REQUEST'))).fieldReasons).toEqual({})
  })
})

describe('응답을 기다리는 시간', () => {
  it.each(REQUEST_NAMES)('%s는 10초 안에 응답이 없으면 결과를 모름으로 끝난다', async (name) => {
    vi.useFakeTimers()
    answerWith(`/auth/${name}`, NO_ANSWER)
    const settled = vi.fn()
    const failure = failureOf(REQUESTS[name]())
    void failure.then(settled)

    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect((await failure).code).toBe('RESULT_UNKNOWN')
    expect(sentRequests()).toHaveLength(1)
  })
})

describe('비밀 값', () => {
  it.each([
    ['거부', fail(400, 'INVALID_REQUEST')],
    ['계약에 없는 code', fail(400, `${PASSWORD}${ACCESS_TOKEN}`, DATA)],
    ['모양이 어긋난 성공 응답', succeed({ ...DATA, member: { ...MEMBER, role: 'USER' } })],
  ])('%s의 오류와 console에 비밀번호, 토큰, 이메일이 없고 원래 오류도 달지 않는다', async (_, answer) => {
    const failure = await failureFrom('login', answer)

    const exposed = [
      JSON.stringify(consoleError.mock.calls),
      JSON.stringify(failure, Object.getOwnPropertyNames(failure)),
    ].join('\n')
    for (const secret of [PASSWORD.trim(), ACCESS_TOKEN, EMAIL.trim(), MEMBER.email]) {
      expect(exposed).not.toContain(secret)
    }
    expect(failure.cause).toBeUndefined()
  })
})
