import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { NO_ANSWER, answerWith, handleWith, sentRequests, type Answer } from '../test/authServer'
import { openTab, type Tab } from '../test/tab'
import type { Login, Member } from './auth'
import type { ReissueLock } from './session'

const PATH = '/auth/reissue'
const BUYER: Member = { memberId: 1, email: 'buyer@example.com', role: 'ROLE_USER' }
const OTHER: Member = { memberId: 2, email: 'other@example.com', role: 'ROLE_USER' }

const loginOf = (member: Member, accessToken: string): Login => ({ accessToken, expiresIn: 1800, member })
const succeed = (member = BUYER, accessToken = 'reissued'): Answer => ({
  status: 200,
  body: { code: 'SUCCESS', message: '성공', data: loginOf(member, accessToken) },
})
const fail = (status: number, code: string): Answer => ({ status, body: { code, message: '실패', data: null } })
const REJECTED = fail(401, 'REFRESH_TOKEN_REJECTED')
const UNAVAILABLE = fail(503, 'LOGIN_UNAVAILABLE')
const INTERNAL_ERROR = fail(500, 'INTERNAL_ERROR')

const RESPONSE_MS = 100
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const answerLate = (answer: Answer) =>
  handleWith(PATH, async () => {
    await wait(RESPONSE_MS)
    return answer
  })

/** 브라우저의 쿠키와 서버의 토큰 교체를 대신한다. 성공 응답이 와야 쿠키가 바뀌므로 그 전에 겹쳐 온 재발급은 거부된다. */
const startTokenServer = () => {
  let cookie = 0
  let latest = 0
  let rejectedCount = 0
  handleWith(PATH, async () => {
    const isAccepted = cookie === latest
    if (isAccepted) latest += 1
    else rejectedCount += 1
    const issued = latest
    await wait(RESPONSE_MS)
    if (!isAccepted) return REJECTED
    cookie = issued
    return succeed(BUYER, `token-${issued}`)
  })
  return { rejectedCount: () => rejectedCount }
}

