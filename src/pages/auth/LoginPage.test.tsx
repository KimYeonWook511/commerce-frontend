import { act, fireEvent, screen } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addMockCartItem, resetMockCarts } from '../../mocks/cart'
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

vi.mock('../../mocks/cart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/cart')>()
  return { ...actual, addMockCartItem: vi.fn(actual.addMockCartItem) }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const OTHER = 'other@example.com'
const PASSWORD = 'password'
const PRODUCT_LIST = { pathname: '/', search: '', hash: '', state: null }

const fail = (status: number, code: string, data: unknown = null): Answer => ({
  status,
  body: { code, message: '요청 실패', data },
})

const submit = async (email = BUYER, password = PASSWORD) => {
  fill({ 이메일: email, 비밀번호: password })
  await press(button('로그인'))
}

const logIn = async (email: string) => {
  answerWith('/auth/login', loginAnswer(email))
  await submit(email)
}

const link = (name: string) => screen.getByRole('link', { name })
/** 로그인한 뒤 열리는 목록의 조회는 뺀다. */
const posted = () => sentRequests().filter(({ method }) => method === 'POST')
const user = () => useAuthStore.getState().user

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(addMockCartItem).mockClear()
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
  it('빈칸이면 보내지 않고 그 칸에 이유를 보인다. 공백뿐인 이메일도 빈칸이다', async () => {
    await openApp('/login')
    await submit('  ', '')

    expect(reasonOf('이메일')).toBe('이메일을 입력해 주세요')
    expect(reasonOf('비밀번호')).toBe('비밀번호를 입력해 주세요')
    expect(sentRequests()).toHaveLength(0)
  })

  it.each([
    ['형식이 다른 이메일과 짧은 비밀번호', ' buyer ', 'a'],
    ['공백만 있는 비밀번호', BUYER, '   '],
  ])('%s는 적은 그대로 보낸다', async (_, email, password) => {
    answerWith('/auth/login', loginAnswer(BUYER))
    await openApp('/login')
    await submit(email, password)

    expect(posted().map(({ url, body }) => ({ url, body }))).toEqual([
      { url: expect.stringMatching(/\/auth\/login$/), body: { email, password } },
    ])
  })

  it('브라우저가 이메일의 형식을 검사하거나 값을 다듬지 않는다', async () => {
    await openApp('/login')

    expect(screen.getByLabelText('이메일').getAttribute('type')).toBe('text')
    expect(screen.getByLabelText<HTMLInputElement>('이메일').form?.noValidate).toBe(true)
  })

  it('버튼을 연달아 눌러도 요청은 하나이고 답이 올 때까지 버튼이 막힌다', async () => {
    answerWith('/auth/login', NO_ANSWER)
    await openApp('/login')
    fill({ 이메일: BUYER, 비밀번호: PASSWORD })
    // 다시 그리기 전에 두 번 눌러 버튼이 막히기 전의 누름을 흉내 낸다.
    act(() => {
      fireEvent.click(button('로그인'))
      fireEvent.click(button('로그인'))
    })
    await advance(0)
    expect(button('로그인').disabled).toBe(true)
    await press(button('로그인'))
    expect(sentRequests()).toHaveLength(1)

    await advance(10_000)
    expect(button('로그인').disabled).toBe(false)
  })
})

