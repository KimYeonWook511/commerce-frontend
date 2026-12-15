import { RouterProvider } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import router from './router'
import { createQueryClient } from './queryClient'

const queryClient = createQueryClient()

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      {/* 오류는 React root가 남긴다. 넘기지 않으면 React Router가 오류 객체를 통째로 남긴다. */}
      <RouterProvider router={router} onError={() => {}} />
    </QueryClientProvider>
  )
}
