import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetMockCarts } from '../../mocks/cart'
import { resetMockProducts } from '../../mocks/products'
import {
  advance,
  button,
  fill,
  goBack,
  openApp,
  press,
  reasonOf,
  refresh,
  screenOf,
  valueOf,
  type App,
} from '../../test/app'
import { NO_ANSWER, answerWith, handleWith, sentRequests, type Answer } from '../../test/authServer'
import { answerAsMember, signIn, signOut } from '../../test/member'
import { productListAnswer, summaryOf } from '../../test/products'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const LIST = '/products'
const FAILED = '상품을 불러오지 못했습니다.'
const OUTSIDE_CONTRACT = '문제가 생겨 상품을 보여 주지 못했습니다.'
const WRONG_ADDRESS = '주소가 잘못됐습니다.'
/** 처음 부른 뒤 3번 다시 부를 때까지 */
const UNTIL_GIVEN_UP = 9_000

const fail = (status: number, code: string, data: unknown = null): Answer => ({
  status,
  body: { code, message: '실패', data },
})
const SERVER_ERROR = fail(500, 'INTERNAL_ERROR')

const searchParamsOf = (url: string) => new URL(url, 'http://localhost').searchParams
const listRequests = () =>
  sentRequests().filter(({ url }) => new URL(url, 'http://localhost').pathname.endsWith(LIST))
/** 보낸 목록 요청마다 실은 조건 */
const sentConditions = () => listRequests().map(({ url }) => Object.fromEntries(searchParamsOf(url)))
const lastConditions = () => sentConditions().at(-1)

/** 조건마다 이름이 다른 상품 하나를 100쪽 가운데 한 쪽으로 답한다. */
const nameOf = (conditions: Record<string, string>) => `상품 ${JSON.stringify(conditions)}`
const answerByConditions = () =>
  handleWith(LIST, async ({ url }) =>
    productListAnswer([summaryOf(1, { name: nameOf(Object.fromEntries(searchParamsOf(url))) })], {
      totalCount: 2_000,
      totalPages: 100,
    }),
  )

