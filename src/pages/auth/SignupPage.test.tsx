import { act, fireEvent, screen, within } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetMockCarts } from '../../mocks/cart'
import { resetMockOrders } from '../../mocks/orders'
import { resetMockProducts } from '../../mocks/products'
import { useAuthStore } from '../../store/authStore'
import {
  advance,
  alertText,
  button,
  fill,
  goBack,
  openApp,
  press,
  reasonOf,
  refresh,
  screenOf,
  valueOf,
} from '../../test/app'
import { NO_ANSWER, answerWith, handleWith, sentRequests, type Answer } from '../../test/authServer'
import { answerAsMember, loginAnswer, signIn, signOut } from '../../test/member'
import { answerMockProducts, answerProductList } from '../../test/products'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER = 'other@example.com'
const LABELS = ['이메일', '비밀번호(8~20자)', '비밀번호 확인', '이름(1~12자)']
const FILLED = [BUYER, 'password', 'password', '홍길동']
/** 검색어, hash, 방문 기록의 state가 모두 있는 상품 상세 */
const PRODUCT = { pathname: '/products/2', search: '?from=home', hash: '#info', state: { scroll: 120 } }

const fail = (status: number, code: string, data: unknown = null): Answer => ({
  status,
  body: { code, message: '요청 실패', data },
})
const MEMBER_ONLY = fail(500, 'MEMBER_CREATED_WITHOUT_LOGIN')

const enter = (values: string[]) => fill(Object.fromEntries(LABELS.map((label, index) => [label, values[index]])))
const submit = async (values = FILLED) => {
  enter(values)
  await press(button('회원가입'))
}
const signUp = async (email: string) => {
  answerWith('/auth/signup', loginAnswer(email))
  await submit([email, ...FILLED.slice(1)])
}

const values = () => LABELS.map(valueOf)
const reasons = () => LABELS.map(reasonOf)
const link = (name: string) => screen.getByRole('link', { name })
/** 상품의 조회는 뺀다. */
const posted = () => sentRequests().filter(({ method }) => method === 'POST')
const user = () => useAuthStore.getState().user

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  resetMockProducts()
  resetMockOrders()
  resetMockCarts()
  signOut()
  answerAsMember()
  answerProductList()
  answerMockProducts(2)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('빈칸과 보내는 값', () => {
  it('빈칸이면 보내지 않고 그 칸에 이유를 보인다. 공백뿐인 이메일과 이름도 빈칸이다', async () => {
    await openApp('/signup')
    await submit([' ', '', '', '  '])

    expect(reasons()).toEqual([
      '이메일을 입력해 주세요',
      '비밀번호를 입력해 주세요',
      '비밀번호를 다시 입력해 주세요',
      '이름을 입력해 주세요',
    ])
    expect(sentRequests()).toHaveLength(0)
  })

  it('비밀번호 확인이 다르면 보내지 않고 그 칸에 이유를 보인다', async () => {
    await openApp('/signup')
    await submit([BUYER, 'password', 'passwore', '홍길동'])

    expect(reasons()).toEqual([undefined, undefined, '비밀번호가 일치하지 않습니다', undefined])
    expect(sentRequests()).toHaveLength(0)
  })

  it.each([
    ['형식과 길이가 다른 값', [' buyer ', 'a', 'a', ' 열두 자를 넘는 아주 긴 이름 ']],
    ['공백만 있는 비밀번호', [BUYER, '   ', '   ', '홍길동']],
  ])('%s은 적은 그대로 보낸다', async (_, entered) => {
    answerWith('/auth/signup', loginAnswer(BUYER))
    await openApp('/signup')
    await submit(entered)

    const [email, password, , username] = entered
    expect(posted().map(({ body }) => body)).toEqual([{ email, password, username }])
  })

  it('버튼을 연달아 눌러도 요청은 하나이고 답이 올 때까지 버튼이 막힌다', async () => {
    answerWith('/auth/signup', NO_ANSWER)
    await openApp('/signup')
    enter(FILLED)
    // 다시 그리기 전에 두 번 눌러 버튼이 막히기 전의 누름을 흉내 낸다.
    act(() => {
      fireEvent.click(button('회원가입'))
      fireEvent.click(button('회원가입'))
    })
    await advance(0)
    expect(button('회원가입').disabled).toBe(true)
    await press(button('회원가입'))

    expect(sentRequests()).toHaveLength(1)
  })
})

describe('성공', () => {
  it('가입하면 바로 로그인된 것으로 보이고 상품 상세에서 헤더의 회원가입을 누르기 전 그대로 돌아간다', async () => {
    let app = await openApp(PRODUCT)
    await press(link('회원가입'))
    app = await refresh(app)
    await signUp(BUYER)

    expect(screenOf(app)).toEqual(PRODUCT)
    expect(user()).toMatchObject({ email: BUYER, role: 'ROLE_USER' })
    expect(button('로그아웃')).toBeTruthy()
  })

  it('로그인이 끝난 화면에서 다른 회원으로 가입하면 상품 목록이 보인다', async () => {
    signIn(BUYER)
    const app = await openApp('/orders')
    await press(button('로그아웃'))
    await press(link('회원가입'))
    await signUp(OTHER)

    expect(screenOf(app)).toEqual({ pathname: '/', search: '', hash: '', state: null })
  })
})

