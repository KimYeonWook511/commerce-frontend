import { useEffect, useRef } from 'react'

/** 이 hook을 쓰는 화면이 떠 있는지다. 화면이 사라진 뒤에는 남은 재시도를 보내지 않는 데 쓴다. */
export function useMountedRef() {
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  return mountedRef
}