const link = (name: string) => screen.getByRole('link', { name })
const productLinks = () => screen.queryAllByRole('link').filter((element) => /^\/products\//.test(element.getAttribute('href')!))
const shownNames = () => productLinks().map((element) => element.querySelector('p')?.textContent)
const isLoading = () => screen.queryByRole('status', { name: '불러오는 중' }) !== null
const sortSelect = () => screen.getByRole<HTMLSelectElement>('combobox', { name: '정렬' })
const shownSort = () => sortSelect().selectedOptions[0].text
const pagination = () => screen.queryByRole('navigation', { name: '페이지 이동' })
const paginationTexts = () => within(pagination()!).getAllByRole('link').map(({ textContent }) => textContent)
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
const returnToTab = async () => {
  act(() => {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
  })
  await advance(0)
}

/** 제목·머리글·검색 칸·정렬이 남아 있다. */
const expectControls = () => {
  expect(link('NOEY')).toBeTruthy()
  expect(screen.getByRole('heading', { name: '상품' })).toBeTruthy()
  expect(button('검색').disabled).toBe(false)
  expect(sortSelect().disabled).toBe(false)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  resetMockProducts()
  resetMockCarts()
  signOut()
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('상품', () => {
  it('로그인하지 않아도 전체 상품 수와 상품마다 사진·이름·가격이 받은 순서대로 보인다', async () => {
    answerWith(LIST, productListAnswer([summaryOf(3, { price: 29_000 }), summaryOf(1), summaryOf(2, { imageUrl: null })]))
    await openApp('/')

    expect(sentConditions()).toEqual([{}])
    expect(shownNames()).toEqual(['상품 3', '상품 1', '상품 2'])
    expect(screen.getByText('상품 3개')).toBeTruthy()
    const [first, , withoutImage] = productLinks()
    expect(within(first).getByRole('img').getAttribute('src')).toBe('https://example.com/3.jpg')
    expect(within(first).getByText('29,000원')).toBeTruthy()
    expect(within(withoutImage).queryByRole('img')).toBeNull()
    expect(within(withoutImage).getByText('사진 없음')).toBeTruthy()
    expect(within(withoutImage).getByText('2,000원')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /주문|담기/ })).toBeNull()
  })

  it('품절 표시는 서버가 정한 값을 따르고, 품절이어도 눌러서 상세로 간다', async () => {
    answerWith(LIST, productListAnswer([summaryOf(1, { soldOut: true }), summaryOf(2)]))
    const app = await openApp('/')

    const [soldOut, onSale] = productLinks()
    expect(within(soldOut).getByText('품절')).toBeTruthy()
    expect(within(onSale).queryByText('품절')).toBeNull()

    await press(soldOut)
    expect(screenOf(app).pathname).toBe('/products/1')
  })

  it('사진을 불러오지 못한 상품은 빈 사진 표시가 보이고 누를 수 있다', async () => {
    answerWith(LIST, productListAnswer([summaryOf(1)]))
    const app = await openApp('/')
    fireEvent.error(screen.getByRole('img', { name: '상품 1' }))

    expect(screen.getByText('사진 없음')).toBeTruthy()
    await press(productLinks()[0])
    expect(screenOf(app).pathname).toBe('/products/1')
  })

  it.each<[string, () => Promise<Answer>]>([
    ['늦어도', async () => NO_ANSWER],
    ['실패해도', async () => fail(503, 'LOGIN_UNAVAILABLE')],
  ])('로그인 확인이 %s 토큰과 쿠키 없이 조회해 상품을 보인다', async (_, reissue) => {
    signIn('buyer@example.com')
    answerAsMember()
    handleWith('/auth/reissue', reissue)
    answerByConditions()
    await openApp('/')

    expect(shownNames()).toEqual([nameOf({})])
    const [request] = listRequests()
    expect(request.withCredentials).toBe(false)
    expect(Object.keys(request.headers)).not.toContain('authorization')
  })
})

describe('검색과 정렬', () => {
  beforeEach(answerByConditions)

  it('검색하면 정렬은 그대로 두고 1페이지로 간다', async () => {
    const app = await openApp('/?sort=PRICE_ASC&page=3')
    await searchFor('셔츠')

    expect(lastConditions()).toEqual({ keyword: '셔츠', sort: 'PRICE_ASC' })
    expect(addressOf(app)).toBe('/?keyword=셔츠&sort=PRICE_ASC')
  })

  it('정렬을 바꾸면 검색어는 그대로 두고 1페이지로 간다', async () => {
    const app = await openApp('/?keyword=셔츠&page=3')
    await sortBy('PRICE_DESC')

    expect(lastConditions()).toEqual({ keyword: '셔츠', sort: 'PRICE_DESC' })
    expect(addressOf(app)).toBe('/?keyword=셔츠&sort=PRICE_DESC')
    expect(shownSort()).toBe('가격 높은 순')
  })

  it('고르지 않은 정렬은 보내지 않고, 고르면 그 값을 보낸다', async () => {
    await openApp('/')
    expect([...sortSelect().options].map(({ text }) => text)).toEqual(['최신순', '가격 낮은 순', '가격 높은 순'])
    expect(shownSort()).toBe('최신순')
    await sortBy('PRICE_ASC')
    await sortBy('PRICE_DESC')
    await sortBy('LATEST')

    expect(sentConditions()).toEqual([{}, { sort: 'PRICE_ASC' }, { sort: 'PRICE_DESC' }, { sort: 'LATEST' }])
  })

  it.each(['', '   '])('검색어를 %j로 비우고 검색하면 검색어 없이 조회한다', async (keyword) => {
    const app = await openApp('/?keyword=셔츠&sort=PRICE_ASC')
    await searchFor(keyword)

    expect(lastConditions()).toEqual({ sort: 'PRICE_ASC' })
    expect(addressOf(app)).toBe('/?sort=PRICE_ASC')
    expect(valueOf('검색어')).toBe('')
  })

  it('적은 검색어를 기호와 앞뒤 공백까지 그대로 보낸다', async () => {
    await openApp('/')
    await searchFor(' 50% & #1+1 ')

    expect(lastConditions()).toEqual({ keyword: ' 50% & #1+1 ' })
    expect(valueOf('검색어')).toBe(' 50% & #1+1 ')
  })

  it('조건을 바꾸면 모르는 이름은 주소에서 버린다', async () => {
    const app = await openApp('/?from=home&keyword=셔츠')
    expect(sentConditions()).toEqual([{ keyword: '셔츠' }])
    await sortBy('PRICE_ASC')

    expect(addressOf(app)).toBe('/?keyword=셔츠&sort=PRICE_ASC')
  })

  it('적던 검색어는 탭으로 돌아와 다시 조회해도 남는다', async () => {
    await openApp('/?keyword=셔츠')
    fill({ 검색어: '바지' })
    await returnToTab()

    expect(sentConditions()).toHaveLength(2)
    expect(valueOf('검색어')).toBe('바지')
  })
})

