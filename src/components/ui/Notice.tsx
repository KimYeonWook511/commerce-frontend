import type { ReactNode } from 'react'

/** 목록이 놓일 자리에 보이는 안내다. */
export default function Notice({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 py-20 text-center">
      <p className="text-(--color-muted)">{message}</p>
      {children}
    </div>
  )
}
