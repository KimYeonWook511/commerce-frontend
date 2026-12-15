import { render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useProduct } from '../hooks/useProducts'
import { createQueryClient } from '../queryClient'
import { routes } from '.'

vi.mock('../hooks/useProducts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useProducts')>()),
  useProduct: vi.fn(),
}))

afterEach(() => {
  vi.restoreAllMocks()
})

describe('routes', () => {
  it('화면을 그리다 오류가 나면 오류 화면과 홈으로 가는 링크를 보인다', () => {
    vi.mocked(useProduct).mockImplementation(() => {
      throw new TypeError('그리다 난 오류')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const router = createMemoryRouter(routes, { initialEntries: ['/products/1'] })

    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
  })
})
