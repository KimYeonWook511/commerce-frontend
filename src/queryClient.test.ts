import { describe, expect, it } from 'vitest'
import { createQueryClient } from './queryClient'

describe('createQueryClient', () => {
  it('조회를 한 번 다시 시도하고 1분 동안 신선한 것으로 본다', () => {
    const queries = createQueryClient().getDefaultOptions().queries

    expect(queries?.retry).toBe(1)
    expect(queries?.staleTime).toBe(60_000)
  })

  it('부를 때마다 cache가 비어 있는 새 QueryClient를 만든다', () => {
    const first = createQueryClient()
    first.setQueryData(['key'], 'value')

    const second = createQueryClient()

    expect(second).not.toBe(first)
    expect(second.getQueryData(['key'])).toBeUndefined()
  })
})