describe('실패', () => {
  it('서버가 알려 준 사유를 그 칸에 보이고 입력한 값을 남긴다', async () => {
    answerWith(
      '/auth/signup',
      fail(400, 'INVALID_REQUEST', { email: '이메일 사유', password: '비밀번호 사유', username: '이름 사유' }),
    )
    await openApp('/signup')
    await submit()

    expect(reasons()).toEqual(['이메일 사유', '비밀번호 사유', undefined, '이름 사유'])
    expect(alertText()).toBeUndefined()
    expect(values()).toEqual(FILLED)
  })

  it('아는 칸의 사유가 없으면 입력한 값을 확인하라고 보인다', async () => {
    answerWith('/auth/signup', fail(400, 'INVALID_REQUEST', { nickname: '모르는 칸' }))
    await openApp('/signup')
    await submit()

    expect(alertText()).toBe('입력한 값을 확인해 주세요.')
    expect(values()).toEqual(FILLED)
  })

  it('이미 가입된 이메일이면 이메일 칸에 보이고 입력한 값이 남으며, 고쳐서 다시 가입할 수 있다', async () => {
    answerWith('/auth/signup', fail(409, 'EMAIL_ALREADY_REGISTERED'))
    await openApp('/signup')
    await submit()

    expect(reasons()).toEqual(['이미 가입된 이메일입니다.', undefined, undefined, undefined])
    expect(alertText()).toBeUndefined()
    expect(values()).toEqual(FILLED)

    await signUp(OTHER)
    expect(user()?.email).toBe(OTHER)
  })

  it.each<[string, Answer]>([
    ['응답 없음', NO_ANSWER],
    ['서버 오류', fail(500, 'INTERNAL_ERROR')],
    ['계약에 없는 code', fail(503, 'LOGIN_UNAVAILABLE')],
  ])('%s이면 결과를 단정하지 않고 로그인 링크를 보이며, 저절로 다시 보내지 않고 다시 가입할 수 있다', async (_, answer) => {
    answerWith('/auth/signup', answer)
    const app = await openApp(PRODUCT)
    await press(link('회원가입'))
    await submit()
    await advance(60_000)

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('가입됐는지 확인하지 못했습니다. 로그인해 보고, 안 되면 다시 가입해 주세요.')
    expect(values()).toEqual(FILLED)
    expect(user()).toBeNull()
    expect(posted()).toHaveLength(1)

    await press(within(alert).getByRole('link', { name: '로그인' }))
    expect(screenOf(app)).toMatchObject({ pathname: '/login', state: { returnTo: PRODUCT } })
    await goBack(app)
    await signUp(BUYER)
    expect(screenOf(app)).toEqual(PRODUCT)
  })
})

describe('회원만 생기고 로그인되지 않은 가입', () => {
  const NOTICE = '가입됐습니다. 로그인해 주세요.'

  it('로그인 화면에 안내와 적은 이메일이 보이고, 로그인하면 가입하기 전에 보던 화면으로 간다', async () => {
    answerWith('/auth/signup', MEMBER_ONLY)
    const app = await openApp(PRODUCT)
    await press(link('회원가입'))
    await submit()

    expect(screenOf(app)).toEqual({ pathname: '/login', search: '', hash: '', state: { returnTo: PRODUCT } })
    expect(alertText()).toBe(NOTICE)
    expect([valueOf('이메일'), valueOf('비밀번호')]).toEqual([BUYER, ''])

    answerWith('/auth/login', loginAnswer(BUYER))
    fill({ 비밀번호: 'password' })
    await press(button('로그인'))
    expect(screenOf(app)).toEqual(PRODUCT)
  })

  it('뒤로 가기나 새로고침으로 그 로그인 화면을 다시 열면 안내와 이메일이 없다', async () => {
    answerWith('/auth/signup', MEMBER_ONLY)
    let app = await openApp('/signup')
    await submit()
    expect(valueOf('이메일')).toBe(BUYER)

    await press(link('NOEY'))
    await goBack(app)
    expect(screenOf(app).pathname).toBe('/login')
    expect(valueOf('이메일')).toBe('')
    expect(alertText()).toBeUndefined()

    app = await refresh(app)
    expect(screenOf(app).pathname).toBe('/login')
    expect(valueOf('이메일')).toBe('')
  })

  it('답이 오기 전에 떠났으면 화면을 옮기지 않는다', async () => {
    const app = await openApp('/signup')
    let answer!: (value: Answer) => void
    handleWith('/auth/signup', () => new Promise((resolve) => (answer = resolve)))
    await submit()
    await press(link('NOEY'))
    answer(MEMBER_ONLY)
    await advance(0)

    expect(screenOf(app).pathname).toBe('/')
  })
})
