import { act, fireEvent, screen } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CREATE_ADMIN_PRODUCT,
  GET_ADMIN_PRODUCT,
  GET_ADMIN_PRODUCTS,
  adminProductErrorAnswer,
  adminProductOf,
  adminProductRequests,
  createInServer,
  createdAdminProductAnswer,
  runAdminProductServer,
} from '../../test/adminProducts'
import { runAdminStockServer } from '../../test/adminStocks'
import {
  advance,
  alertText,
  button,
  fill,
  goBack,
  loggedText,
  openApp,
  press,
  reasonOf,
  screenOf,
  valueOf,
  type App,
} from '../../test/app'
import { NO_ANSWER, answerWith, disconnect, handleWith, type Answer, type Handler } from '../../test/authServer'
import { runCartServer } from '../../test/cart'
import { answerAsMember, loginAnswer, signIn, signOut } from '../../test/member'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN = 'admin@example.com'
const LIST = '/admin/products'
const NEW = `${LIST}/new`
const CONDITIONS = '?keyword=상품&sort=PRICE_ASC&page=1'
const REISSUE = '/auth/reissue'
const FIELDS = ['상품 이름', '가격(원)', '판매 상태', '설명', '대표 사진 주소']
const CREATED = '상품을 등록했습니다.'
const NOT_CREATED = '상품을 등록하지 못했습니다.'
const UNKNOWN = '상품이 등록됐는지 확인하지 못했습니다.'
const UNKNOWN_NOTICE = `${UNKNOWN} 다시 누르기 전에 상품 목록에서 확인해 주세요.상품 목록 열기`
const CHECK_INPUT = '입력한 값을 확인해 주세요.'
const SERVER_ERROR = adminProductErrorAnswer('INTERNAL_ERROR')
const UNAUTHORIZED = adminProductErrorAnswer('UNAUTHORIZED')
const FORBIDDEN = adminProductErrorAnswer('FORBIDDEN')
const LOGIN_REFUSED: Answer = { status: 401, body: { code: 'REFRESH_TOKEN_REJECTED', message: '실패', data: null } }

const PRODUCT = adminProductOf(3)
/** 꼭 적어야 하는 칸만 적은 것 */
const REQUIRED = { '상품 이름': '새 상품', '가격(원)': '5000', '판매 상태': 'STOPPED' }
const REQUIRED_BODY = { name: '새 상품', price: 5_000, status: 'STOPPED' }

const creations = () => adminProductRequests(CREATE_ADMIN_PRODUCT)
const createdBodies = () => creations().map(({ body }) => body)
const listRequests = () => adminProductRequests(GET_ADMIN_PRODUCTS)
const detailRequests = () => adminProductRequests(GET_ADMIN_PRODUCT)

const link = (name: string) => screen.getByRole<HTMLAnchorElement>('link', { name })
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const values = () => FIELDS.map(valueOf)
const reasons = () => FIELDS.map(reasonOf)
const hasText = (text: string) => screen.queryByText(text) !== null
const createButton = () => screen.queryByRole<HTMLButtonElement>('button', { name: '등록' })
const create = () => press(button('등록'))
const addressOf = (app: App) => {
  const { pathname, search } = screenOf(app)
  return pathname + decodeURIComponent(search)
}
const blocked = () => [...FIELDS.map(field), button('등록')].map(({ disabled }) => disabled)
const expectOpen = () => expect(blocked()).not.toContain(true)
const expectBlocked = () => expect(blocked()).not.toContain(false)

const go = async ({ router }: App, to: string) => {
  await act(async () => {
    await router.navigate(to)
  })
  await advance(0)
}

/** 다음에 보내는 등록의 답을 `release`를 부를 때까지 붙잡는다. */
const holdCreation = (handler: Handler) => {
  let answer!: () => void
  const released = new Promise<void>((resolve) => (answer = resolve))
  answerWith(CREATE_ADMIN_PRODUCT, async (request) => {
    await released
    return handler(request)
  })
  return async () => {
    answer()
    await advance(0)
  }
}

