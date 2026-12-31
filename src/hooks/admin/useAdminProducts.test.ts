import { act } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager, type QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminProductInput } from '../../api/admin/products'
import { useAuthStore } from '../../store/authStore'
import {
  CREATE_ADMIN_PRODUCT,
  DELETE_ADMIN_PRODUCT,
  GET_ADMIN_PRODUCT,
  GET_ADMIN_PRODUCTS,
  UPDATE_ADMIN_PRODUCT,
  adminProductAnswer,
  adminProductErrorAnswer,
  adminProductOf,
  adminProductPageAnswer,
  adminProductRequests,
  createdAdminProductAnswer,
  deleteInServer,
  runAdminProductServer,
} from '../../test/adminProducts'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { loginAnswer, signIn, signOut } from '../../test/member'
import { renderHookWithProviders } from '../../test/render'
import {
  useAdminProduct,
  useAdminProducts,
  useCreateAdminProduct,
  useDeleteAdminProduct,
  useRefreshAdminProducts,
  useUpdateAdminProduct,
  type AdminProductDeleteOutcome,
  type AdminProductSaveOutcome,
} from './useAdminProducts'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN = 'admin@example.com'
const OTHER_ADMIN = 'other@example.com'
const REISSUE = '/auth/reissue'
const PRODUCT = adminProductOf(3)
const INPUT: AdminProductInput = {
  name: '새 이름',
  price: 5_000,
  status: 'STOPPED',
  description: '새 설명',
  imageUrl: 'https://example.com/new.jpg',
}
const SERVER_ERROR = adminProductErrorAnswer('INTERNAL_ERROR')
const UNAUTHORIZED = adminProductErrorAnswer('UNAUTHORIZED')
const NEW_CODE = adminProductErrorAnswer('SOMETHING_NEW', { name: '받은 값' })

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => (resolve = settle))
  return { promise, resolve }
}

const expireToken = () => act(() => useAuthStore.setState({ accessTokenExpiresAt: Date.now() }))

/** 재발급의 답을 돌려준 함수를 부를 때까지 붙잡는다. */
const holdReissue = () => {
  const answer = deferred<Answer>()
  handleWith(REISSUE, () => answer.promise)
  return async () => {
    answer.resolve(loginAnswer(ADMIN, 'ROLE_ADMIN'))
    await advance(0)
  }
}

const listRequests = () => adminProductRequests(GET_ADMIN_PRODUCTS)
const detailRequests = () => adminProductRequests(GET_ADMIN_PRODUCT)

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  signIn(ADMIN, 'ROLE_ADMIN')
  runAdminProductServer(adminProductOf(1), PRODUCT)
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const muteConsole = () => vi.spyOn(console, 'error').mockImplementation(() => {})

const QUERIES = {
  목록: {
    target: GET_ADMIN_PRODUCTS,
    data: { totalCount: 2, totalPages: 1, products: [PRODUCT, adminProductOf(1)] },
    malformed: adminProductPageAnswer([{ ...PRODUCT, status: 'HIDDEN' }]),
    useQueryHook: () => useAdminProducts({}),
  },
  상세: {
    target: GET_ADMIN_PRODUCT,
    data: PRODUCT,
    malformed: adminProductAnswer({ ...PRODUCT, status: 'HIDDEN' }),
    useQueryHook: () => useAdminProduct(PRODUCT.productId),
  },
} as const
const QUERY_NAMES = Object.keys(QUERIES) as (keyof typeof QUERIES)[]