describe('페이지 이동', () => {
  const openPage = async (page: number, totalPages: number) => {
    handleWith(LIST, async () => productListAnswer([summaryOf(1)], { totalCount: 45, totalPages }))
    return openApp(`/?page=${page}`)
  }

  it.each([
    [1, 3, ['1', '2', '3', '다음']],
    [3, 3, ['이전', '1', '2', '3']],
    [2, 10, ['이전', '1', '2', '3', '4', '5', '다음']],
    [6, 10, ['이전', '4', '5', '6', '7', '8', '다음']],
    [9, 10, ['이전', '6', '7', '8', '9', '10', '다음']],
  ])('%i페이지이고 전체가 %i페이지면 %j를 보인다', async (page, totalPages, texts) => {
    await openPage(page, totalPages)

    expect(screen.getByText('상품 45개')).toBeTruthy()
    expect(paginationTexts()).toEqual(texts)
    expect(pagination()!.querySelector('[aria-current="page"]')?.textContent).toBe(String(page))
  })

  it('페이지가 하나면 보이지 않는다', async () => {
    await openPage(1, 1)
    expect(shownNames()).toHaveLength(1)
    expect(pagination()).toBeNull()
  })

  it('검색어와 정렬을 함께 보내고 화면을 맨 위로 올린다', async () => {
    answerByConditions()
    const app = await openApp('/?keyword=셔츠&sort=PRICE_ASC')
    expect(window.scrollTo).not.toHaveBeenCalled()

    await press(link('다음'))
    expect(lastConditions()).toEqual({ keyword: '셔츠', sort: 'PRICE_ASC', page: '2' })
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)

    await press(link('4'))
    expect(lastConditions()).toEqual({ keyword: '셔츠', sort: 'PRICE_ASC', page: '4' })
    expect(window.scrollTo).toHaveBeenCalledTimes(2)

    await press(link('이전'))
    await press(link('1'))
    expect(lastConditions()).toEqual({ keyword: '셔츠', sort: 'PRICE_ASC' })
    expect(addressOf(app)).toBe('/?keyword=셔츠&sort=PRICE_ASC')
  })

  it('지금 페이지를 누르면 방문 기록에 쌓지 않고 다시 조회한다', async () => {
    answerByConditions()
    const app = await openApp('/', '/?page=2')
    await press(link('2'))

    expect(sentConditions()).toEqual([{ page: '2' }, { page: '2' }])
    await goBack(app)
    expect(addressOf(app)).toBe('/')
  })
})