const toasts = () => ({
  success: vi.mocked(toast.success).mock.calls.map(([message]) => message),
  warning: vi.mocked(toast.warning).mock.calls.map(([message]) => message),
  error: vi.mocked(toast.error).mock.calls.map(([message]) => message),
})
const NO_TOAST = { success: [], warning: [], error: [] }

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  for (const show of [toast.success, toast.warning, toast.error]) vi.mocked(show).mockReset()
  localStorage.clear()
  runCartServer()
  runAdminProductServer(PRODUCT)
  runAdminStockServer()
  signIn(ADMIN, 'ROLE_ADMIN')
  answerAsMember()
})

afterEach(() => {
  notifyManager.setScheduler(queueMicrotask)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('등록', () => {
  it('판매 상태를 고르지 않은 빈 폼으로 열린다', async () => {
    await openApp(NEW)

    expect(title()).toBe('상품 등록')
    expect(values()).toEqual(['', '', '', '', ''])
    expect(field('판매 상태')).toHaveProperty('selectedOptions.0.text', '선택해 주세요')
    expect(detailRequests()).toHaveLength(0)
    expectOpen()
  })

  it.each(['', '   '])(
    '설명과 사진 주소가 %j면 나머지 값만 보내고, 새로 조회한 그 상품의 상세로 가서 알린다',
    async (blank) => {
      const app = await openApp(NEW)
      fill({ ...REQUIRED, 설명: blank, '대표 사진 주소': blank })
      await create()

      expect(createdBodies()).toEqual([REQUIRED_BODY])
      expect(addressOf(app)).toBe(`${LIST}/4`)
      expect(detailRequests().map(({ url }) => url)).toEqual([expect.stringMatching(/\/admin\/products\/4$/)])
      expect(title()).toBe('새 상품')
      expect(values()).toEqual(['새 상품', '5000', 'STOPPED', '', ''])
      expect(toasts()).toEqual({ ...NO_TOAST, success: [CREATED] })
    },
  )

  it('설명과 사진 주소를 적으면 적은 그대로 함께 보낸다', async () => {
    await openApp(NEW)
    fill({
      '상품 이름': ' 새 상품 ',
      '가격(원)': ' 5000 ',
      '판매 상태': 'ON_SALE',
      설명: ' 첫 줄\n둘째 줄 ',
      '대표 사진 주소': 'https://example.com/new.jpg',
    })
    await create()

    expect(createdBodies()).toEqual([
      {
        name: ' 새 상품 ',
        price: 5_000,
        status: 'ON_SALE',
        description: ' 첫 줄\n둘째 줄 ',
        imageUrl: 'https://example.com/new.jpg',
      },
    ])
    expect(title()).toBe('새 상품')
  })

  it('멱등 키를 보내지 않는다', async () => {
    await openApp(NEW)
    fill(REQUIRED)
    await create()

    expect(Object.keys(creations()[0].headers).filter((name) => name.includes('idempotency'))).toEqual([])
  })

  it('연달아 눌러도 한 번만 보내고, 처리하는 동안 칸과 버튼을 막고 목록으로는 막지 않는다', async () => {
    const release = holdCreation(createInServer)
    const app = await openApp(NEW)
    fill(REQUIRED)
    fireEvent.click(button('등록'))
    fireEvent.click(button('등록'))
    await advance(0)

    expectBlocked()
    expect(link('← 목록으로')).toBeTruthy()
    expect(valueOf('상품 이름')).toBe('새 상품')

    await release()
    expect(creations()).toHaveLength(1)
    expect(addressOf(app)).toBe(`${LIST}/4`)
    expect(toasts()).toEqual({ ...NO_TOAST, success: [CREATED] })
  })

  it('등록한 뒤 상세로 바뀌기 전에 버튼이 다시 열리지 않는다', async () => {
    // 실제 앱에서 처리가 끝났다고 화면에 알리는 순서로 본다.
    notifyManager.setScheduler((notify) => setTimeout(notify, 0))
    const release = holdCreation(createInServer)
    const app = await openApp(NEW)
    fill(REQUIRED)
    await create()
    let reopened = false
    const observer = new MutationObserver(() => (reopened ||= createButton()?.disabled === false))
    observer.observe(document.body, { childList: true, subtree: true, attributes: true })
    await release()
    await advance(1)
    observer.disconnect()

    expect(addressOf(app)).toBe(`${LIST}/4`)
    expect(reopened).toBe(false)
  })
})

describe('목록으로', () => {
  it('보던 조건의 목록으로 간다', async () => {
    const app = await openApp(`${LIST}${CONDITIONS}`)
    await press(link('상품 등록'))
    expect(addressOf(app)).toBe(NEW)
    await press(link('← 목록으로'))

    expect(addressOf(app)).toBe(`${LIST}${CONDITIONS}`)
    expect(hasText('상품 3')).toBe(true)
  })

  it('주소를 직접 쳐서 열었으면 목록의 처음으로 간다', async () => {
    const app = await openApp(NEW)
    await press(link('← 목록으로'))

    expect(addressOf(app)).toBe(LIST)
  })

  it('등록하고 간 상세에서도 보던 조건의 목록으로 가고, 등록한 상품이 보인다', async () => {
    const app = await openApp(`${LIST}${CONDITIONS}`)
    await press(link('상품 등록'))
    fill(REQUIRED)
    await create()
    await press(link('← 목록으로'))

    expect(addressOf(app)).toBe(`${LIST}${CONDITIONS}`)
    expect(hasText('새 상품')).toBe(true)
  })

  it('등록한 뒤 뒤로 가면 등록 화면이 아니라 보던 목록이 보인다', async () => {
    const app = await openApp(`${LIST}${CONDITIONS}`)
    await press(link('상품 등록'))
    fill(REQUIRED)
    await create()
    await goBack(app)

    expect(addressOf(app)).toBe(`${LIST}${CONDITIONS}`)
    expect(title()).toBe('상품 관리')
    expect(hasText('새 상품')).toBe(true)
  })
})

describe('입력이 잘못됨', () => {
  it.each([
    ['상품 이름', '', '상품 이름을 입력해 주세요'],
    ['상품 이름', '   ', '상품 이름을 입력해 주세요'],
    ['가격(원)', '', '가격을 입력해 주세요'],
    ['가격(원)', '1,000', '가격은 숫자로만 입력해 주세요'],
    ['판매 상태', '', '판매 상태를 선택해 주세요'],
  ])('%s 칸이 %j면 보내지 않고 그 칸 아래에 이유를 보인다', async (label, value, reason) => {
    await openApp(NEW)
    fill({ ...REQUIRED, [label]: value })
    await create()

    expect(creations()).toHaveLength(0)
    expect(reasons()).toEqual(FIELDS.map((name) => (name === label ? reason : undefined)))
    expect(document.activeElement).toBe(field(label))
    expect(valueOf(label)).toBe(value)
  })

  it('빈 폼으로 누르면 보내지 않고 꼭 적어야 하는 칸마다 이유를 보이며 첫 칸에 초점을 둔다', async () => {
    await openApp(NEW)
    await create()

    expect(creations()).toHaveLength(0)
    expect(reasons()).toEqual([
      '상품 이름을 입력해 주세요',
      '가격을 입력해 주세요',
      '판매 상태를 선택해 주세요',
      undefined,
      undefined,
    ])
    expect(document.activeElement).toBe(field('상품 이름'))
  })

  it('서버가 거부하면 틀린 칸마다 이유를 보이고 적은 값을 남기며 첫 틀린 칸으로 초점을 옮긴다', async () => {
    const typed = {
      '상품 이름': '새 상품',
      '가격(원)': '0',
      '판매 상태': 'SOLD_OUT',
      설명: '나'.repeat(2_001),
      '대표 사진 주소': 'http://example.com',
    }
    answerWith(
      CREATE_ADMIN_PRODUCT,
      adminProductErrorAnswer('INVALID_REQUEST', {
        imageUrl: 'https로 시작해야 합니다',
        description: '2,000자까지입니다',
        price: '1원부터입니다',
      }),
    )
    const app = await openApp(NEW)
    fill(typed)
    await create()
    // React Hook Form은 초점을 0초 타이머로 옮긴다.
    await advance(1)

    expect(creations()).toHaveLength(1)
    expect(reasons()).toEqual([
      undefined,
      '1원부터입니다',
      undefined,
      '2,000자까지입니다',
      'https로 시작해야 합니다',
    ])
    expect(values()).toEqual(Object.values(typed))
    expect(document.activeElement).toBe(field('가격(원)'))
    expect(alertText()).toBeUndefined()
    expect(addressOf(app)).toBe(NEW)
    expect(toasts()).toEqual(NO_TOAST)

    fill({ '가격(원)': '1' })
    await create()
    expect(createdBodies()[1]).toMatchObject({ price: 1 })
    expect(addressOf(app)).toBe(`${LIST}/4`)
  })

  it.each<[string, unknown]>([
    ['이 화면에 없는 칸만 가리키면', { stock: '틀린 값' }],
    ['이유가 문자열이 아니면', { name: ['틀린 값'] }],
    ['이유가 없으면', null],
  ])('거부가 %s 입력한 값을 확인해 달라고 보이고 적은 값을 남긴다', async (_, data) => {
    answerWith(CREATE_ADMIN_PRODUCT, adminProductErrorAnswer('INVALID_REQUEST', data))
    await openApp(NEW)
    fill(REQUIRED)
    await create()

    expect(alertText()).toBe(CHECK_INPUT)
    expect(reasons()).toEqual(FIELDS.map(() => undefined))
    expect(values()).toEqual([...Object.values(REQUIRED), '', ''])
    expectOpen()
  })
})

describe('등록의 결과를 모름', () => {
  it.each<[string, Answer, number]>([
    ['서버 오류를 받으면', SERVER_ERROR, 0],
    ['10초 동안 답이 없으면', NO_ANSWER, 10_000],
    [
      '계약의 모양과 다른 응답을 받으면',
      createdAdminProductAnswer({ ...adminProductOf(4), name: '받은 값', status: 'HIDDEN' }),
      0,
    ],
    ['계약에 없는 code를 받으면', adminProductErrorAnswer('SOMETHING_NEW', { name: '받은 값' }), 0],
    ['상품을 찾을 수 없다는 응답을 받으면', adminProductErrorAnswer('PRODUCT_NOT_FOUND'), 0],
  ])('%s 저절로 다시 보내지 않고 확인하지 못했다고만 보이며, 다시 누르면 한 번 더 보낸다', async (_, answer, wait) => {
    answerWith(CREATE_ADMIN_PRODUCT, answer)
    const app = await openApp({ pathname: NEW, state: { listSearch: CONDITIONS } })
    fill(REQUIRED)
    await create()
    await advance(wait)

    expect(alertText()).toBe(UNKNOWN_NOTICE)
    expect(link('상품 목록 열기').getAttribute('href')).toBe(LIST)
    expect(link('상품 목록 열기').target).toBe('_blank')
    expect(values()).toEqual([...Object.values(REQUIRED), '', ''])
    expect(document.body.textContent).not.toMatch(/등록했|등록하지 못했/)
    expect(toasts()).toEqual(NO_TOAST)
    expectOpen()
    await advance(60_000)
    expect(creations()).toHaveLength(1)
    expect(addressOf(app)).toBe(NEW)

    const release = holdCreation(createInServer)
    await create()
    expect(alertText()).toBeUndefined()
    await release()
    expect(createdBodies()).toEqual([REQUIRED_BODY, REQUIRED_BODY])
    expect(addressOf(app)).toBe(`${LIST}/4`)
    expect(loggedText(vi.mocked(console.error).mock.calls)).not.toMatch(/test-access-token|HIDDEN|받은 값|SOMETHING_NEW/)
  })
})

describe('권한', () => {
  it('로그인하지 않았으면 폼 대신 로그인 화면이 보인다', async () => {
    signOut()
    const app = await openApp(NEW)

    expect(screenOf(app).pathname).toBe('/login')
    expect(createButton()).toBeNull()
  })

  it('운영자가 아니면 폼 대신 권한이 없다고 보인다', async () => {
    signIn('buyer@example.com')
    await openApp(NEW)

    expect(hasText('권한이 없습니다')).toBe(true)
    expect(createButton()).toBeNull()
  })

  it('등록이 권한이 없다는 응답을 받으면 다시 보내지 않고 권한이 없다고 보인다', async () => {
    handleWith(CREATE_ADMIN_PRODUCT, async () => FORBIDDEN)
    await openApp(NEW)
    fill(REQUIRED)
    await create()
    await advance(60_000)

    expect(creations()).toHaveLength(1)
    expect(hasText('권한이 없습니다')).toBe(true)
    expect(createButton()).toBeNull()
    expect(toasts()).toEqual(NO_TOAST)
  })
})

describe('등록이 로그인 필요 응답을 받음', () => {
  it('로그인을 이어 간 뒤 한 번 다시 보내 등록한다', async () => {
    answerWith(CREATE_ADMIN_PRODUCT, UNAUTHORIZED)
    const app = await openApp(NEW)
    fill(REQUIRED)
    await create()

    expect(createdBodies()).toEqual([REQUIRED_BODY, REQUIRED_BODY])
    expect(addressOf(app)).toBe(`${LIST}/4`)
    expect(toasts()).toEqual({ ...NO_TOAST, success: [CREATED] })
  })

  it('로그인을 이어 가지 못했지만 끝나지 않았으면 다시 보내지 않고 확인하지 못했다고 보인다', async () => {
    await openApp(NEW)
    answerWith(CREATE_ADMIN_PRODUCT, UNAUTHORIZED)
    handleWith(REISSUE, disconnect)
    fill(REQUIRED)
    await create()
    await advance(60_000)

    expect(creations()).toHaveLength(1)
    expect(alertText()).toBe(UNKNOWN_NOTICE)
    expect(valueOf('상품 이름')).toBe('새 상품')
  })

  it('로그인이 끝났으면 로그인 화면으로 가고, 로그인하면 빈 등록 화면으로 돌아와 등록을 저절로 보내지 않는다', async () => {
    const app = await openApp({ pathname: NEW, state: { listSearch: CONDITIONS } })
    answerWith(CREATE_ADMIN_PRODUCT, UNAUTHORIZED)
    handleWith(REISSUE, async () => LOGIN_REFUSED)
    fill(REQUIRED)
    await create()
    await advance(60_000)
    expect(screenOf(app).pathname).toBe('/login')
    expect(toasts()).toEqual(NO_TOAST)

    answerWith('/auth/login', loginAnswer(ADMIN, 'ROLE_ADMIN'))
    fill({ 이메일: ADMIN, 비밀번호: 'password' })
    await press(button('로그인'))
    await advance(60_000)
    expect(addressOf(app)).toBe(NEW)
    expect(values()).toEqual(['', '', '', '', ''])
    expect(creations()).toHaveLength(1)
    await press(link('← 목록으로'))
    expect(addressOf(app)).toBe(`${LIST}${CONDITIONS}`)
  })
})

describe('등록하는 동안 화면을 떠남', () => {
  /** 등록을 누르고 답을 받기 전에 `to`로 옮긴다. 돌려준 함수가 `handler`로 답한다. */
  const leaveWhileCreating = async (to: string, handler: Handler) => {
    const release = holdCreation(handler)
    const app = await openApp(NEW)
    fill(REQUIRED)
    await create()
    await go(app, to)
    return { app, release }
  }

  it('성공하면 화면을 옮기지 않고 알리고, 보고 있는 목록을 새로 조회한다', async () => {
    const { app, release } = await leaveWhileCreating(LIST, createInServer)
    expect(hasText('상품 3')).toBe(true)
    expect(hasText('새 상품')).toBe(false)
    await release()

    expect(toasts()).toEqual({ ...NO_TOAST, success: [CREATED] })
    expect(addressOf(app)).toBe(LIST)
    expect(listRequests()).toHaveLength(2)
    expect(hasText('새 상품')).toBe(true)
  })

  it.each<[string, Answer, ReturnType<typeof toasts>]>([
    [
      '거부되면',
      adminProductErrorAnswer('INVALID_REQUEST', { name: '너무 김' }),
      { ...NO_TOAST, error: [NOT_CREATED] },
    ],
    ['권한이 없으면', FORBIDDEN, { ...NO_TOAST, error: [NOT_CREATED] }],
    ['결과를 모르면', SERVER_ERROR, { ...NO_TOAST, warning: [UNKNOWN] }],
  ])('%s 다시 보내지 않고 알리며, 보던 화면은 그대로다', async (_, answer, expected) => {
    const { app, release } = await leaveWhileCreating(LIST, async () => answer)
    await release()
    await advance(60_000)

    expect(toasts()).toEqual(expected)
    expect(creations()).toHaveLength(1)
    expect(addressOf(app)).toBe(LIST)
    expect(hasText('상품 3')).toBe(true)
    expect(listRequests()).toHaveLength(2)
  })

  it.each([LIST, `${LIST}${CONDITIONS}`, `${LIST}/3`])(
    '결과를 모른다는 알림의 상품 목록을 %s에서 누르면 조건 없는 목록을 새로 조회한다',
    async (address) => {
      const { app, release } = await leaveWhileCreating(address, async () => SERVER_ERROR)
      await release()
      const action = vi.mocked(toast.warning).mock.lastCall?.[1]?.action as {
        label: string
        onClick: (event: unknown) => void
      }
      expect(action.label).toBe('상품 목록')
      const sent = listRequests().length
      // 답을 잃은 등록이 그사이 처리됐다.
      runAdminProductServer(PRODUCT, adminProductOf(4, { name: '늦게 등록된 상품' }))

      await act(async () => {
        action.onClick({})
        await vi.advanceTimersByTimeAsync(0)
      })

      expect(addressOf(app)).toBe(LIST)
      expect(listRequests().length).toBeGreaterThan(sent)
      expect(new URL(listRequests().at(-1)!.url, 'http://localhost').search).toBe('')
      expect(hasText('늦게 등록된 상품')).toBe(true)
    },
  )

  it('그사이 다시 연 등록 화면에서 적던 값은 바뀌지 않는다', async () => {
    const { app, release } = await leaveWhileCreating(LIST, createInServer)
    await go(app, NEW)
    fill({ '상품 이름': '다음 상품' })
    await release()

    expect(toasts()).toEqual({ ...NO_TOAST, success: [CREATED] })
    expect(addressOf(app)).toBe(NEW)
    expect(values()).toEqual(['다음 상품', '', '', '', ''])
    expectOpen()
  })

  it('로그아웃했으면 알리지 않는다', async () => {
    const { release } = await leaveWhileCreating('/', createInServer)
    act(signOut)
    await release()

    expect(creations()).toHaveLength(1)
    expect(toasts()).toEqual(NO_TOAST)
  })
})
