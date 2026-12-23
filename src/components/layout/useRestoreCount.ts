import { useEffect, useState } from 'react'

/** 브라우저가 떠 있던 화면을 통째로 되살린 횟수다. */
export function useRestoreCount() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setCount((current) => current + 1)
    }
    window.addEventListener('pageshow', handlePageShow)
    return () => window.removeEventListener('pageshow', handlePageShow)
  }, [])

  return count
}
