import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { toast } from 'sonner'
import { setReissueLock } from '../../api/session'
import { useRestoreLogin } from '../../hooks/useAuth'
import { useAuthStore } from '../../store/authStore'

// 첫 재발급부터 잠그도록 그리기 전에 넣는다. HTTPS나 localhost가 아니면 `navigator.locks`가 없다.
if (navigator.locks) {
  setReissueLock((signal, task) => navigator.locks.request('reissue', { signal }, task))
}

/** 모든 경로를 감싸 로그인이 이어지는지 확인하고 다른 탭의 변경을 따른다. 확인을 기다리지 않고 화면을 그린다. */
export default function AuthRoot() {
  const restored = useRestoreLogin()

  useEffect(() => {
    if (restored === 'unavailable') toast.error('로그인을 확인하지 못했습니다. 잠시 뒤 다시 해 주세요.')
  }, [restored])

  useEffect(() => {
    const sync = () => useAuthStore.getState().syncFromStorage()
    const syncWhenVisible = () => {
      if (document.visibilityState === 'visible') sync()
    }
    window.addEventListener('storage', sync)
    // 뒤로 와 되살아난 화면과 숨어 있던 화면은 `storage` 이벤트를 놓쳤을 수 있다.
    window.addEventListener('pageshow', sync)
    document.addEventListener('visibilitychange', syncWhenVisible)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', sync)
      document.removeEventListener('visibilitychange', syncWhenVisible)
    }
  }, [])

  return <Outlet />
}
