import { QueryClient } from '@tanstack/react-query'
import { isClientErrorResponse } from './api/errors'

const QUERY_RETRY_LIMIT = 3
const QUERY_RETRY_DELAY_MS = 3_000

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // 4xx는 다시 불러도 같은 답이 온다.
        retry: (failureCount, error) => failureCount < QUERY_RETRY_LIMIT && !isClientErrorResponse(error),
        retryDelay: QUERY_RETRY_DELAY_MS,
        // 화면을 열 때마다 서버에 새로 묻고, 화면이 닫히면 받은 값을 남기지 않는다.
        staleTime: 0,
        gcTime: 0,
      },
    },
  })
}
