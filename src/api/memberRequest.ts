import { isAxiosError, type AxiosRequestConfig } from 'axios'
import { LoginError, requestAsMember, type RequestAsMemberOptions } from './client'
import { MalformedResponseError, NoResponseError } from './errors'

const DEFAULT_TIMEOUT_MS = 10_000

interface MemberRequestOptions extends RequestAsMemberOptions {
  successStatus: number
  /** 서버가 `code`를 실어 거절한 응답을 던질 오류로 바꾼다. `data`는 검사하지 않은 값이다. */
  toError: (code: string, data: unknown) => Error
  /** 응답을 기다리는 시간. 다시 보낸 요청은 새로 센다. */
  timeoutMs?: number
}

/** 로그인이 필요한 요청을 보내고 성공 응답의 `data`를 돌려준다. `data`의 모양은 부르는 쪽이 검사한다. */
export async function requestData(
  memberId: number,
  config: AxiosRequestConfig,
  { successStatus, toError, timeoutMs = DEFAULT_TIMEOUT_MS, ...options }: MemberRequestOptions,
): Promise<unknown> {
  let response
  try {
    response = await requestAsMember(memberId, { ...config, timeout: timeoutMs }, options)
  } catch (error) {
    // axios 오류에는 요청 헤더의 토큰이 들어 있어 그대로 던지거나 `cause`로 달지 않는다.
    throw isAxiosError<unknown>(error) ? toSafeError(error.response?.data, toError) : error
  }

  const { status, data: body } = response
  if (status !== successStatus || !isRecord(body) || body.code !== 'SUCCESS') throw new MalformedResponseError()
  return body.data
}

function toSafeError(body: unknown, toError: MemberRequestOptions['toError']): Error {
  if (!isRecord(body) || typeof body.code !== 'string' || body.code === '') return new NoResponseError()
  return body.code === 'UNAUTHORIZED' ? new LoginError('unavailable') : toError(body.code, body.data)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