describe('주소와 방문 기록', () => {
  beforeEach(answerByConditions)

  it('새로고침하면 같은 조건으로 다시 조회하고 로딩이 끝난다', async () => {
    const conditions = { keyword: '셔츠', sort: 'PRICE_ASC', page: '3' }
    const app = await openApp('/?keyword=셔츠&sort=PRICE_ASC&page=3')
    await refresh(app)

    expect(sentConditions()).toEqual([conditions, conditions])
    expect(isLoading()).toBe(false)
    expect(shownNames()).toEqual([nameOf(conditions)])
    expect(valueOf('검색어')).toBe('셔츠')
    expect(shownSort()).toBe('가격 낮은 순')
  })

  it('뒤로 가기와 앞으로 가기로 조건을 오가면 상품·검색 칸·정렬이 그 조건으로 바뀐다', async () => {
    const app = await openApp('/')
    await searchFor('셔츠')
    await sortBy('PRICE_ASC')
    await press(link('2'))

    const expectShown = (conditions: Record<string, string>, sort: string) => {
      expect(isLoading()).toBe(false)
      expect(shownNames()).toEqual([nameOf(conditions)])
      expect(valueOf('검색어')).toBe(conditions.keyword ?? '')
      expect(shownSort()).toBe(sort)
    }
    const steps: [Record<string, string>, string][] = [
      [{}, '최신순'],
      [{ keyword: '셔츠' }, '최신순'],
      [{ keyword: '셔츠', sort: 'PRICE_ASC' }, '가격 낮은 순'],
      [{ keyword: '셔츠', sort: 'PRICE_ASC', page: '2' }, '가격 낮은 순'],
    ]
    expectShown(...steps[3])
    for (const index of [2, 1, 0]) {
      await goBack(app)
      expectShown(...steps[index])
    }
    for (const index of [1, 2, 3]) {
      await goForward(app)
      expectShown(...steps[index])
    }
  })

  it('상품 링크는 지금 조건을 싣고, 상세에서 뒤로 가면 같은 조건의 목록이 보인다', async () => {
    const conditions = { keyword: '셔츠', sort: 'PRICE_ASC', page: '2' }
    const app = await openApp('/?keyword=셔츠&sort=PRICE_ASC&page=2')
    const { search } = screenOf(app)
    await press(productLinks()[0])
    expect(screenOf(app)).toMatchObject({ pathname: '/products/1', state: { listSearch: search } })

    await goBack(app)
    expect(screenOf(app)).toMatchObject({ pathname: '/', search })
    expect(shownNames()).toEqual([nameOf(conditions)])
    expect(valueOf('검색어')).toBe('셔츠')
  })

  it('앞 조건의 응답이 늦게 와도 마지막으로 고른 조건의 상품만 보인다', async () => {
    const release = new Map<string, () => void>()
    handleWith(LIST, ({ url }) => {
      const conditions = Object.fromEntries(searchParamsOf(url))
      const answer = productListAnswer([summaryOf(1, { name: nameOf(conditions) })], { totalCount: 60, totalPages: 3 })
      if (!conditions.page && !conditions.keyword) return Promise.resolve(answer)
      return new Promise((resolve) => release.set(nameOf(conditions), () => resolve(answer)))
    })
    const answerLate = async (conditions: Record<string, string>) => {
      release.get(nameOf(conditions))!()
      await advance(0)
    }
    await openApp('/')
    await press(link('2'))
    expect(isLoading()).toBe(true)
    expect(productLinks()).toHaveLength(0)
    expect(screen.queryByText('상품 60개')).toBeNull()

    await searchFor('셔츠')
    await searchFor('바지')
    await answerLate({ page: '2' })
    await answerLate({ keyword: '셔츠' })
    expect(isLoading()).toBe(true)
    expect(productLinks()).toHaveLength(0)

    await answerLate({ keyword: '바지' })
    expect(shownNames()).toEqual([nameOf({ keyword: '바지' })])
  })
})

