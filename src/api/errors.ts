import { isAxiosError } from 'axios'

/** 서버가 4xx로 답했다. 그 밖의 실패는 응답을 못 받았거나 서버 오류로 본다. */
export const isClientErrorResponse = (error: unknown): boolean => {
  if (!isAxiosError(error) || !error.response) return false
  const { status } = error.response
  return status >= 400 && status < 500
}

/** 모양이 어긋난 성공 응답이다. 서버가 `code`를 실어 거절한 것과 구분한다. */
export class MalformedResponseError extends Error {
  constructor() {
    super('응답의 모양이 계약과 다릅니다')
    this.name = 'MalformedResponseError'
  }
}

/** 응답을 받지 못했거나 `code`가 없는 오류 응답을 받아, 서버가 처리했는지 알 수 없다. */
export class NoResponseError extends Error {
  constructor() {
    super('응답을 받지 못했습니다')
    this.name = 'NoResponseError'
  }
}

/** 요청한 화면이 사라졌거나 보낼 때가 지나 보내지 않은 것이다. */
export class RequestAbandonedError extends Error {
  constructor() {
    super('더는 필요하지 않은 요청이라 보내지 않았습니다')
    this.name = 'RequestAbandonedError'
  }
}
