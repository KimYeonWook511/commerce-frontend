import { AxiosError, AxiosHeaders } from 'axios'
import { describe, expect, it } from 'vitest'
import { createQueryClient } from './queryClient'

const config = { headers: new AxiosHeaders() }
const responded = (status: number) =>
  new AxiosError(`Request failed with status code ${status}`, undefined, config, undefined, {
    status,
    statusText: '',
    data: null,
    headers: {},
    config,
  })
const noResponse = () => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)

describe('createQueryClient', () => {
  const queries = createQueryClient().getDefaultOptions().queries
  const retry = queries?.retry as (failureCount: number, error: unknown) => boolean

  it.each([
    ['응답을 받지 못했', noResponse()],
    ['5xx를 받았', responded(500)],
    ['서버 응답이 아닌 오류가 났', new Error('응답을 받지 못했습니다')],
  ])('조회가 %s으면 3초 간격으로 3번까지 다시 부른다', (_, error) => {
    expect(retry(0, error)).toBe(true)
    expect(retry(2, error)).toBe(true)
    expect(retry(3, error)).toBe(false)
    expect(queries?.retryDelay).toBe(3_000)
  })

  it.each([400, 401, 403, 404])('%i 응답은 다시 부르지 않는다', (status) => {
    expect(retry(0, responded(status))).toBe(false)
  })

  it('화면을 열 때마다 새로 부르고 화면이 닫히면 받은 값을 남기지 않는다', () => {
    expect(queries?.staleTime).toBe(0)
    expect(queries?.gcTime).toBe(0)
  })

  it('부를 때마다 cache가 비어 있는 새 QueryClient를 만든다', () => {
    const first = createQueryClient()
    first.setQueryData(['key'], 'value')

    const second = createQueryClient()

    expect(second).not.toBe(first)
    expect(second.getQueryData(['key'])).toBeUndefined()
  })
})