describe('상품이 없음', () => {
  it.each([
    ['/?keyword=없는것', '검색 결과가 없습니다.'],
    ['/', '상품이 없습니다.'],
    ['/?keyword=%20', '상품이 없습니다.'],
  ])('%s의 전체 상품 수가 0이면 "%s"를 보인다', async (address, message) => {
    answerWith(LIST, productListAnswer([]))
    await openApp(address)

    expect(screen.getByText(message)).toBeTruthy()
    expect(pagination()).toBeNull()
    expectControls()
  })

  it('다른 페이지에는 상품이 있으면 같은 조건의 첫 페이지로 갈 수 있다', async () => {
    answerWith(LIST, productListAnswer([], { totalCount: 45, totalPages: 3 }), productListAnswer([summaryOf(1)]))
    const app = await openApp('/?keyword=셔츠&sort=PRICE_ASC&page=4')
    expect(screen.getByText('이 페이지에는 상품이 없습니다.')).toBeTruthy()
    expectControls()

    await press(link('첫 페이지로'))
    expect(addressOf(app)).toBe('/?keyword=셔츠&sort=PRICE_ASC')
    expect(shownNames()).toEqual(['상품 1'])
  })
})

describe('거부', () => {
  it('검색어가 거부되면 검색 칸 아래에 이유를 보이고 적은 검색어를 남긴다', async () => {
    const reason = '검색어는 50자까지입니다'
    const keyword = '가'.repeat(51)
    answerWith(LIST, productListAnswer([summaryOf(1)]), fail(400, 'INVALID_REQUEST', { keyword: reason }))
    await openApp('/')
    expect(reasonOf('검색어')).toBeUndefined()
    await searchFor(keyword)

    expect(sentConditions().at(-1)).toEqual({ keyword })
    expect(reasonOf('검색어')).toBe(reason)
    expect(valueOf('검색어')).toBe(keyword)
    expect(productLinks()).toHaveLength(0)
    expect(screen.queryByText(WRONG_ADDRESS)).toBeNull()
    expect(isLoading()).toBe(false)

    answerByConditions()
    await searchFor('셔츠')
    expect(reasonOf('검색어')).toBeUndefined()
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠' })])
  })

  it.each([
    ['page=0', { page: '0' }],
    ['page=abc', { page: 'abc' }],
    ['sort=price_asc', { sort: 'price_asc' }],
  ])('주소의 %s를 그대로 보내고, 거부되면 주소가 잘못됐다고 알리고 첫 목록으로 갈 수 있다', async (query, conditions) => {
    answerWith(LIST, fail(400, 'INVALID_REQUEST', { [query.split('=')[0]]: '틀린 값' }), productListAnswer([summaryOf(1)]))
    const app = await openApp(`/?${query}`)

    expect(sentConditions()).toEqual([conditions])
    expect(screen.getByText(WRONG_ADDRESS)).toBeTruthy()
    expect(reasonOf('검색어')).toBeUndefined()
    expect(shownSort()).toBe('최신순')
    expectControls()

    await press(link('상품 목록 처음으로'))
    expect(addressOf(app)).toBe('/')
    expect(shownNames()).toEqual(['상품 1'])
  })

  it('정렬이 잘못된 주소에서 검색하면 그 정렬을 버리고 검색한다', async () => {
    answerWith(LIST, fail(400, 'INVALID_REQUEST', { sort: '틀린 값' }))
    const app = await openApp('/?sort=CHEAPEST')
    answerByConditions()
    await searchFor('셔츠')

    expect(lastConditions()).toEqual({ keyword: '셔츠' })
    expect(addressOf(app)).toBe('/?keyword=셔츠')
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠' })])
  })
})

