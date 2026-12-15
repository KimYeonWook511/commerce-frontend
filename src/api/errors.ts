import { isAxiosError } from 'axios'

/** 서버가 4xx로 답했다. 그 밖의 실패는 응답을 못 받았거나 서버 오류로 본다. */
export const isClientErrorResponse = (error: unknown): boolean => {
  if (!isAxiosError(error) || !error.response) return false
  const { status } = error.response
  return status >= 400 && status < 500
}

export const isNotFoundResponse = (error: unknown): boolean => isAxiosError(error) && error.response?.status === 404