describe.each(QUERY_NAMES)('%s 조회', (name) => {
  const { target, data, malformed, useQueryHook } = QUERIES[name]
  const render = () =>
    renderHookWithProviders((): ReturnType<typeof useAdminProducts> | ReturnType<typeof useAdminProduct> => useQueryHook())
  const requests = () => adminProductRequests(target)

  it('받은 값을 건넨다', async () => {
    const { result } = render()
    await advance(0)

    expect(result.current.data).toEqual(data)
    expect(result.current.failure).toBeNull()
    expect(requests()).toHaveLength(1)
  })

  it.each([true, false])('실패하면 3초 간격으로 3번 다시 부른 뒤 실패를 건넨다 (온라인: %s)', async (isOnline) => {
    onlineManager.setOnline(isOnline)
    handleWith(target, async () => SERVER_ERROR)
    const { result } = render()
    await advance(2_999)
    expect(requests()).toHaveLength(1)
    await advance(1)
    expect(requests()).toHaveLength(2)
    await advance(5_999)
    expect(requests()).toHaveLength(3)
    expect(result.current.failure).toBeNull()

    await advance(1)
    expect(requests()).toHaveLength(4)
    expect(result.current.failure).toEqual({ kind: 'failed' })
    await advance(60_000)
    expect(requests()).toHaveLength(4)
  })

  it('10초 동안 답이 없어도 3초 뒤 다시 부른다', async () => {
    answerWith(target, NO_ANSWER)
    const { result } = render()
    await advance(12_999)
    expect(requests()).toHaveLength(1)

    await advance(1)
    expect(result.current.data).toEqual(data)
  })

  it('로그인을 이어 가지 못하면 다시 부르지 않고 실패를 건넨다', async () => {
    handleWith(REISSUE, disconnect)
    expireToken()
    const { result } = render()
    await advance(60_000)

    const sent = sentRequests().length
    expect(requests()).toHaveLength(0)
    expect(result.current.failure).toEqual({ kind: 'failed' })
    await advance(60_000)
    expect(sentRequests()).toHaveLength(sent)
  })

  it('권한이 없으면 다시 부르지 않는다', async () => {
    handleWith(target, async () => adminProductErrorAnswer('FORBIDDEN'))
    const { result } = render()
    await advance(60_000)

    expect(requests()).toHaveLength(1)
    expect(result.current.failure).toEqual({ kind: 'forbidden' })
  })

  it.each([
    ['모양이 어긋난 응답', malformed],
    ['계약에 없는 code', NEW_CODE],
  ])('%s는 다시 부르지 않고, 토큰과 받은 값 없이 console에 남긴다', async (_, answer) => {
    const logged = muteConsole()
    handleWith(target, async () => answer)
    const { result } = render()
    await advance(60_000)

    expect(requests()).toHaveLength(1)
    expect(result.current.failure).toEqual({ kind: 'other' })
    expect(result.current.data).toBeUndefined()
    expect(logged).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/test-access-token|HIDDEN|받은 값|SOMETHING_NEW/)
  })

  it('reload는 받은 값을 비우고 불러오는 중부터 다시 조회한다', async () => {
    const { result } = render()
    await advance(0)
    const late = deferred<Answer>()
    answerWith(target, () => late.promise)

    act(() => result.current.reload())
    await advance(0)

    expect(requests()).toHaveLength(2)
    expect(result.current.data).toBeUndefined()
    expect(result.current.isPending).toBe(true)
  })

  it('다른 회원으로 바뀌면 앞 회원이 받은 값을 보이지 않고 새로 조회한다', async () => {
    const { result } = render()
    await advance(0)
    const late = deferred<Answer>()
    answerWith(target, () => late.promise)

    act(() => signIn(OTHER_ADMIN, 'ROLE_ADMIN'))
    await advance(0)

    expect(requests()).toHaveLength(2)
    expect(result.current.data).toBeUndefined()
  })

  it('로그인하지 않았으면 조회하지 않는다', async () => {
    signOut()
    const { result } = render()
    await advance(0)
    act(() => result.current.reload())
    await advance(0)

    expect(sentRequests()).toHaveLength(0)
  })
})

describe('목록 조회의 조건', () => {
  it('조건을 그대로 싣고, 거부된 검색어의 이유를 건넨다', async () => {
    answerWith(GET_ADMIN_PRODUCTS, adminProductErrorAnswer('INVALID_REQUEST', { keyword: '너무 김' }))
    const { result } = renderHookWithProviders(() => useAdminProducts({ keyword: '셔츠', sort: 'PRICE_ASC', page: '2' }))
    await advance(60_000)

    expect(listRequests()).toHaveLength(1)
    const { searchParams } = new URL(listRequests()[0].url, 'http://localhost')
    expect(Object.fromEntries(searchParams)).toEqual({ keyword: '셔츠', sort: 'PRICE_ASC', page: '2' })
    expect(result.current.failure).toEqual({ kind: 'invalid', keywordReason: '너무 김' })
  })
})

