import { StrictMode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { RouterProvider, type InitialEntry } from 'react-router-dom'
import { vi } from 'vitest'
import { createQueryClient } from '../queryClient'
import { routes } from '../router'
import { createRouterWithHistory, historyOf } from './history'
import { leavePage } from './tossSdk'

/** 화면을 오가는 테스트가 쓴다. fake timer를 켜고 부른다. */
export const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

/** 내려받고 있는 관리자 화면의 코드를 다 받을 때까지 기다린다. */
export const waitForAdminPages = async () => {
  await act(() => vi.dynamicImportSettled())
  await advance(0)
}

/** 앱의 실제 경로를 그린다. `entries`는 방문 기록이고 마지막 것을 연다. */
export async function openApp(...entries: InitialEntry[]) {
  const router = createRouterWithHistory(routes, entries)
  const rendered = render(
    <StrictMode>
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
  await waitForAdminPages()
  return { ...rendered, router }
}

export type App = Awaited<ReturnType<typeof openApp>>

/** 새로고침은 같은 주소와 방문 기록의 state로 새 cache에서 다시 그린다. */
export async function refresh({ router, unmount }: App) {
  const { location } = router.state
  unmount()
  return openApp(location)
}

/** 결제사가 `url`로 돌려보내 페이지가 새로 열린다. access token 없이 시작하고 방문 기록은 이어진다. */
export async function returnFromPg(app: App, url: string) {
  await leavePage(app)
  return openApp(...historyOf(app.router), url)
}

export const goBack = async ({ router }: App) => {
  await act(async () => {
    await router.navigate(-1)
  })
  await advance(0)
}

/** `persisted`가 `true`면 브라우저가 떠 있던 화면을 통째로 되살린 것이고, `false`면 처음 연 것이다. */
export const restoreFromCache = async (persisted: boolean) => {
  act(() => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))
  })
  await advance(0)
}

export const press = async (element: HTMLElement) => {
  fireEvent.click(element)
  await advance(0)
}

export const fill = (values: Record<string, string>) => {
  for (const [label, value] of Object.entries(values)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
}

export const valueOf = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value

/** 그 칸 아래에 보이는 이유. 없으면 `undefined`다 */
export const reasonOf = (label: string) => screen.getByLabelText(label).nextElementSibling?.textContent

export const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
export const alertText = () => screen.queryByRole('alert')?.textContent

/** console에 남긴 것 전부. 오류는 눈에 보이지 않는 항목까지 펼친다. */
export const loggedText = (logged: unknown[][]) =>
  logged
    .flat()
    .map((value) => (value instanceof Error ? `${value.stack} ${JSON.stringify({ ...value })}` : String(value)))
    .join('\n')

/** 방문 기록의 state까지 본다. */
export const screenOf = ({ router }: App) => {
  const { pathname, search, hash, state } = router.state.location
  return { pathname, search, hash, state: state as unknown }
}
