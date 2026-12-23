import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Login, Member } from '../api/auth'

const STORAGE_KEY = 'login'
const NOW = new Date('2026-12-23T09:00:00Z')
const BUYER: Member = { memberId: 1, email: 'buyer@example.com', role: 'ROLE_USER' }
const OTHER: Member = { memberId: 2, email: 'other@example.com', role: 'ROLE_ADMIN' }

const loginOf = (member: Member, accessToken = `token-of-${member.memberId}`): Login => ({
  accessToken,
  expiresIn: 1800,
  member,
})

/** 탭을 새로 열거나 새로고침한 것처럼 store를 새로 만든다. 저장소는 함께 쓴다. */
const openTab = async () => {
  vi.resetModules()
  const { useAuthStore } = await import('./authStore')
  return useAuthStore.getState
}

const openSignedInTab = async (member = BUYER) => {
  const tab = await openTab()
  tab().startLogin(loginOf(member))
  return { tab, loginId: tab().loginId! }
}

const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown
const deny = (method: 'getItem' | 'setItem' | 'removeItem') =>
  vi.spyOn(Storage.prototype, method).mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError')
  })

const SIGNED_OUT = { user: null, loginId: null, accessToken: null, accessTokenExpiresAt: null }

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('로그인 시작', () => {
  it('회원, 새 로그인 구분 값, 토큰과 만료되는 때를 둔다', async () => {
    const { tab } = await openSignedInTab()

    expect(tab()).toMatchObject({
      user: BUYER,
      accessToken: 'token-of-1',
      accessTokenExpiresAt: NOW.getTime() + 1_800_000,
    })
    expect(tab().loginId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('저장소에는 회원 번호·이메일·역할과 로그인 구분 값만 둔다', async () => {
    const { loginId } = await openSignedInTab()

    expect(Object.keys(localStorage)).toEqual([STORAGE_KEY])
    expect(stored()).toEqual({ user: BUYER, loginId })
  })

  it('같은 회원이 다시 로그인해도 로그인 구분 값이 바뀐다', async () => {
    const { tab, loginId } = await openSignedInTab()
    tab().startLogin(loginOf(BUYER))

    expect(tab().loginId).not.toBe(loginId)
  })
})

describe('앱을 엶', () => {
  it('저장된 회원으로 열리고 access token은 없다', async () => {
    const { loginId } = await openSignedInTab()
    const reloaded = await openTab()

    expect(reloaded()).toMatchObject({ ...SIGNED_OUT, user: BUYER, loginId })
  })

  it('예전 로그인이 남긴 항목은 읽지 않고 지운다', async () => {
    localStorage.setItem('user', JSON.stringify(BUYER))
    localStorage.setItem('refreshToken', 'old-refresh-token')
    localStorage.setItem('orderCancelKey:1:key-a', '')
    const tab = await openTab()

    expect(tab()).toMatchObject(SIGNED_OUT)
    expect(Object.keys(localStorage)).toEqual(['orderCancelKey:1:key-a'])
  })

  it.each([
    ['JSON이 아니다', '{broken'],
    ['객체가 아니다', 'null'],
    ['회원이 없다', JSON.stringify({ loginId: 'a' })],
    ['회원 번호가 없다', JSON.stringify({ user: { email: BUYER.email, role: BUYER.role }, loginId: 'a' })],
    ['역할이 계약의 값이 아니다', JSON.stringify({ user: { ...BUYER, role: 'USER' }, loginId: 'a' })],
    ['로그인 구분 값이 없다', JSON.stringify({ user: BUYER })],
    ['로그인 구분 값이 빈 문자열이다', JSON.stringify({ user: BUYER, loginId: '' })],
  ])('기록이 %s면 로그인하지 않은 채로 열린다', async (_, raw) => {
    localStorage.setItem(STORAGE_KEY, raw)

    expect((await openTab())()).toMatchObject(SIGNED_OUT)
  })
})

describe('로그인 끝내기', () => {
  it('기록과 토큰을 지운다', async () => {
    const { tab, loginId } = await openSignedInTab()

    expect(tab().endLogin(loginId)).toBe(true)
    expect(tab()).toMatchObject(SIGNED_OUT)
    expect(localStorage).toHaveLength(0)
  })

  it('로그인 구분 값을 주지 않으면 다른 탭이 바꾼 로그인도 끝낸다', async () => {
    const { tab } = await openSignedInTab()
    await openSignedInTab(OTHER)

    expect(tab().endLogin()).toBe(true)
    expect(tab()).toMatchObject(SIGNED_OUT)
    expect(localStorage).toHaveLength(0)
  })
})

describe('로그인 이어 가기', () => {
  it('같은 회원이면 로그인 구분 값을 두고 토큰과 회원 정보를 바꾼다', async () => {
    const { tab, loginId } = await openSignedInTab()
    const changed: Member = { ...BUYER, email: 'renamed@example.com', role: 'ROLE_ADMIN' }
    vi.advanceTimersByTime(60_000)

    expect(tab().continueLogin(loginId, loginOf(changed, 'next-token'))).toBe('continued')
    expect(tab()).toMatchObject({
      user: changed,
      loginId,
      accessToken: 'next-token',
      accessTokenExpiresAt: NOW.getTime() + 60_000 + 1_800_000,
    })
    expect(stored()).toEqual({ user: changed, loginId })
  })

  it('다른 회원이면 새 로그인 구분 값으로 그 회원이 된다', async () => {
    const { tab, loginId } = await openSignedInTab()

    expect(tab().continueLogin(loginId, loginOf(OTHER))).toBe('changed')
    expect(tab()).toMatchObject({ user: OTHER, accessToken: 'token-of-2' })
    expect(tab().loginId).not.toBe(loginId)
    expect(stored()).toEqual({ user: OTHER, loginId: tab().loginId })
  })
})

describe('앞 로그인의 늦은 응답', () => {
  const later: [string, Member][] = [
    ['다른 회원으로', OTHER],
    ['같은 회원으로', BUYER],
  ]

  it.each(later)('이 탭에서 %s 다시 로그인했으면 늦은 성공과 거부를 적용하지 않는다', async (_, member) => {
    const { tab, loginId } = await openSignedInTab()
    tab().startLogin(loginOf(member, 'new-token'))
    const current = { ...tab() }

    expect(tab().continueLogin(loginId, loginOf(BUYER, 'late-token'))).toBe('skipped')
    expect(tab().endLogin(loginId)).toBe(false)
    expect(tab()).toEqual(current)
    expect(stored()).toEqual({ user: member, loginId: current.loginId })
  })

  it.each(later)(
    '다른 탭에서 %s 다시 로그인한 것을 아직 몰라도 늦은 성공과 거부가 새 로그인의 기록을 바꾸지 않는다',
    async (_, member) => {
      const { tab, loginId } = await openSignedInTab()
      const { loginId: newLoginId } = await openSignedInTab(member)
      expect(tab().loginId).toBe(loginId)

      expect(tab().continueLogin(loginId, loginOf(BUYER, 'late-token'))).toBe('skipped')
      expect(tab().endLogin(loginId)).toBe(false)
      expect(tab().accessToken).not.toBe('late-token')
      expect(stored()).toEqual({ user: member, loginId: newLoginId })
    },
  )

  it('로그아웃했으면 늦은 성공이 로그인을 되살리지 않는다', async () => {
    const { tab, loginId } = await openSignedInTab()
    tab().endLogin()

    expect(tab().continueLogin(loginId, loginOf(BUYER))).toBe('skipped')
    expect(tab()).toMatchObject(SIGNED_OUT)
    expect(localStorage).toHaveLength(0)
  })

  it('다른 탭에서 로그아웃한 것을 아직 몰라도 늦은 성공이 로그인을 되살리지 않는다', async () => {
    const { tab, loginId } = await openSignedInTab()
    const otherTab = await openTab()
    otherTab().endLogin()

    expect(tab().continueLogin(loginId, loginOf(BUYER))).toBe('skipped')
    expect(localStorage).toHaveLength(0)
  })
})

describe('다른 탭이 바꾼 기록', () => {
  it.each([
    ['다른 회원으로', OTHER],
    ['같은 회원으로', BUYER],
  ])('%s 다시 로그인했으면 그 로그인으로 바뀌고 access token을 버린다', async (_, member) => {
    const { tab } = await openSignedInTab()
    const { loginId } = await openSignedInTab(member)
    tab().syncFromStorage()

    expect(tab()).toMatchObject({ ...SIGNED_OUT, user: member, loginId })
  })

  it('로그아웃했으면 로그인하지 않은 상태가 된다', async () => {
    const { tab } = await openSignedInTab()
    const otherTab = await openTab()
    otherTab().endLogin()
    tab().syncFromStorage()

    expect(tab()).toMatchObject(SIGNED_OUT)
  })

  it('같은 로그인의 회원 정보만 바뀌었으면 access token은 그대로다', async () => {
    const { tab, loginId } = await openSignedInTab()
    const changed: Member = { ...BUYER, role: 'ROLE_ADMIN' }
    const otherTab = await openTab()
    otherTab().continueLogin(loginId, loginOf(changed, 'other-tab-token'))
    tab().syncFromStorage()

    expect(tab()).toMatchObject({ user: changed, loginId, accessToken: 'token-of-1' })
  })
})

describe('저장소를 쓸 수 없음', () => {
  it('읽을 수 없어도 로그인하지 않은 채로 열린다', async () => {
    deny('getItem')
    deny('removeItem')

    expect((await openTab())()).toMatchObject(SIGNED_OUT)
  })

  it('읽을 수 없으면 다시 읽어도 로그인이 그대로다', async () => {
    const { tab, loginId } = await openSignedInTab()
    deny('getItem')
    tab().syncFromStorage()

    expect(tab()).toMatchObject({ user: BUYER, loginId, accessToken: 'token-of-1' })
  })

  it('쓸 수 없어도 로그인한 탭은 로그인돼 있고, 기록이 없는 것을 다른 탭의 로그아웃으로 보지 않는다', async () => {
    deny('setItem')
    const { tab, loginId } = await openSignedInTab()
    tab().syncFromStorage()

    expect(stored()).toBeNull()
    expect(tab()).toMatchObject({ user: BUYER, loginId, accessToken: 'token-of-1' })
  })

  it('쓸 수 없는 동안에는 메모리의 로그인 구분 값으로 늦은 응답을 가려낸다', async () => {
    deny('setItem')
    const { tab, loginId: earlier } = await openSignedInTab()
    tab().startLogin(loginOf(BUYER))
    const loginId = tab().loginId!

    expect(tab().continueLogin(earlier, loginOf(BUYER, 'late-token'))).toBe('skipped')
    expect(tab().endLogin(earlier)).toBe(false)
    expect(tab().continueLogin(loginId, loginOf(BUYER, 'next-token'))).toBe('continued')
    expect(tab().accessToken).toBe('next-token')
    expect(tab().endLogin(loginId)).toBe(true)
    expect(tab()).toMatchObject(SIGNED_OUT)
  })

  it('다시 쓸 수 있게 되면 기록을 남기고 다른 탭을 따른다', async () => {
    const write = deny('setItem')
    const { tab, loginId } = await openSignedInTab()
    write.mockRestore()
    tab().continueLogin(loginId, loginOf(BUYER))
    expect(stored()).toEqual({ user: BUYER, loginId })

    localStorage.removeItem(STORAGE_KEY)
    tab().syncFromStorage()
    expect(tab()).toMatchObject(SIGNED_OUT)
  })

  it('기록을 지우지 못했어도 끝낸 로그인이 이 탭에서 되살아나지 않는다', async () => {
    const { tab, loginId } = await openSignedInTab()
    deny('removeItem')

    expect(tab().endLogin(loginId)).toBe(true)
    tab().syncFromStorage()
    expect(tab()).toMatchObject(SIGNED_OUT)
  })
})
