import { create } from 'zustand'
import { v4 as uuidv4 } from 'uuid'
import { parseMember, type Login, type Member } from '../api/auth'

const STORAGE_KEY = 'login'
/** 예전 로그인이 남긴 항목이다. 읽지 않고 지운다. */
const LEGACY_KEYS = ['user', 'refreshToken']

/** 같은 브라우저의 모든 탭이 따르는 로그인 기록이다. */
interface LoginRecord {
  user: Member
  loginId: string
}

const toLoginRecord = (raw: string): LoginRecord | null => {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const { user: rawUser, loginId } = parsed as Record<string, unknown>
  const user = parseMember(rawUser)
  return user && typeof loginId === 'string' && loginId !== '' ? { user, loginId } : null
}

/** 기록이 없거나 모양이 어긋나면 `null`, 저장소를 읽지 못하면 `undefined`다. */
const readRecord = (): LoginRecord | null | undefined => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw === null ? null : toLoginRecord(raw)
  } catch {
    return undefined
  }
}

const writeRecord = (record: LoginRecord): boolean => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

const removeItem = (key: string): boolean => {
  try {
    localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

const isSameMember = (a: Member | null, b: Member) =>
  a !== null && a.memberId === b.memberId && a.email === b.email && a.role === b.role

const NO_TOKEN = { accessToken: null, accessTokenExpiresAt: null }
const SIGNED_OUT = { user: null, loginId: null, ...NO_TOKEN }

const tokenOf = ({ accessToken, expiresIn }: Login) => ({
  accessToken,
  accessTokenExpiresAt: Date.now() + expiresIn * 1000,
})

/** `continued`는 같은 회원으로 이어짐, `changed`는 다른 회원으로 바뀜, `skipped`는 적용하지 않음이다. */
export type ContinueLoginResult = 'continued' | 'changed' | 'skipped'

interface AuthState {
  /** 로그인한 회원. 없으면 로그인하지 않은 것이다 */
  user: Member | null
  /** 로그인할 때마다 새로 만드는 값. 앞 로그인의 늦은 응답을 가려낸다 */
  loginId: string | null
  accessToken: string | null
  /** access token을 쓸 수 있는 마지막 때(ms) */
  accessTokenExpiresAt: number | null
  startLogin: (login: Login) => void
  /** 재발급의 성공 응답을 적용한다. 재발급을 보낸 로그인이 지금 로그인일 때만 바꾼다. */
  continueLogin: (loginId: string, login: Login) => ContinueLoginResult
  /** `loginId`를 주면 지금 로그인일 때만 끝낸다. 끝냈는지를 돌려준다. */
  endLogin: (loginId?: string) => boolean
  /** 다른 탭이 바꾼 기록을 따른다. */
  syncFromStorage: () => void
}

export const useAuthStore = create<AuthState>()((set, get) => {
  /** 마지막으로 바꾼 것을 저장소에 남기지 못했다. 그동안은 저장소의 기록이 아니라 메모리가 맞다. */
  let isMemoryOnly = false

  const save = (record: LoginRecord) => {
    isMemoryOnly = !writeRecord(record)
  }

  /** `storage` 이벤트는 늦게 올 수 있어 메모리가 아니라 저장소의 기록을 지금 로그인으로 본다. */
  const currentLogin = (): LoginRecord | null => {
    const record = isMemoryOnly ? undefined : readRecord()
    if (record !== undefined) return record
    const { user, loginId } = get()
    return user && loginId !== null ? { user, loginId } : null
  }

  LEGACY_KEYS.forEach(removeItem)

  return {
    ...SIGNED_OUT,
    ...readRecord(),

    startLogin: (login) => {
      const record = { user: login.member, loginId: uuidv4() }
      save(record)
      set({ ...record, ...tokenOf(login) })
    },

    continueLogin: (loginId, login) => {
      const current = currentLogin()
      if (current?.loginId !== loginId) return 'skipped'
      if (current.user.memberId !== login.member.memberId) {
        get().startLogin(login)
        return 'changed'
      }
      const record = { user: login.member, loginId }
      save(record)
      set({ ...record, ...tokenOf(login) })
      return 'continued'
    },

    endLogin: (loginId) => {
      if (loginId !== undefined && currentLogin()?.loginId !== loginId) return false
      isMemoryOnly = !removeItem(STORAGE_KEY)
      set(SIGNED_OUT)
      return true
    },

    syncFromStorage: () => {
      const record = isMemoryOnly ? undefined : readRecord()
      if (record === undefined) return
      if (record === null) {
        set(SIGNED_OUT)
        return
      }
      const { user, loginId } = get()
      if (record.loginId !== loginId) set({ ...record, ...NO_TOKEN })
      else if (!isSameMember(user, record.user)) set({ user: record.user })
    },
  }
})
