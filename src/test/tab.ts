import { vi } from 'vitest'

/** 탭을 새로 연 것처럼 store와 API 모듈을 새로 불러온다. `localStorage`는 모든 탭이 함께 쓴다. */
export const openTab = async () => {
  vi.resetModules()
  const { useAuthStore } = await import('../store/authStore')
  const session = await import('../api/session')
  const { requestAsMember } = await import('../api/client')
  return { store: useAuthStore.getState, ...session, requestAsMember }
}

export type Tab = Awaited<ReturnType<typeof openTab>>