describe('상세 조회를 하지 않는 때', () => {
  it('상품 번호가 NaN이면 보내지 않고 없는 상품으로 건넨다', async () => {
    const { result } = renderHookWithProviders(() => useAdminProduct(NaN))
    await advance(60_000)

    expect(sentRequests()).toHaveLength(0)
    expect(result.current.failure).toEqual({ kind: 'notFound' })
  })

  it('탭으로 돌아오거나 인터넷이 이어져도 상세는 다시 조회하지 않는다', async () => {
    renderHookWithProviders(() => [useAdminProducts({}), useAdminProduct(PRODUCT.productId)])
    await advance(0)

    act(() => focusManager.setFocused(false))
    act(() => focusManager.setFocused(true))
    await advance(0)
    expect(listRequests()).toHaveLength(2)

    act(() => onlineManager.setOnline(false))
    act(() => onlineManager.setOnline(true))
    await advance(60_000)
    expect(detailRequests()).toHaveLength(1)
  })
})

type Outcome = AdminProductSaveOutcome | AdminProductDeleteOutcome

interface ChangeHook {
  send: () => Promise<Outcome>
  isSending: boolean
}

const CREATED = { productId: 4, soldOut: true, ...INPUT }
const UPDATED = { ...PRODUCT, ...INPUT }

const CHANGES = {
  등록: {
    target: CREATE_ADMIN_PRODUCT,
    body: INPUT,
    result: { kind: 'succeeded', product: CREATED },
    changed: { totalCount: 3, totalPages: 1, products: [CREATED, PRODUCT, adminProductOf(1)] },
    malformed: createdAdminProductAnswer({ ...PRODUCT, status: 'HIDDEN' }),
    useChange: (): ChangeHook => {
      const { create, isSending } = useCreateAdminProduct()
      return { send: () => create(INPUT), isSending }
    },
  },
  수정: {
    target: UPDATE_ADMIN_PRODUCT,
    body: INPUT,
    result: { kind: 'succeeded', product: UPDATED },
    changed: { totalCount: 2, totalPages: 1, products: [UPDATED, adminProductOf(1)] },
    malformed: adminProductAnswer({ ...PRODUCT, status: 'HIDDEN' }),
    useChange: (productId: number = PRODUCT.productId): ChangeHook => {
      const { update, isSending } = useUpdateAdminProduct(productId)
      return { send: () => update(INPUT), isSending }
    },
  },
  삭제: {
    target: DELETE_ADMIN_PRODUCT,
    body: undefined,
    result: { kind: 'succeeded' },
    changed: { totalCount: 1, totalPages: 1, products: [adminProductOf(1)] },
    // 삭제는 data를 보지 않으므로 상태만 어긋난다.
    malformed: { status: 201, body: { code: 'SUCCESS', message: '성공', data: null } } as Answer,
    useChange: (productId: number = PRODUCT.productId): ChangeHook => {
      const { remove, isSending } = useDeleteAdminProduct(productId)
      return { send: remove, isSending }
    },
  },
}
type ChangeName = keyof typeof CHANGES
const CHANGE_NAMES = Object.keys(CHANGES) as ChangeName[]
const RESENDABLE = ['수정', '삭제'] as const

const UNKNOWN = { kind: 'unknown', outsideContract: false, bySignedInMember: true, isOnScreen: true }

const renderChange = (name: ChangeName, queryClient?: QueryClient) => {
  const { useChange } = CHANGES[name]
  return renderHookWithProviders(() => useChange(), { queryClient })
}

/** 버튼을 누르고 결과를 돌려준다. */
const press = ({ current }: { current: ChangeHook }) => {
  let outcome!: Promise<Outcome>
  act(() => {
    outcome = current.send()
  })
  return outcome
}

const requestsOf = (name: ChangeName) => adminProductRequests(CHANGES[name].target)
const alwaysAnswer = (name: ChangeName, answer: Answer | Handler) =>
  handleWith(CHANGES[name].target, typeof answer === 'function' ? answer : async () => answer)