describe('실패', () => {
  it('서버가 알려 준 사유를 그 칸에 보이고 입력한 값을 남긴다', async () => {
    answerWith('/auth/login', fail(400, 'INVALID_REQUEST', { email: '이메일 사유', password: '비밀번호 사유' }))
    await openApp('/login')
    await submit()

    expect(reasonOf('이메일')).toBe('이메일 사유')
    expect(reasonOf('비밀번호')).toBe('비밀번호 사유')
    expect(alertText()).toBeUndefined()
    expect([valueOf('이메일'), valueOf('비밀번호')]).toEqual([BUYER, PASSWORD])

    await logIn(BUYER)
    expect(user()?.email).toBe(BUYER)
  })

  it.each([null, {}, { username: '화면에 없는 칸' }, { email: '' }])(
    '보일 수 있는 칸별 사유가 없으면(%j) 입력한 값을 확인하라고 보인다',
    async (data) => {
      answerWith('/auth/login', fail(400, 'INVALID_REQUEST', data))
      await openApp('/login')
      await submit()

      expect(alertText()).toBe('입력한 값을 확인해 주세요.')
      expect([valueOf('이메일'), valueOf('비밀번호')]).toEqual([BUYER, PASSWORD])
    },
  )

  it('이메일이나 비밀번호가 맞지 않으면 어느 칸인지 가리키지 않고 입력한 값을 남긴다', async () => {
    answerWith('/auth/login', fail(401, 'INVALID_CREDENTIALS'))
    await openApp('/login')
    await submit()

    expect(alertText()).toBe('이메일이나 비밀번호가 맞지 않습니다.')
    expect([reasonOf('이메일'), reasonOf('비밀번호')]).toEqual([undefined, undefined])
    expect([valueOf('이메일'), valueOf('비밀번호')]).toEqual([BUYER, PASSWORD])
    expect(user()).toBeNull()
  })

  const UNAVAILABLE = '지금은 로그인할 수 없습니다. 잠시 뒤 다시 해 주세요.'
  const UNKNOWN = '로그인하지 못했습니다. 잠시 뒤 다시 해 주세요.'

  it.each<[string, Answer, string]>([
    ['로그인 일시 불가', fail(503, 'LOGIN_UNAVAILABLE'), UNAVAILABLE],
    ['응답 없음', NO_ANSWER, UNKNOWN],
    ['서버 오류', fail(500, 'INTERNAL_ERROR'), UNKNOWN],
    ['계약에 없는 code', fail(400, 'SOMETHING_NEW'), UNKNOWN],
    ['모양이 어긋난 성공 응답', { status: 200, body: { code: 'SUCCESS', data: {} } }, UNKNOWN],
  ])('%s면 잠시 뒤 다시 하라고 보이고 비밀번호만 비우며, 저절로 다시 보내지 않고 다시 적으면 로그인된다', async (_, answer, message) => {
    answerWith('/auth/login', answer)
    await openApp('/login')
    await submit()
    await advance(10_000)

    expect(alertText()).toBe(message)
    expect([valueOf('이메일'), valueOf('비밀번호')]).toEqual([BUYER, ''])
    expect(user()).toBeNull()

    await advance(60_000)
    expect(sentRequests()).toHaveLength(1)

    answerWith('/auth/login', loginAnswer(BUYER))
    fill({ 비밀번호: PASSWORD })
    await press(button('로그인'))
    expect(user()?.email).toBe(BUYER)
  })
})

