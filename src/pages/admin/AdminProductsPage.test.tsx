import { act, fireEvent, screen, within } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminProduct } from '../../api/admin/products'
import {
  GET_ADMIN_PRODUCTS,
  adminProductErrorAnswer,
  adminProductOf,
  adminProductPageAnswer,
  adminProductRequests,
} from '../../test/adminProducts'
import {
  advance,
  button,
  fill,
  goBack,
  loggedText,
  openApp,
  press,
  reasonOf,
  refresh,
  screenOf,
  valueOf,
  type App,
} from '../../test/app'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer } from '../../test/authServer'
import { runCartServer } from '../../test/cart'
import { answerAsMember, loginAnswer, signIn, signOut } from '../../test/member'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN = 'admin@example.com'
const LIST = '/admin/products'
const REISSUE = '/auth/reissue'
const FAILED = '상품을 불러오지 못했습니다.'
const WRONG_ADDRESS = '주소가 잘못됐습니다.'
/** 처음 부른 뒤 3번 다시 부를 때까지 */
const UNTIL_GIVEN_UP = 9_000
const SERVER_ERROR = adminProductErrorAnswer('INTERNAL_ERROR')
const UNAUTHORIZED = adminProductErrorAnswer('UNAUTHORIZED')

const conditionsIn = (url: string) => Object.fromEntries(new URL(url, 'http://localhost').searchParams)
const listRequests = () => adminProductRequests(GET_ADMIN_PRODUCTS)
/** 보낸 목록 요청마다 실은 조건 */
const sentConditions = () => listRequests().map(({ url }) => conditionsIn(url))
const lastConditions = () => sentConditions().at(-1)
const reissues = () => sentRequests().filter(({ url }) => url.endsWith(REISSUE))

/** 조건마다 이름이 다른 상품 하나를 100쪽 가운데 한 쪽으로 답한다. */
const nameOf = (conditions: Record<string, string>) => `상품 ${JSON.stringify(conditions)}`
const answerByConditions = () =>
  handleWith(GET_ADMIN_PRODUCTS, async ({ url }) =>
    adminProductPageAnswer([adminProductOf(1, { name: nameOf(conditionsIn(url)) })], {
      totalCount: 2_000,
      totalPages: 100,
    }),
  )

const link = (name: string) => screen.getByRole('link', { name })
const productLinks = () =>
  screen.queryAllByRole('link').filter((element) => /^\/admin\/products\/\d+$/.test(element.getAttribute('href')!))
const shownNames = () => productLinks().map((element) => element.querySelector('p')?.textContent)
const isLoading = () => screen.queryByRole('status', { name: '불러오는 중' }) !== null
const sortSelect = () => screen.getByRole<HTMLSelectElement>('combobox', { name: '정렬' })
const shownSort = () => sortSelect().selectedOptions[0].text
const addressOf = (app: App) => {
  const { pathname, search } = screenOf(app)
  return pathname + decodeURIComponent(search)
}

const searchFor = async (keyword: string) => {
  fill({ 검색어: keyword })
  await press(button('검색'))
}
const sortBy = async (value: string) => {
  fireEvent.change(sortSelect(), { target: { value } })
  await advance(0)
}
const goForward = async ({ router }: App) => {
  await act(async () => {
    await router.navigate(1)
  })
  await advance(0)
}