describe.each(CHANGE_NAMES)('%s', (name) => {
  const { target, body, result: succeeded, malformed } = CHANGES[name]

  it('누른 내용을 한 번 보내고 결과를 건넨다', async () => {
    const { result } = renderChange(name)
    expect(result.current.isSending).toBe(false)
    const outcome = press(result)
    await advance(0)

    await expect(outcome).resolves.toEqual({ ...succeeded, bySignedInMember: true, isOnScreen: true })
    expect(requestsOf(name).map((request) => request.body)).toEqual([body])
    expect(result.current.isSending).toBe(false)
  })

  it('답이 오기 전에 연달아 불러도 하나만 보내고, 끝나면 다시 보낼 수 있다', async () => {
    const answer = deferred<Answer>()
    answerWith(target, () => answer.promise)
    const { result } = renderChange(name)
    const first = press(result)
    await expect(press(result)).resolves.toEqual({ kind: 'notSent' })
    await advance(0)
    expect(result.current.isSending).toBe(true)
    await expect(press(result)).resolves.toEqual({ kind: 'notSent' })
    expect(requestsOf(name)).toHaveLength(1)

    answer.resolve(adminProductErrorAnswer('FORBIDDEN'))
    await advance(0)
    await expect(first).resolves.toEqual({ kind: 'forbidden', bySignedInMember: true, isOnScreen: true })

    press(result)
    await advance(0)
    expect(requestsOf(name)).toHaveLength(2)
  })

  it('오프라인이어도 미루지 않고 바로 보낸다', async () => {
    onlineManager.setOnline(false)
    const { result } = renderChange(name)
    press(result)
    await advance(0)

    expect(requestsOf(name)).toHaveLength(1)
  })

  it('로그인을 이어 간 뒤에도 로그인 필요 응답이면 더 보내지 않고 결과를 모른다고 건넨다', async () => {
    handleWith(REISSUE, async () => loginAnswer(ADMIN, 'ROLE_ADMIN'))
    alwaysAnswer(name, UNAUTHORIZED)
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(60_000)

    expect(requestsOf(name)).toHaveLength(2)
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it('로그인을 이어 가지 못했지만 끝나지도 않았으면 보내지 않고 결과를 모른다고 건넨다', async () => {
    handleWith(REISSUE, disconnect)
    expireToken()
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(60_000)

    expect(requestsOf(name)).toHaveLength(0)
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it('로그인이 끝났으면 다시 보내지 않고 로그인이 끝났다고 건넨다', async () => {
    const answer = deferred<Answer>()
    answerWith(target, () => answer.promise)
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(0)

    act(() => signOut())
    answer.resolve(UNAUTHORIZED)
    await advance(60_000)

    expect(requestsOf(name)).toHaveLength(1)
    await expect(outcome).resolves.toEqual({ kind: 'loginEnded', bySignedInMember: false, isOnScreen: true })
  })

  it.each([
    ['로그아웃하면', () => signOut()],
    ['다른 회원으로 바뀌면', () => signIn(OTHER_ADMIN, 'ROLE_ADMIN')],
  ])('답을 기다리는 동안 %s 보낸 회원이 로그인해 있지 않다고 건넨다', async (_, change) => {
    const answer = deferred<Answer>()
    answerWith(target, () => answer.promise)
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(0)

    act(change)
    answer.resolve(adminProductErrorAnswer('FORBIDDEN'))
    await advance(0)

    await expect(outcome).resolves.toEqual({ kind: 'forbidden', bySignedInMember: false, isOnScreen: true })
  })

  it.each([
    ['모양이 어긋난 응답', malformed],
    ['계약에 없는 code', NEW_CODE],
  ])('%s를 받으면 토큰과 받은 값 없이 console에 남기고 결과를 모른다고 건넨다', async (_, answer) => {
    const logged = muteConsole()
    alwaysAnswer(name, answer)
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(60_000)

    const sentCount = name === '등록' ? 1 : 4
    expect(requestsOf(name)).toHaveLength(sentCount)
    expect(logged).toHaveBeenCalledTimes(sentCount)
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/test-access-token|HIDDEN|받은 값|SOMETHING_NEW/)
    await expect(outcome).resolves.toEqual({ ...UNKNOWN, outsideContract: true })
  })

  describe('누른 지 1분', () => {
    it.each([
      ['처음 보내는 것', () => expireToken(), 0],
      ['로그인 필요 응답 뒤의 한 번', () => answerWith(target, UNAUTHORIZED), 1],
    ])('로그인을 이어 가는 동안 1분이 지나면 %s도 보내지 않고 결과를 모른다고 건넨다', async (_, arrange, sentCount) => {
      const release = holdReissue()
      arrange()
      const { result } = renderChange(name)
      const outcome = press(result)
      await advance(60_000)

      await release()
      await advance(60_000)

      expect(requestsOf(name)).toHaveLength(sentCount)
      await expect(outcome).resolves.toEqual(UNKNOWN)
    })

    it('로그인을 1분 안에 이어 가면 보낸다', async () => {
      const release = holdReissue()
      expireToken()
      const { result } = renderChange(name)
      const outcome = press(result)
      await advance(59_999)

      await release()

      expect(requestsOf(name)).toHaveLength(1)
      await expect(outcome).resolves.toMatchObject({ kind: 'succeeded' })
    })
  })

  describe('화면을 떠난 뒤', () => {
    it.each([
      ['재발급을 기다리던 첫 요청', () => expireToken(), 1],
      ['로그인 필요 응답 뒤의 한 번', () => answerWith(target, UNAUTHORIZED), 2],
    ])('%s은 보내고 결과를 건넨다', async (_, arrange, sentCount) => {
      const release = holdReissue()
      arrange()
      const { result, unmount } = renderChange(name)
      const outcome = press(result)
      await advance(0)

      unmount()
      await release()

      expect(requestsOf(name)).toHaveLength(sentCount)
      await expect(outcome).resolves.toEqual({ ...succeeded, bySignedInMember: true, isOnScreen: false })
    })

    it('이미 보낸 요청이 실패하면 다시 보내지 않고 결과를 모른다고 건넨다', async () => {
      const answer = deferred<Answer>()
      answerWith(target, () => answer.promise)
      const { result, unmount } = renderChange(name)
      const outcome = press(result)
      await advance(0)

      unmount()
      answer.resolve(SERVER_ERROR)
      await advance(0)

      await expect(outcome).resolves.toEqual({ ...UNKNOWN, isOnScreen: false })
      await advance(60_000)
      expect(requestsOf(name)).toHaveLength(1)
    })
  })

  describe('끝난 뒤의 조회', () => {
    const renderQueries = () =>
      renderHookWithProviders(() => ({ list: useAdminProducts({}), detail: useAdminProduct(PRODUCT.productId) }))

    it.each([
      ['성공하면', null],
      ['거절되면', adminProductErrorAnswer('FORBIDDEN')],
      ['결과를 모르면', SERVER_ERROR],
    ])('%s 보고 있는 목록만 새로 조회하고 상세는 다시 조회하지 않는다', async (_, answer) => {
      if (answer) alwaysAnswer(name, answer)
      const { queryClient } = renderQueries()
      const { result } = renderChange(name, queryClient)
      await advance(0)

      press(result)
      await advance(9_000)

      expect(listRequests()).toHaveLength(2)
      expect(detailRequests()).toHaveLength(1)
    })

    it('화면을 떠난 뒤 끝나도 목록만 새로 조회한다', async () => {
      const release = holdReissue()
      const { result: queries, queryClient } = renderQueries()
      const { result, unmount } = renderChange(name, queryClient)
      await advance(0)
      answerWith(target, UNAUTHORIZED)
      press(result)
      await advance(0)

      unmount()
      await release()

      expect(queries.current.list.data).toEqual(CHANGES[name].changed)
      expect(listRequests()).toHaveLength(2)
      expect(detailRequests()).toHaveLength(1)
      expect(queries.current.detail.data).toEqual(PRODUCT)
    })

    it('먼저 나간 목록의 첫 조회가 나중에 옛 값으로 답해도 새로 조회한 값을 보인다', async () => {
      const oldList = deferred<Answer>()
      answerWith(GET_ADMIN_PRODUCTS, () => oldList.promise)
      const { result: queries, queryClient } = renderQueries()
      const { result, unmount } = renderChange(name, queryClient)
      await advance(0)
      press(result)
      unmount()
      await advance(0)
      expect(listRequests()).toHaveLength(2)
      expect(queries.current.list.data).toEqual(CHANGES[name].changed)

      oldList.resolve(adminProductPageAnswer([PRODUCT, adminProductOf(1)]))
      await advance(0)

      expect(listRequests()).toHaveLength(2)
      expect(queries.current.list.data).toEqual(CHANGES[name].changed)
    })
  })
})

describe('등록', () => {
  it.each<[string, Answer | Handler]>([
    ['서버 오류를 받으면', SERVER_ERROR],
    ['연결이 끊기면', disconnect],
    ['10초 동안 답이 없으면', NO_ANSWER],
  ])('%s 저절로 다시 보내지 않고 결과를 모른다고 건넨다', async (_, answer) => {
    answerWith(CREATE_ADMIN_PRODUCT, answer)
    const { result } = renderChange('등록')
    const outcome = press(result)
    await advance(60_000)

    expect(requestsOf('등록')).toHaveLength(1)
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it('거부되면 칸마다의 이유를 건넨다', async () => {
    answerWith(CREATE_ADMIN_PRODUCT, adminProductErrorAnswer('INVALID_REQUEST', { name: '너무 김' }))
    const { result } = renderChange('등록')
    const outcome = press(result)
    await advance(0)

    await expect(outcome).resolves.toMatchObject({ kind: 'rejected', reasons: { name: '너무 김' } })
  })
})

describe.each(RESENDABLE)('결과를 모르는 %s', (name) => {
  const { target, body, result: succeeded } = CHANGES[name]

  it.each<[string, Answer | Handler]>([
    ['서버 오류를 받으면', SERVER_ERROR],
    ['연결이 끊기면', disconnect],
  ])('%s 같은 내용으로 3초 간격으로 3번 다시 보낸 뒤 결과를 모른다고 건넨다', async (_, answer) => {
    alwaysAnswer(name, answer)
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(2_999)
    expect(requestsOf(name)).toHaveLength(1)
    await advance(1)
    expect(requestsOf(name)).toHaveLength(2)
    await advance(5_999)
    expect(requestsOf(name)).toHaveLength(3)
    expect(result.current.isSending).toBe(true)
    await advance(1)

    await expect(outcome).resolves.toEqual(UNKNOWN)
    expect(result.current.isSending).toBe(false)
    await advance(60_000)
    const sent = requestsOf(name)
    expect(sent).toHaveLength(4)
    expect(sent.map((request) => request.body)).toEqual([body, body, body, body])
    expect(new Set(sent.map(({ url }) => url)).size).toBe(1)
  })

  it('네 번 모두 10초 동안 답이 없어도 1분 안에 다 보낸다', async () => {
    alwaysAnswer(name, NO_ANSWER)
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(49_000)

    expect(requestsOf(name)).toHaveLength(4)
    await expect(outcome).resolves.toEqual(UNKNOWN)
  })

  it('다시 보낸 것이 성공하면 성공을 건넨다', async () => {
    answerWith(target, SERVER_ERROR)
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(3_000)

    await expect(outcome).resolves.toEqual({ ...succeeded, bySignedInMember: true, isOnScreen: true })
  })

  /** 답을 잃은 뒤 탭이 가려져 access token이 만료되고, 누른 지 `ms`가 지나 돌아온다. */
  const returnAfter = async (ms: number) => {
    answerWith(target, disconnect)
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(0)
    act(() => focusManager.setFocused(false))
    await advance(ms)
    expect(requestsOf(name)).toHaveLength(1)
    expireToken()
    act(() => focusManager.setFocused(true))
    await advance(0)
    return outcome
  }

  it('탭이 가려졌다가 누른 지 1분이 지나 돌아오면 재발급도 하지 않고 결과를 모른다고 건넨다', async () => {
    const outcome = returnAfter(60_000)

    await expect(outcome).resolves.toEqual(UNKNOWN)
    await advance(60_000)
    expect(sentRequests()).toHaveLength(1)
  })

  it('탭이 가려졌다가 1분 안에 돌아오면 이어서 보낸다', async () => {
    handleWith(REISSUE, async () => loginAnswer(ADMIN, 'ROLE_ADMIN'))
    await expect(returnAfter(59_999)).resolves.toMatchObject({ kind: 'succeeded' })
    expect(requestsOf(name)).toHaveLength(2)
  })

  it('다시 보내기를 기다리는 동안 화면이 사라지면 더 보내지 않고 결과를 모른다고 건넨다', async () => {
    alwaysAnswer(name, SERVER_ERROR)
    const { result, unmount } = renderChange(name)
    const outcome = press(result)
    await advance(0)

    unmount()
    await advance(3_000)

    await expect(outcome).resolves.toEqual({ ...UNKNOWN, isOnScreen: false })
    await advance(60_000)
    expect(requestsOf(name)).toHaveLength(1)
  })

  it('다시 보내기를 기다리는 동안 다른 회원으로 바뀌면 그 회원의 요청으로 보내지 않는다', async () => {
    alwaysAnswer(name, SERVER_ERROR)
    const { result } = renderChange(name)
    const outcome = press(result)
    await advance(0)

    act(() => signIn(OTHER_ADMIN, 'ROLE_ADMIN'))
    await advance(60_000)

    expect(requestsOf(name)).toHaveLength(1)
    await expect(outcome).resolves.toEqual({ ...UNKNOWN, bySignedInMember: false })
  })

  it('다시 보내기를 기다리는 동안 hook이 다른 상품 번호를 받아도 누른 때의 상품으로 보낸다', async () => {
    answerWith(target, SERVER_ERROR)
    const { useChange } = CHANGES[name]
    let productId = PRODUCT.productId
    const { result, rerender } = renderHookWithProviders(() => useChange(productId))
    press(result)
    await advance(0)

    productId = 1
    rerender(undefined)
    await advance(3_000)

    expect(requestsOf(name)).toHaveLength(2)
    for (const { url } of requestsOf(name)) expect(url).toMatch(/\/admin\/products\/3$/)
  })
})

describe('삭제된 상품', () => {
  it('처리하고 답만 잃은 삭제를 다시 보내 PRODUCT_NOT_FOUND를 받으면 없는 상품이라고 건넨다', async () => {
    answerWith(DELETE_ADMIN_PRODUCT, async (request) => {
      await deleteInServer(request)
      return disconnect(request)
    })
    const { result } = renderChange('삭제')
    const outcome = press(result)
    await advance(60_000)

    expect(requestsOf('삭제')).toHaveLength(2)
    await expect(outcome).resolves.toEqual({ kind: 'notFound', bySignedInMember: true, isOnScreen: true })
  })
})

describe('저장한 상세', () => {
  it('화면이 떠 있으면 다시 조회하지 않고 응답의 상품을 보인다', async () => {
    const { result } = renderHookWithProviders(() => ({
      detail: useAdminProduct(PRODUCT.productId),
      update: useUpdateAdminProduct(PRODUCT.productId),
    }))
    await advance(0)
    act(() => void result.current.update.update({ ...INPUT, name: ' 새 이름 ' }))
    await advance(0)

    expect(result.current.detail.data).toEqual(UPDATED)
    expect(detailRequests()).toHaveLength(1)
  })
})

describe('useRefreshAdminProducts', () => {
  it('목록의 받은 값을 비우고 새로 조회하며, 상세는 그대로 둔다', async () => {
    const { result } = renderHookWithProviders(() => ({
      list: useAdminProducts({}),
      detail: useAdminProduct(PRODUCT.productId),
      refresh: useRefreshAdminProducts(),
    }))
    await advance(0)
    const late = deferred<Answer>()
    answerWith(GET_ADMIN_PRODUCTS, () => late.promise)

    act(() => result.current.refresh())
    await advance(0)
    expect(result.current.list.isPending).toBe(true)
    expect(result.current.list.data).toBeUndefined()

    late.resolve(adminProductPageAnswer([PRODUCT]))
    await advance(0)
    expect(result.current.list.data?.products).toEqual([PRODUCT])
    expect(listRequests()).toHaveLength(2)
    expect(detailRequests()).toHaveLength(1)
    expect(result.current.detail.data).toEqual(PRODUCT)
  })

  it('앞서 나간 목록 조회가 나중에 옛 값으로 답해도 새로 조회한 값을 보인다', async () => {
    const oldList = deferred<Answer>()
    answerWith(GET_ADMIN_PRODUCTS, () => oldList.promise, adminProductPageAnswer([PRODUCT]))
    const { result } = renderHookWithProviders(() => ({ list: useAdminProducts({}), refresh: useRefreshAdminProducts() }))
    await advance(0)

    act(() => result.current.refresh())
    await advance(0)
    oldList.resolve(adminProductPageAnswer([]))
    await advance(0)

    expect(listRequests()).toHaveLength(2)
    expect(result.current.list.data?.products).toEqual([PRODUCT])
  })
})