describe('돌아갈 화면', () => {
  /** 검색어, hash, 방문 기록의 state가 모두 있는 상품 상세 */
  const PRODUCT = { pathname: '/products/2', search: '?from=home', hash: '#info', state: { scroll: 120 } }

  it('상품 상세에서 헤더의 로그인을 누르고 가입 화면을 오가고 새로고침해도 보던 화면 그대로 돌아간다', async () => {
    let app = await openApp(PRODUCT)
    await press(link('로그인'))
    await press(link('회원가입'))
    expect(screenOf(app).pathname).toBe('/signup')
    await press(link('로그인'))
    app = await refresh(app)
    expect(screenOf(app).pathname).toBe('/login')

    await logIn(BUYER)
    expect(screenOf(app)).toEqual(PRODUCT)
  })

  it('모바일의 프로필 아이콘을 눌러도 보던 화면으로 돌아간다', async () => {
    const app = await openApp(PRODUCT)
    await press(button('계정'))
    await logIn(BUYER)

    expect(screenOf(app)).toEqual(PRODUCT)
  })

  it.each(['주문하기', '장바구니 담기'])('로그인하지 않고 %s를 눌렀으면 상품 상세로 돌아가고 저절로 이어 하지 않는다', async (name) => {
    const app = await openApp(PRODUCT)
    await press(button(name))
    expect(screenOf(app).pathname).toBe('/login')
    await logIn(BUYER)
    await advance(60_000)

    expect(screenOf(app)).toEqual(PRODUCT)
    expect(addMockCartItem).not.toHaveBeenCalled()
  })

  it('로그인하면 로그인 화면이 방문 기록에 남지 않는다', async () => {
    const app = await openApp('/', '/products/2')
    await press(button('주문하기'))
    await logIn(BUYER)
    await goBack(app)
    expect(screenOf(app).pathname).toBe('/products/2')
    await goBack(app)
    expect(screenOf(app).pathname).toBe('/')
  })

  it.each([
    ['state가 없음', null],
    ['예전 모양', { from: '/cart' }],
    ['주소가 문자열이 아님', { returnTo: { ...PRODUCT, pathname: 1 } }],
    ['검색어가 없음', { returnTo: { pathname: '/cart', hash: '', state: null } }],
    ['hash의 모양이 어긋남', { returnTo: { ...PRODUCT, hash: 'info' } }],
    ['회원 번호의 모양이 어긋남', { returnTo: { ...PRODUCT, memberId: '1' } }],
    ['다른 사이트의 주소', { returnTo: { ...PRODUCT, pathname: 'https://example.com/' } }],
    ['//로 시작하는 다른 사이트의 주소', { returnTo: { ...PRODUCT, pathname: '//example.com' } }],
    ['로그인 화면', { returnTo: { ...PRODUCT, pathname: '/login' } }],
    ['끝에 /가 붙은 가입 화면', { returnTo: { ...PRODUCT, pathname: '/Signup/' } }],
  ])('돌아갈 화면이 %s이면 상품 목록으로 간다', async (_, state) => {
    const app = await openApp({ pathname: '/login', state })
    await logIn(BUYER)

    expect(screenOf(app)).toEqual(PRODUCT_LIST)
  })

  it('답이 오기 전에 다른 화면으로 옮겼으면 로그인된 것으로 보이고 화면은 그대로다', async () => {
    let answer!: (value: Answer) => void
    handleWith('/auth/login', () => new Promise((resolve) => (answer = resolve)))
    const app = await openApp({ pathname: '/login', state: { returnTo: { ...PRODUCT, pathname: '/cart' } } })
    await submit()
    await press(link('NOEY'))
    expect(link('로그인')).toBeTruthy()

    answer(loginAnswer(BUYER))
    await advance(0)
    expect(button('로그아웃')).toBeTruthy()
    expect(screenOf(app)).toEqual(PRODUCT_LIST)
  })
})

describe('로그인한 채 연 화면', () => {
  it.each(['/login', '/signup'])('%s는 상품 목록으로 가고, 로그아웃하면 열린다', async (path) => {
    signIn(BUYER)
    const app = await openApp(path)
    expect(screenOf(app)).toEqual(PRODUCT_LIST)

    await press(button('로그아웃'))
    await act(async () => {
      await app.router.navigate(path)
    })
    await advance(0)
    expect(screenOf(app).pathname).toBe(path)
    expect(screen.getByLabelText('이메일')).toBeTruthy()
  })
})

describe('로그인이 끝난 화면에서 다시 로그인', () => {
  it('같은 회원이면 보던 화면으로 돌아가고, 다른 회원이면 상품 목록으로 간다', async () => {
    signIn(BUYER)
    const app = await openApp('/orders?page=2')
    await press(button('로그아웃'))
    expect(screenOf(app).pathname).toBe('/login')
    await logIn(BUYER)
    expect(screenOf(app)).toEqual({ pathname: '/orders', search: '?page=2', hash: '', state: null })

    await press(button('로그아웃'))
    await logIn(OTHER)
    expect(screenOf(app)).toEqual(PRODUCT_LIST)
    expect(user()?.email).toBe(OTHER)
  })
})
