import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { logError } from './logError'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('logError', () => {
  it('오류의 stack을 남기고 요청 헤더의 토큰은 남기지 않는다', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const headers = new AxiosHeaders({ Authorization: 'Bearer secret-token' })
    const error = new AxiosError('Network Error', AxiosError.ERR_NETWORK, { headers })

    logError(error)

    const logged = JSON.stringify(consoleError.mock.calls)
    expect(logged).toContain('Network Error')
    expect(logged).not.toContain('secret-token')
  })

  it('Error가 아닌 값은 내용을 남기지 않는다', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    logError({ email: 'buyer@example.com' })

    expect(JSON.stringify(consoleError.mock.calls)).not.toContain('buyer@example.com')
  })
})
