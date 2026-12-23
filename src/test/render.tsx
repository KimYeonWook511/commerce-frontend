import { StrictMode, type ReactElement, type ReactNode } from 'react'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, renderHook } from '@testing-library/react'
import {
  MemoryRouter,
  RouterProvider,
  type InitialEntry,
  type RouteObject,
} from 'react-router-dom'
import { createQueryClient } from '../queryClient'
import { createRouterWithHistory } from './history'

type ProviderOptions = {
  /** 처음 열 주소 */
  route?: string
  /** 새로고침·다른 탭은 생략해 새로 만들고, 같은 탭으로 돌아오는 것은 앞의 것을 넘긴다 */
  queryClient?: QueryClient
}

type RenderOptions = Omit<ProviderOptions, 'route'> & {
  /** 처음 열 주소. 방문 기록의 state를 실으려면 `{ pathname, state }`로 준다. 여럿이면 방문 기록이고 마지막 것을 연다 */
  route?: InitialEntry | InitialEntry[]
  /** `ui`를 둘 경로 패턴. `useParams`를 쓰는 화면이면 지정한다 */
  path?: string
  /** 이동해 갈 다른 화면 */
  routes?: RouteObject[]
}

export function renderWithProviders(
  ui: ReactElement,
  { route = '/', path = '*', routes = [], queryClient = createQueryClient() }: RenderOptions = {},
) {
  const router = createRouterWithHistory([{ path, element: ui }, ...routes], [route].flat())
  const result = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
  return { ...result, router, queryClient }
}

export function renderHookWithProviders<Result, Props>(
  hook: (props: Props) => Result,
  { route = '/', queryClient = createQueryClient() }: ProviderOptions = {},
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
      </QueryClientProvider>
    </StrictMode>
  )
  const result = renderHook(hook, { wrapper })
  return { ...result, queryClient }
}