/** 브라우저의 잠금처럼 먼저 기다린 순서대로 하나씩 쥐게 한다. */
const createLock = (): ReissueLock => {
  const waiting: (() => void)[] = []
  let isHeld = false
  return async (signal, task) => {
    if (isHeld) {
      await new Promise<void>((resolve, reject) => {
        waiting.push(resolve)
        signal.addEventListener('abort', () => {
          const index = waiting.indexOf(resolve)
          if (index >= 0) waiting.splice(index, 1)
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
    }
    isHeld = true
    try {
      return await task()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else isHeld = false
    }
  }
}

const openSignedInTab = async () => {
  const tab = await openTab()
  tab.store().startLogin(loginOf(BUYER, 'first'))
  return tab
}

/** 같은 로그인을 보는 두 탭. `lock`을 주면 함께 쓴다. */
const openTwoTabs = async (lock?: ReissueLock): Promise<[Tab, Tab]> => {
  const tabs: [Tab, Tab] = [await openSignedInTab(), await openTab()]
  if (lock) tabs.forEach((tab) => tab.setReissueLock(lock))
  return tabs
}

/** 끝까지 기다리되, 다시 보내는 횟수가 끝나지 않으면 테스트가 실패한다. */
const settle = async <T>(promise: Promise<T>): Promise<T> => {
  await vi.advanceTimersByTimeAsync(120_000)
  const PENDING = Symbol('pending')
  const result = await Promise.race([promise, Promise.resolve(PENDING)])
  if (result === PENDING) throw new Error('끝나지 않았습니다')
  return result as T
}

let consoleError: MockInstance<typeof console.error>

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('한 탭의 재발급', () => {
  it('성공하면 새 토큰으로 이어지고 로그인 구분 값은 그대로다', async () => {
    const tab = await openSignedInTab()
    const { loginId } = tab.store()
    answerWith(PATH, succeed())

    expect(await settle(tab.reissue())).toBe('continued')
    expect(tab.store()).toMatchObject({ user: BUYER, loginId, accessToken: 'reissued' })
  })

  it('로그인하지 않았으면 보내지 않고 ended다', async () => {
    const tab = await openTab()

    expect(await settle(tab.reissue())).toBe('ended')
    expect(sentRequests()).toHaveLength(0)
  })

  it('같은 회원의 정보가 저장된 것과 다르면 받은 것으로 바꾼다', async () => {
    const tab = await openSignedInTab()
    const renewed: Member = { ...BUYER, email: 'renewed@example.com', role: 'ROLE_ADMIN' }
    answerWith(PATH, succeed(renewed))

    expect(await settle(tab.reissue())).toBe('continued')
    expect(tab.store().user).toEqual(renewed)
    expect((await openTab()).store().user).toEqual(renewed)
  })

  it('다른 회원의 응답을 받으면 그 회원의 새 로그인으로 바꾸고 changed다', async () => {
    const tab = await openSignedInTab()
    const { loginId } = tab.store()
    answerWith(PATH, succeed(OTHER))

    expect(await settle(tab.reissue())).toBe('changed')
    expect(tab.store()).toMatchObject({ user: OTHER, accessToken: 'reissued' })
    expect(tab.store().loginId).not.toBe(loginId)
  })

  it('함께 부르면 하나만 보내고 같은 결과를 받으며, 끝난 뒤에 부르면 새로 보낸다', async () => {
    const tab = await openSignedInTab()
    answerWith(PATH, succeed())

    expect(await settle(Promise.all([tab.reissue(), tab.reissue(), tab.reissue()]))).toEqual(
      Array(3).fill('continued'),
    )
    expect(sentRequests()).toHaveLength(1)

    answerWith(PATH, succeed())
    await settle(tab.reissue())
    expect(sentRequests()).toHaveLength(2)
  })

  it('앞 로그인의 재발급이 도는 중이면 지금 로그인의 재발급을 새로 보낸다', async () => {
    const tab = await openSignedInTab()
    answerLate(succeed(OTHER))
    const former = tab.reissue()
    tab.store().startLogin(loginOf(OTHER, 'other-first'))
    const current = tab.reissue()

    expect(await settle(Promise.all([former, current]))).toEqual(['changed', 'continued'])
    expect(sentRequests()).toHaveLength(2)
  })
})

describe('거부', () => {
  it('첫 재발급이 거부되고 다시 보낸 것이 성공하면 이어진다', async () => {
    const tab = await openSignedInTab()
    answerWith(PATH, REJECTED, succeed())

    expect(await settle(tab.reissue())).toBe('continued')
    expect(tab.store()).toMatchObject({ user: BUYER, accessToken: 'reissued' })
  })

  it('1초 간격으로 두 번 더 보내고 모두 거부될 때만 로그인을 끝낸다', async () => {
    const tab = await openSignedInTab()
    answerWith(PATH, REJECTED, REJECTED, REJECTED)
    const result = tab.reissue()

    await vi.advanceTimersByTimeAsync(999)
    expect(sentRequests()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(sentRequests()).toHaveLength(2)
    expect(tab.store().user).toEqual(BUYER)

    expect(await settle(result)).toBe('ended')
    expect(sentRequests()).toHaveLength(3)
    expect(tab.store()).toMatchObject({ user: null, loginId: null, accessToken: null })
    expect((await openTab()).store().user).toBeNull()
  })

  it('응답을 받지 못한 뒤 다시 보낸 것이 모두 거부되면 로그인이 끝난다', async () => {
    const tab = await openSignedInTab()
    answerWith(PATH, NO_ANSWER, REJECTED, REJECTED, REJECTED)

    expect(await settle(tab.reissue())).toBe('ended')
    expect(tab.store().user).toBeNull()
  })

  it('거부와 결과를 모름의 횟수를 따로 센다', async () => {
    const tab = await openSignedInTab()
    answerWith(PATH, REJECTED, INTERNAL_ERROR, REJECTED, INTERNAL_ERROR, INTERNAL_ERROR, succeed())

    expect(await settle(tab.reissue())).toBe('continued')
  })
})

describe('결과를 모름', () => {
  it.each([
    ['서버 오류', INTERNAL_ERROR],
    ['로그인 일시 불가', UNAVAILABLE],
    ['거부가 아닌 4xx', fail(401, 'UNAUTHORIZED')],
    ['모르는 code', fail(418, 'SOMETHING_NEW')],
    ['모양이 어긋난 성공 응답', { status: 200, body: { code: 'SUCCESS', data: { accessToken: 'reissued' } } }],
  ])('%s면 3초 간격으로 3번 다시 보내고 로그인을 끝내지 않는다', async (_, answer) => {
    const tab = await openSignedInTab()
    const before = { ...tab.store() }
    answerWith(PATH, answer, answer, answer, answer)
    const result = tab.reissue()

    for (const count of [1, 2, 3]) {
      await vi.advanceTimersByTimeAsync(2_999)
      expect(sentRequests()).toHaveLength(count)
      await vi.advanceTimersByTimeAsync(1)
      expect(sentRequests()).toHaveLength(count + 1)
    }
    expect(await settle(result)).toBe('unavailable')
    expect(sentRequests()).toHaveLength(4)
    expect(tab.store()).toEqual(before)
  })

  it('응답이 계속 없어도 로그인이 남고, 다음 재발급이 성공하면 이어진다', async () => {
    const tab = await openSignedInTab()
    answerWith(PATH, NO_ANSWER, NO_ANSWER, NO_ANSWER, NO_ANSWER)

    expect(await settle(tab.reissue())).toBe('unavailable')
    expect(tab.store().user).toEqual(BUYER)

    answerWith(PATH, succeed())
    expect(await settle(tab.reissue())).toBe('continued')
    expect(tab.store()).toMatchObject({ user: BUYER, accessToken: 'reissued' })
  })
})

describe('재발급을 보낸 뒤 바뀐 로그인', () => {
  const CHANGES = [
    ['로그아웃', (tab: Tab) => void tab.store().endLogin(), 'ended'],
    ['다른 회원의 로그인', (tab: Tab) => tab.store().startLogin(loginOf(OTHER, 'new')), 'changed'],
    ['같은 회원의 새 로그인', (tab: Tab) => tab.store().startLogin(loginOf(BUYER, 'new')), 'changed'],
  ] as const

  describe.each(CHANGES)('%s', (_, change, expected) => {
    it.each([
      ['성공', [], succeed()],
      ['마지막 거부', [REJECTED, REJECTED], REJECTED],
    ])('늦게 온 %s이 지금 로그인을 바꾸지 않는다', async (_, before, last) => {
      const tab = await openSignedInTab()
      answerWith(PATH, ...before)
      answerLate(last)
      const result = tab.reissue()
      await vi.advanceTimersByTimeAsync(before.length * 1_000)
      expect(sentRequests()).toHaveLength(before.length + 1)
      change(tab)
      const after = { ...tab.store() }

      expect(await settle(result)).toBe(expected)
      expect(tab.store()).toEqual(after)
      expect(sentRequests()).toHaveLength(before.length + 1)
    })

    it('다른 탭에서 바뀌었어도 늦게 온 성공을 적용하지 않고 바뀐 로그인을 따른다', async () => {
      const [tab, otherTab] = await openTwoTabs()
      answerLate(succeed())
      const result = tab.reissue()
      await vi.advanceTimersByTimeAsync(0)
      change(otherTab)
      const { user, loginId } = otherTab.store()

      expect(await settle(result)).toBe(expected)
      expect(tab.store()).toMatchObject({ user, loginId, accessToken: null })
    })

    it('다시 보내기를 기다리는 동안 바뀌었으면 더 보내지 않는다', async () => {
      const tab = await openSignedInTab()
      answerWith(PATH, REJECTED)
      const result = tab.reissue()
      await vi.advanceTimersByTimeAsync(0)
      change(tab)

      expect(await settle(result)).toBe(expected)
      expect(sentRequests()).toHaveLength(1)
    })
  })
})

describe('두 탭의 재발급', () => {
  it('함께 재발급하면 하나씩 보내고 둘 다 이어진다', async () => {
    const server = startTokenServer()
    const [a, b] = await openTwoTabs(createLock())
    const results = Promise.all([a.reissue(), b.reissue()])

    await vi.advanceTimersByTimeAsync(RESPONSE_MS - 1)
    expect(sentRequests()).toHaveLength(1)

    expect(await settle(results)).toEqual(['continued', 'continued'])
    expect(sentRequests()).toHaveLength(2)
    expect(server.rejectedCount()).toBe(0)
    expect(a.store()).toMatchObject({ user: BUYER, accessToken: 'token-1' })
    expect(b.store()).toMatchObject({ user: BUYER, accessToken: 'token-2' })
  })

  it('잠금을 넣지 않으면 겹친 재발급이 거부된다', async () => {
    const server = startTokenServer()
    const [a, b] = await openTwoTabs()
    const results = Promise.all([a.reissue(), b.reissue()])

    await vi.advanceTimersByTimeAsync(RESPONSE_MS - 1)
    expect(sentRequests()).toHaveLength(2)
    expect(server.rejectedCount()).toBe(1)
    await settle(results)
  })

  it.each([
    ['결과를 몰라', INTERNAL_ERROR],
    ['거부돼', REJECTED],
  ])('한 탭이 %s 다시 보내기를 기다리는 동안 다른 탭의 재발급이 먼저 나간다', async (_, answer) => {
    startTokenServer()
    answerWith(PATH, answer)
    const [a, b] = await openTwoTabs(createLock())
    const waiting = a.reissue()
    await vi.advanceTimersByTimeAsync(0)
    const passed = b.reissue()

    await vi.advanceTimersByTimeAsync(RESPONSE_MS)
    expect(await passed).toBe('continued')
    expect(sentRequests()).toHaveLength(2)

    expect(await settle(waiting)).toBe('continued')
    expect(sentRequests()).toHaveLength(3)
  })

  it('둘 다 로그인 일시 불가를 받은 뒤 성공하면 둘 다 이어진다', async () => {
    startTokenServer()
    answerWith(PATH, UNAVAILABLE, UNAVAILABLE)
    const [a, b] = await openTwoTabs(createLock())

    expect(await settle(Promise.all([a.reissue(), b.reissue()]))).toEqual(['continued', 'continued'])
    expect(a.store()).toMatchObject({ user: BUYER, accessToken: 'token-1' })
    expect(b.store()).toMatchObject({ user: BUYER, accessToken: 'token-2' })
  })

  it('모두 거부되면 두 탭 모두 로그인이 끝난다', async () => {
    answerLate(REJECTED)
    const [a, b] = await openTwoTabs(createLock())

    expect(await settle(Promise.all([a.reissue(), b.reissue()]))).toEqual(['ended', 'ended'])
    expect(a.store().user).toBeNull()
    expect(b.store().user).toBeNull()
  })
})

describe('잠금을 기다리는 시간', () => {
  it('10초 안에 얻지 못하면 보내지 않고, 3번 더 기다려도 얻지 못하면 unavailable이다', async () => {
    const lock = createLock()
    void lock(new AbortController().signal, () => new Promise(() => {}))
    const tab = await openSignedInTab()
    tab.setReissueLock(lock)
    const settled = vi.fn()
    const result = tab.reissue()
    void result.then(settled)

    await vi.advanceTimersByTimeAsync(4 * 10_000 + 3 * 3_000 - 1)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await result).toBe('unavailable')
    expect(sentRequests()).toHaveLength(0)
    expect(tab.store().user).toEqual(BUYER)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('10초가 되기 전에 얻으면 보내고, 응답을 기다리는 시간은 여기에 세지 않는다', async () => {
    const lock = createLock()
    void lock(new AbortController().signal, () => wait(9_999))
    const tab = await openSignedInTab()
    tab.setReissueLock(lock)
    handleWith(PATH, async () => {
      await wait(5_000)
      return succeed()
    })
    const result = tab.reissue()

    await vi.advanceTimersByTimeAsync(9_999)
    expect(sentRequests()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await result).toBe('continued')
    expect(sentRequests()).toHaveLength(1)
  })

  it('잠금 요청이 오류로 끝나도 보내지 않고 unavailable이며 로그인은 남는다', async () => {
    const tab = await openSignedInTab()
    tab.setReissueLock(() => Promise.reject(new Error('denied')))

    expect(await settle(tab.reissue())).toBe('unavailable')
    expect(sentRequests()).toHaveLength(0)
    expect(tab.store().user).toEqual(BUYER)
    expect(consoleError).toHaveBeenCalledTimes(4)
  })

  it('그만 기다린 뒤에 잠금을 얻어도 보내지 않는다', async () => {
    const lateGrants: (() => Promise<unknown>)[] = []
    const tab = await openSignedInTab()
    tab.setReissueLock((signal, task) => {
      lateGrants.push(task)
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    })
    const result = tab.reissue()
    await vi.advanceTimersByTimeAsync(10_000)
    await lateGrants[0]()

    expect(sentRequests()).toHaveLength(0)
    expect(await settle(result)).toBe('unavailable')
  })
})
