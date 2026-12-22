import { isAxiosError } from 'axios'

/** 서버가 4xx로 답했다. 그 밖의 실패는 응답을 못 받았거나 서버 오류로 본다. */
export const isClientErrorResponse = (error: unknown): boolean => {
  if (!isAxiosError(error) || !error.response) return false
  const { status } = error.response
  return status >= 400 && status < 500
}

export const isNotFoundResponse = (error: unknown): boolean => isAxiosError(error) && error.response?.status === 404

/** 모양이 어긋난 성공 응답이다. 서버가 `code`를 실어 거절한 것과 구분한다. */
export class MalformedResponseError extends Error {
  constructor() {
    super('응답의 모양이 계약과 다릅니다')
    this.name = 'MalformedResponseError'
  }
}