/** 제목·등록 링크·검색 칸·정렬이 남아 있다. */
const expectControls = () => {
  expect(screen.getByRole('heading', { name: '상품 관리' })).toBeTruthy()
  expect(link('상품 등록')).toBeTruthy()
  expect(button('검색').disabled).toBe(false)
  expect(sortSelect().disabled).toBe(false)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  runCartServer()
  signIn(ADMIN, 'ROLE_ADMIN')
  answerAsMember()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('상품', () => {
  it('전체 상품 수와 상품마다 사진·이름·가격이 받은 순서대로 보인다', async () => {
    answerWith(
      GET_ADMIN_PRODUCTS,
      adminProductPageAnswer([adminProductOf(3, { price: 29_000 }), adminProductOf(1), adminProductOf(2, { imageUrl: null })]),
    )
    await openApp(LIST)

    expect(sentConditions()).toEqual([{}])
    expect(shownNames()).toEqual(['상품 3', '상품 1', '상품 2'])
    expect(screen.getByText('상품 3개')).toBeTruthy()
    const [first, , withoutImage] = productLinks()
    expect(within(first).getByRole('img').getAttribute('src')).toBe('https://example.com/3.jpg')
    expect(within(first).getByText('29,000원')).toBeTruthy()
    expect(within(withoutImage).getByText('사진 없음')).toBeTruthy()
  })

  it.each<[string, Pick<AdminProduct, 'status' | 'soldOut'>, string[]]>([
    ['판매 중', { status: 'ON_SALE', soldOut: false }, ['판매 중']],
    ['판매 중인데 재고가 없는', { status: 'ON_SALE', soldOut: true }, ['판매 중', '품절로 보임']],
    ['품절', { status: 'SOLD_OUT', soldOut: true }, ['품절']],
    ['판매 중지', { status: 'STOPPED', soldOut: false }, ['판매 중지']],
    ['판매 중지이고 재고도 없는', { status: 'STOPPED', soldOut: true }, ['판매 중지']],
  ])('%s 상품에 운영자가 고른 판매 상태를 보인다', async (_, change, texts) => {
    answerWith(GET_ADMIN_PRODUCTS, adminProductPageAnswer([adminProductOf(1, change)]))
    await openApp(LIST)

    const shown = ['판매 중', '품절로 보임', '품절', '판매 중지'].filter((text) => within(productLinks()[0]).queryByText(text))
    expect(shown).toEqual(texts)
  })

  it('세 판매 상태의 상품이 한 목록에 모두 보인다', async () => {
    answerWith(
      GET_ADMIN_PRODUCTS,
      adminProductPageAnswer([
        adminProductOf(3, { status: 'STOPPED' }),
        adminProductOf(2, { status: 'SOLD_OUT', soldOut: true }),
        adminProductOf(1),
      ]),
    )
    await openApp(LIST)

    const [stopped, soldOut, onSale] = productLinks()
    expect(within(stopped).getByText('판매 중지')).toBeTruthy()
    expect(within(soldOut).getByText('품절')).toBeTruthy()
    expect(within(onSale).getByText('판매 중')).toBeTruthy()
  })

  it.each([
    ['상품', () => productLinks()[0], '/admin/products/1'],
    ['상품 등록', () => link('상품 등록'), '/admin/products/new'],
  ])('%s 링크는 지금 조건을 싣고, 뒤로 가면 같은 조건의 목록이 보인다', async (_, target, pathname) => {
    answerByConditions()
    const app = await openApp(`${LIST}?keyword=셔츠&sort=PRICE_ASC&page=2`)
    const { search } = screenOf(app)
    await press(target())
    expect(screenOf(app)).toMatchObject({ pathname, search: '', state: { listSearch: search } })

    await goBack(app)
    expect(screenOf(app)).toMatchObject({ pathname: LIST, search })
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠', sort: 'PRICE_ASC', page: '2' })])
  })
})

describe('검색·정렬·페이지', () => {
  beforeEach(answerByConditions)

  it('적은 검색어를 기호와 앞뒤 공백까지 그대로 보내고, 정렬은 그대로 두고 1페이지로 간다', async () => {
    const app = await openApp(`${LIST}?sort=PRICE_ASC&page=3`)
    await searchFor(' 50%_ & #1+1 ')

    expect(lastConditions()).toEqual({ keyword: ' 50%_ & #1+1 ', sort: 'PRICE_ASC' })
    expect(valueOf('검색어')).toBe(' 50%_ & #1+1 ')
    expect(screenOf(app).pathname).toBe(LIST)
  })

  it.each(['', '   '])('검색어를 %j로 비우고 검색하면 검색어 없이 조회한다', async (keyword) => {
    const app = await openApp(`${LIST}?keyword=셔츠&sort=PRICE_ASC`)
    await searchFor(keyword)

    expect(lastConditions()).toEqual({ sort: 'PRICE_ASC' })
    expect(addressOf(app)).toBe(`${LIST}?sort=PRICE_ASC`)
  })

  it('고르지 않은 정렬은 보내지 않고, 고르면 그 값을 보낸다', async () => {
    await openApp(LIST)
    expect(shownSort()).toBe('최신순')
    await sortBy('PRICE_ASC')
    await sortBy('PRICE_DESC')
    await sortBy('LATEST')

    expect(sentConditions()).toEqual([{}, { sort: 'PRICE_ASC' }, { sort: 'PRICE_DESC' }, { sort: 'LATEST' }])
  })

  it('받은 페이지 수만큼 페이지를 보이고, 넘겨도 검색어와 정렬을 함께 보낸다', async () => {
    const conditions = { keyword: '셔츠', sort: 'PRICE_ASC' }
    handleWith(GET_ADMIN_PRODUCTS, async () =>
      adminProductPageAnswer([adminProductOf(1)], { totalCount: 45, totalPages: 3 }),
    )
    const app = await openApp(`${LIST}?keyword=셔츠&sort=PRICE_ASC`)
    const pages = within(screen.getByRole('navigation', { name: '페이지 이동' })).getAllByRole('link')
    expect(screen.getByText('상품 45개')).toBeTruthy()
    expect(pages.map(({ textContent }) => textContent)).toEqual(['1', '2', '3', '다음'])

    await press(link('다음'))
    expect(lastConditions()).toEqual({ ...conditions, page: '2' })
    expect(addressOf(app)).toBe(`${LIST}?keyword=셔츠&sort=PRICE_ASC&page=2`)
    await press(link('3'))
    expect(lastConditions()).toEqual({ ...conditions, page: '3' })
  })

  it('새로고침하면 같은 조건으로 다시 조회하고 로딩이 끝난다', async () => {
    const conditions = { keyword: '셔츠', sort: 'PRICE_ASC', page: '3' }
    const app = await openApp(`${LIST}?keyword=셔츠&sort=PRICE_ASC&page=3`)
    await refresh(app)

    expect(sentConditions()).toEqual([conditions, conditions])
    expect(isLoading()).toBe(false)
    expect(shownNames()).toEqual([nameOf(conditions)])
    expect(valueOf('검색어')).toBe('셔츠')
    expect(shownSort()).toBe('가격 낮은 순')
  })

  it('뒤로 가기와 앞으로 가기로 조건을 오가면 상품·검색 칸·정렬이 그 조건으로 바뀐다', async () => {
    const app = await openApp(LIST)
    await searchFor('셔츠')
    await sortBy('PRICE_ASC')
    await press(link('2'))

    const steps: [Record<string, string>, string][] = [
      [{}, '최신순'],
      [{ keyword: '셔츠' }, '최신순'],
      [{ keyword: '셔츠', sort: 'PRICE_ASC' }, '가격 낮은 순'],
      [{ keyword: '셔츠', sort: 'PRICE_ASC', page: '2' }, '가격 낮은 순'],
    ]
    const expectShown = ([conditions, sort]: (typeof steps)[number]) => {
      expect(isLoading()).toBe(false)
      expect(shownNames()).toEqual([nameOf(conditions)])
      expect(valueOf('검색어')).toBe(conditions.keyword ?? '')
      expect(shownSort()).toBe(sort)
    }
    expectShown(steps[3])
    for (const index of [2, 1, 0]) {
      await goBack(app)
      expectShown(steps[index])
    }
    for (const index of [1, 2, 3]) {
      await goForward(app)
      expectShown(steps[index])
    }
  })
})

describe('상품이 없음', () => {
  it.each([
    [`${LIST}?keyword=없는것`, '검색 결과가 없습니다.'],
    [LIST, '상품이 없습니다.'],
  ])('%s의 전체 상품 수가 0이면 "%s"를 보인다', async (address, message) => {
    answerWith(GET_ADMIN_PRODUCTS, adminProductPageAnswer([]))
    await openApp(address)

    expect(screen.getByText(message)).toBeTruthy()
    expectControls()
  })

  it('다른 페이지에는 상품이 있으면 같은 조건의 관리자 목록 첫 페이지로 갈 수 있다', async () => {
    answerWith(GET_ADMIN_PRODUCTS, adminProductPageAnswer([], { totalCount: 45, totalPages: 3 }))
    const app = await openApp(`${LIST}?keyword=셔츠&sort=PRICE_ASC&page=4`)
    expect(screen.getByText('이 페이지에는 상품이 없습니다.')).toBeTruthy()

    answerByConditions()
    await press(link('첫 페이지로'))
    expect(addressOf(app)).toBe(`${LIST}?keyword=셔츠&sort=PRICE_ASC`)
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠', sort: 'PRICE_ASC' })])
  })
})

describe('거부', () => {
  it('검색어가 거부되면 검색 칸 아래에 이유를 보이고 적은 검색어를 남긴다', async () => {
    const reason = '검색어는 50자까지입니다'
    const keyword = '가'.repeat(51)
    answerByConditions()
    await openApp(LIST)
    answerWith(GET_ADMIN_PRODUCTS, adminProductErrorAnswer('INVALID_REQUEST', { keyword: reason }))
    await searchFor(keyword)

    expect(lastConditions()).toEqual({ keyword })
    expect(reasonOf('검색어')).toBe(reason)
    expect(valueOf('검색어')).toBe(keyword)
    expect(screen.queryByText(WRONG_ADDRESS)).toBeNull()
    expect(productLinks()).toHaveLength(0)
  })

  it.each([
    ['page=0', { page: '0' }],
    ['sort=price_asc', { sort: 'price_asc' }],
  ])('주소의 %s가 거부되면 주소가 잘못됐다고 알리고 관리자 목록의 처음으로 갈 수 있다', async (query, conditions) => {
    answerWith(GET_ADMIN_PRODUCTS, adminProductErrorAnswer('INVALID_REQUEST', { [query.split('=')[0]]: '틀린 값' }))
    const app = await openApp(`${LIST}?${query}`)
    expect(sentConditions()).toEqual([conditions])
    expect(screen.getByText(WRONG_ADDRESS)).toBeTruthy()
    expect(reasonOf('검색어')).toBeUndefined()

    answerByConditions()
    await press(link('상품 목록 처음으로'))
    expect(addressOf(app)).toBe(LIST)
    expect(shownNames()).toEqual([nameOf({})])
  })
})

describe('불러오기 실패', () => {
  it('3번 다시 부른 뒤 알리고, 다시 불러오기를 누르면 불러오는 중부터 새로 조회한다', async () => {
    handleWith(GET_ADMIN_PRODUCTS, async () => SERVER_ERROR)
    await openApp(`${LIST}?keyword=셔츠`)
    await advance(UNTIL_GIVEN_UP - 1)
    expect(isLoading()).toBe(true)
    expectControls()

    await advance(1)
    expect(listRequests()).toHaveLength(4)
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(isLoading()).toBe(false)
    expectControls()

    answerWith(GET_ADMIN_PRODUCTS, NO_ANSWER)
    await press(button('다시 불러오기'))
    expect(isLoading()).toBe(true)
    expect(screen.queryByText(FAILED)).toBeNull()

    answerByConditions()
    await advance(13_000)
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠' })])
  })

  it('실패한 뒤에도 검색하고 정렬할 수 있다', async () => {
    handleWith(GET_ADMIN_PRODUCTS, async () => SERVER_ERROR)
    await openApp(LIST)
    await advance(UNTIL_GIVEN_UP)
    answerByConditions()

    await searchFor('셔츠')
    await sortBy('PRICE_ASC')
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠', sort: 'PRICE_ASC' })])
  })
})

describe('계약 밖의 응답', () => {
  it.each<[string, Answer]>([
    ['모르는 판매 상태가 섞임', adminProductPageAnswer([adminProductOf(1), { ...adminProductOf(2), status: 'HIDDEN' }])],
    ['계약에 없는 code', adminProductErrorAnswer('PRODUCT_NOT_FOUND', { name: '받은 값' })],
  ])('%s이면 다시 부르지 않고 오류 화면을 보이며, console에 토큰과 받은 값 없이 남긴다', async (_, answer) => {
    handleWith(GET_ADMIN_PRODUCTS, async () => answer)
    await openApp(LIST)
    await advance(60_000)

    expect(listRequests()).toHaveLength(1)
    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(productLinks()).toHaveLength(0)
    const logged = vi.mocked(console.error).mock.calls
    expect(logged).toHaveLength(1)
    expect(loggedText(logged)).not.toMatch(/test-access-token|HIDDEN|받은 값|상품 1/)
  })
})

describe('권한', () => {
  it('로그인하지 않았으면 로그인 화면이 보이고 상품을 조회하지 않는다', async () => {
    signOut()
    const app = await openApp(LIST)

    expect(screenOf(app).pathname).toBe('/login')
    expect(listRequests()).toHaveLength(0)
  })

  it('운영자가 아니면 권한이 없다고 보이고 상품을 조회하지 않는다', async () => {
    signIn('buyer@example.com')
    await openApp(LIST)

    expect(screen.getByText('권한이 없습니다')).toBeTruthy()
    expect(listRequests()).toHaveLength(0)
  })

  it('화면을 연 뒤 권한이 없다는 응답을 받으면 다시 부르지 않고 권한이 없다고 보인다', async () => {
    answerByConditions()
    await openApp(LIST)
    handleWith(GET_ADMIN_PRODUCTS, async () => adminProductErrorAnswer('FORBIDDEN'))
    await searchFor('셔츠')
    await advance(60_000)

    expect(listRequests()).toHaveLength(2)
    expect(screen.getByText('권한이 없습니다')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '상품 관리' })).toBeNull()
  })
})

