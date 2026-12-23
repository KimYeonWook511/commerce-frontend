import { logError } from '../logError'
import { useAuthStore } from '../store/authStore'
import { AuthError, reissue as sendReissue } from './auth'

/** 처음 보낸 것을 뺀, 다시 보내는 횟수와 간격 */
export const RESEND = {
  /** 응답이 없거나 서버가 처리했는지 알 수 없을 때 */
  resultUnknown: { count: 3, intervalMs: 3_000 },
  /** 재발급이 거부됐을 때. 겹친 재발급의 성공 응답이 그사이 쿠키를 바꿨을 수 있어 확인한다 */
  reissueRejected: { count: 2, intervalMs: 1_000 },
} as const

const LOCK_WAIT_MS = 10_000

/**
 * `continued`는 새 access token을 받음, `changed`는 기다리는 동안 로그인이 바뀜,
 * `ended`는 로그인하지 않은 상태, `unavailable`은 답을 받지 못해 로그인을 그대로 둠이다.
 */
export type ReissueResult = 'continued' | 'changed' | 'ended' | 'unavailable'

/** 차례가 오면 `task`를 부르고 끝날 때까지 잠금을 쥔다. 기다리는 동안 `signal`이 중단되면 reject한다. */
export type ReissueLock = <T>(signal: AbortSignal, task: () => Promise<T>) => Promise<T>

let lock: ReissueLock = (_, task) => task()

/** 같은 브라우저의 탭이 재발급을 하나씩 보내게 할 잠금을 넣는다. 넣지 않으면 잠그지 않고 보낸다. */
export const setReissueLock = (reissueLock: ReissueLock) => {
  lock = reissueLock
}

let running: { loginId: string; result: Promise<ReissueResult> } | null = null

/** 지금 로그인을 이어 간다. 같은 로그인의 재발급이 이미 돌고 있으면 그 결과를 함께 기다린다. */
export const reissue = async (): Promise<ReissueResult> => {
  const { loginId } = useAuthStore.getState()
  if (loginId === null) return 'ended'
  if (running?.loginId === loginId) return running.result

  const started = { loginId, result: reissueUntilSettled(loginId) }
  running = started
  try {
    return await started.result
  } finally {
    if (running === started) running = null
  }
}

async function reissueUntilSettled(loginId: string): Promise<ReissueResult> {
  let rejectedCount = 0
  let unknownCount = 0
  for (;;) {
    const isLastRejection = rejectedCount === RESEND.reissueRejected.count
    const outcome = await withLock(() => reissueOnce(loginId, isLastRejection))
    if (outcome === 'rejected') {
      rejectedCount += 1
      await wait(RESEND.reissueRejected.intervalMs)
    } else if (outcome === 'unknown') {
      if (unknownCount === RESEND.resultUnknown.count) return 'unavailable'
      unknownCount += 1
      await wait(RESEND.resultUnknown.intervalMs)
    } else {
      return outcome
    }
  }
}

type Outcome = 'continued' | 'changed' | 'ended' | 'rejected' | 'unknown'

/** 정한 시간 안에 잠금을 얻지 못하면 보내지 않고 결과를 모름으로 본다. */
async function withLock(send: () => Promise<Outcome>): Promise<Outcome> {
  const controller = new AbortController()
  const { signal } = controller
  const timer = setTimeout(() => controller.abort(), LOCK_WAIT_MS)
  try {
    return await lock(signal, async () => {
      if (signal.aborted) return 'unknown'
      clearTimeout(timer)
      return send()
    })
  } catch (error) {
    if (!signal.aborted) logError(error)
    return 'unknown'
  } finally {
    clearTimeout(timer)
  }
}

/** 다른 탭이 끼어들지 않도록 답을 적용하는 것까지 잠금 안에서 한다. */
async function reissueOnce(loginId: string, isLastRejection: boolean): Promise<Outcome> {
  const change = findLoginChange(loginId)
  if (change) return change

  let login
  try {
    login = await sendReissue()
  } catch (error) {
    if (!(error instanceof AuthError) || error.code !== 'REFRESH_TOKEN_REJECTED') return 'unknown'
    if (!isLastRejection) return 'rejected'
    return useAuthStore.getState().endLogin(loginId) ? 'ended' : (findLoginChange(loginId) ?? 'changed')
  }

  const applied = useAuthStore.getState().continueLogin(loginId, login)
  return applied === 'skipped' ? (findLoginChange(loginId) ?? 'changed') : applied
}

/** 기록을 다시 읽어 `loginId`의 로그인이 그대로면 `null`을 돌려준다. */
function findLoginChange(loginId: string): 'changed' | 'ended' | null {
  useAuthStore.getState().syncFromStorage()
  const current = useAuthStore.getState().loginId
  if (current === null) return 'ended'
  return current === loginId ? null : 'changed'
}

export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
