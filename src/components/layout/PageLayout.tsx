import { type ReactNode } from 'react'
import Header from './Header'

export default function PageLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <main className="max-w-6xl mx-auto px-4 md:px-8 py-8">{children}</main>
    </>
  )
}