describe('불러오기 실패', () => {
  it.each([true, false])('3번 다시 부른 뒤 알리고, 다시 불러오기를 누르면 불러오는 중부터 새로 조회한다 (온라인: %s)', async (isOnline) => {
    onlineManager.setOnline(isOnline)
    handleWith(LIST, async () => SERVER_ERROR)
    await openApp('/?keyword=셔츠')
    await advance(UNTIL_GIVEN_UP - 1)
    expect(isLoading()).toBe(true)
    expect(screen.queryByText(FAILED)).toBeNull()
    expectControls()

    await advance(1)
    expect(listRequests()).toHaveLength(4)
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(isLoading()).toBe(false)
    expectControls()

    await press(button('다시 불러오기'))
    expect(isLoading()).toBe(true)
    expect(screen.queryByText(FAILED)).toBeNull()
    expect(listRequests()).toHaveLength(5)

    answerByConditions()
    await advance(3_000)
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠' })])
  })

  it('같은 검색어로 다시 검색하면 방문 기록에 쌓지 않고 불러오는 중부터 새로 조회한다', async () => {
    handleWith(LIST, async () => SERVER_ERROR)
    const app = await openApp('/', '/?keyword=셔츠')
    await advance(UNTIL_GIVEN_UP)
    expect(screen.getByText(FAILED)).toBeTruthy()

    await press(button('검색'))
    expect(isLoading()).toBe(true)
    expect(listRequests()).toHaveLength(5)

    answerByConditions()
    await advance(3_000)
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠' })])
    await goBack(app)
    expect(addressOf(app)).toBe('/')
  })

  it('탭으로 돌아와 다시 조회하는 동안 보던 상품이 남고, 끝내 실패하면 실패 안내로 바뀐다', async () => {
    answerWith(LIST, productListAnswer([summaryOf(1)]))
    await openApp('/')
    let answerLate!: (answer: Answer) => void
    handleWith(LIST, () => new Promise((resolve) => (answerLate = resolve)))
    await returnToTab()
    expect(listRequests()).toHaveLength(2)
    expect(shownNames()).toEqual(['상품 1'])
    expect(isLoading()).toBe(false)

    handleWith(LIST, async () => SERVER_ERROR)
    answerLate(SERVER_ERROR)
    await advance(UNTIL_GIVEN_UP - 1)
    expect(shownNames()).toEqual(['상품 1'])

    await advance(1)
    expect(listRequests()).toHaveLength(5)
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(productLinks()).toHaveLength(0)
    expect(screen.queryByText('상품 1개')).toBeNull()
  })
})

describe('계약 밖의 응답', () => {
  it.each<[string, Answer]>([
    ['값이 어긋난 상품이 하나 섞임', productListAnswer([summaryOf(1), { ...summaryOf(2), price: 0 }])],
    ['계약에 없는 code', fail(404, 'PRODUCT_NOT_FOUND')],
  ])('%s이면 다시 부르지 않고 상품 자리에 알리며 다른 조건으로 검색할 수 있다', async (_, answer) => {
    answerWith(LIST, answer)
    const app = await openApp('/')
    await advance(60_000)

    expect(listRequests()).toHaveLength(1)
    expect(console.error).toHaveBeenCalledTimes(1)
    expect(screen.getByText(OUTSIDE_CONTRACT)).toBeTruthy()
    expect(screen.queryByRole('link', { name: '상품 목록 처음으로' })).toBeNull()
    expect(productLinks()).toHaveLength(0)
    expectControls()

    answerByConditions()
    await searchFor('셔츠')
    expect(addressOf(app)).toBe('/?keyword=셔츠')
    expect(shownNames()).toEqual([nameOf({ keyword: '셔츠' })])
  })

  it('조건이 있는 주소면 첫 목록으로 갈 수 있다', async () => {
    answerWith(LIST, fail(403, 'FORBIDDEN'), productListAnswer([summaryOf(1)]))
    const app = await openApp('/?page=2')
    expect(screen.getByText(OUTSIDE_CONTRACT)).toBeTruthy()

    await press(link('상품 목록 처음으로'))
    expect(addressOf(app)).toBe('/')
    expect(shownNames()).toEqual(['상품 1'])
  })
})