describe('로그인 필요 응답', () => {
  /** 화면을 열며 보낸 재발급이 끝난 뒤, 다음 목록 조회가 로그인 필요 응답을 받게 한다. */
  const openThenReject = async (...answers: Answer[]) => {
    answerByConditions()
    const app = await openApp(`${LIST}?keyword=셔츠`)
    answerWith(GET_ADMIN_PRODUCTS, ...answers)
    return { app, reissued: reissues().length }
  }

  it('로그인을 이어 간 뒤 한 번 다시 보내 상품을 보인다', async () => {
    const { reissued } = await openThenReject(UNAUTHORIZED)
    await sortBy('PRICE_ASC')

    const conditions = { keyword: '셔츠', sort: 'PRICE_ASC' }
    expect(reissues()).toHaveLength(reissued + 1)
    expect(sentConditions().slice(1)).toEqual([conditions, conditions])
    expect(shownNames()).toEqual([nameOf(conditions)])
  })

  it('다시 보낸 것도 로그인 필요 응답을 받으면 더 부르지 않고 불러오지 못했다고 보인다', async () => {
    await openThenReject(UNAUTHORIZED, UNAUTHORIZED)
    await sortBy('PRICE_ASC')
    await advance(60_000)

    expect(listRequests()).toHaveLength(3)
    expect(screen.getByText(FAILED)).toBeTruthy()
  })

  it('로그인을 이어 가지 못했지만 끝나지 않았으면 다시 부르지 않고 불러오지 못했다고 보인다', async () => {
    await openThenReject(UNAUTHORIZED)
    handleWith(REISSUE, disconnect)
    await sortBy('PRICE_ASC')
    await advance(60_000)

    expect(listRequests()).toHaveLength(2)
    expect(screen.getByText(FAILED)).toBeTruthy()
    expectControls()
  })

  it('로그인이 끝났으면 다시 보내지 않고 로그인 화면으로 가며, 로그인하면 보던 목록으로 돌아온다', async () => {
    const { app } = await openThenReject(UNAUTHORIZED)
    handleWith(REISSUE, async () => ({ status: 401, body: { code: 'REFRESH_TOKEN_REJECTED', message: '실패', data: null } }))
    await sortBy('PRICE_ASC')
    await advance(60_000)
    expect(listRequests()).toHaveLength(2)
    expect(screenOf(app).pathname).toBe('/login')

    answerWith('/auth/login', loginAnswer(ADMIN, 'ROLE_ADMIN'))
    fill({ 이메일: ADMIN, 비밀번호: 'password' })
    await press(button('로그인'))
    expect(addressOf(app)).toBe(`${LIST}?keyword=셔츠&sort=PRICE_ASC`)
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠', sort: 'PRICE_ASC' })])
  })
})
