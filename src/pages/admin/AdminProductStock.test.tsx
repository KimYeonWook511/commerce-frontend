import { act, screen, within } from '@testing-library/react'
import { focusManager, notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminStockHistory } from '../../api/admin/stocks'
import {
  GET_ADMIN_PRODUCT,
  UPDATE_ADMIN_PRODUCT,
  adminProductErrorAnswer,
  adminProductOf,
  adminProductRequests,
  runAdminProductServer,
  setStockQuantity,
} from '../../test/adminProducts'
import {
  GET_ADMIN_STOCK,
  GET_ADMIN_STOCK_HISTORIES,
  adminStockAnswer,
  changeStockInServer,
  delayAnswer,
  historiesAnswerInServer,
  runAdminStockServer,
  stockAnswerInServer,
} from '../../test/adminStocks'
import { advance, button, fill, loggedText, openApp, press, refresh, screenOf, valueOf } from '../../test/app'
import { NO_ANSWER, answerWith, handleWith, sentRequests, type Answer } from '../../test/authServer'
import { runCartServer } from '../../test/cart'
import { historyOf } from '../../test/history'
import { answerAsMember, signIn, signOut } from '../../test/member'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN = 'admin@example.com'
const LIST = '/admin/products'
const PRODUCT_ID = 3
const DETAIL = `${LIST}/${PRODUCT_ID}`
const PRODUCT = adminProductOf(PRODUCT_ID)
const SOLD_OUT = '품절로 보임'
const NOT_FOUND = '삭제됐거나 없는 상품입니다.'
const NO_PERMISSION = '권한이 없습니다'
const STOCK_FAILED = '재고를 불러오지 못했습니다.'
const HISTORIES_FAILED = '재고 변경 이력을 불러오지 못했습니다.'
const RELOAD = '다시 불러오기'
const SERVER_ERROR = adminProductErrorAnswer('INTERNAL_ERROR')
const NEW_CODE = adminProductErrorAnswer('SOMETHING_NEW', { memo: '받은 값' })
/** 처음 보낸 뒤 3번 다시 부를 때까지 */
const UNTIL_GIVEN_UP = 9_000

const stockRequests = () => adminProductRequests(GET_ADMIN_STOCK)
const historyRequests = () => adminProductRequests(GET_ADMIN_STOCK_HISTORIES)
const sentPages = () => historyRequests().map(({ url }) => new URL(url, 'http://localhost').searchParams.get('page'))

const hasText = (text: string) => screen.queryByText(text) !== null
const stockArea = () => screen.getByRole('region', { name: '재고' })
const historyArea = () => within(stockArea()).getByRole('region', { name: '재고 변경 이력' })
const quantity = () => within(stockArea()).queryByText(/^지금 재고 /)?.textContent
const historyCount = () => within(historyArea()).queryByText(/^전체 /)?.textContent
const lines = () => within(historyArea()).queryAllByRole('listitem')
const lineTexts = () =>
  lines().map((line) => [...line.querySelectorAll('span, p')].map(({ textContent }) => textContent))
/** 줄마다 바뀐 뒤 재고 수량 */
const stocksInLines = () => lines().map((line) => within(line).getByText(/^재고 /).textContent)
const pageButtons = () =>
  within(within(historyArea()).getByRole('navigation', { name: '이력 페이지 이동' })).getAllByRole('button')
const currentPage = () => pageButtons().find((element) => element.getAttribute('aria-current') === 'page')?.textContent
const isStockLoading = () => screen.queryByRole('status', { name: '재고 불러오는 중' }) !== null
const isHistoryLoading = () => screen.queryByRole('status', { name: '재고 변경 이력 불러오는 중' }) !== null
const isSoldOutInStock = () => within(stockArea()).queryByText(SOLD_OUT) !== null
const isSoldOutInTitle = () =>
  within(screen.getByRole('heading', { level: 1 }).parentElement!).queryByText(SOLD_OUT) !== null

const comeBackToTab = async () => {
  act(() => focusManager.setFocused(false))
  act(() => focusManager.setFocused(true))
  await advance(0)
}

/** 입고가 하나씩 `count`번 일어난다. */
const stockInTimes = (count: number) => {
  for (let index = 0; index < count; index += 1) changeStockInServer(PRODUCT_ID, 'INBOUND', 1)
}

const pad = (value: number) => String(value).padStart(2, '0')
const localTimeOf = (time: string) => {
  const local = new Date(time)
  return (
    [local.getFullYear(), pad(local.getMonth() + 1), pad(local.getDate())].join('.') +
    ` ${pad(local.getHours())}:${pad(local.getMinutes())}`
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  runCartServer()
  runAdminProductServer(PRODUCT)
  runAdminStockServer()
  setStockQuantity(PRODUCT_ID, 7)
  signIn(ADMIN, 'ROLE_ADMIN')
  answerAsMember()
})

afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('재고 수량', () => {
  it.each([
    [7, '지금 재고 7개', false],
    [0, '지금 재고 0개', true],
    [1_000_000, '지금 재고 1,000,000개', false],
  ])('재고가 %i이면 그대로 보이고, 품절로 보일 때만 그렇다고 알린다', async (stockQuantity, text, soldOut) => {
    setStockQuantity(PRODUCT_ID, stockQuantity)
    await openApp(DETAIL)

    expect(quantity()).toBe(text)
    expect(isSoldOutInStock()).toBe(soldOut)
    expect(isStockLoading()).toBe(false)
  })

  it('재고가 있어도 서버가 품절로 보인다고 답하면 재고 영역에 보인다', async () => {
    runAdminProductServer({ ...PRODUCT, status: 'SOLD_OUT' })
    await openApp(DETAIL)

    expect(quantity()).toBe('지금 재고 5개')
    expect(isSoldOutInStock()).toBe(true)
    expect(isSoldOutInTitle()).toBe(false)
  })

  it('판매 중지 상품의 재고도 보인다', async () => {
    runAdminProductServer({ ...PRODUCT, status: 'STOPPED' })
    await openApp(DETAIL)

    expect(quantity()).toBe('지금 재고 5개')
  })

  it('받기 전에는 스피너를 보이고, 상품 정보와 이력은 기다리지 않는다', async () => {
    const release = delayAnswer(GET_ADMIN_STOCK, stockAnswerInServer)
    await openApp(DETAIL)

    expect(isStockLoading()).toBe(true)
    expect(quantity()).toBeUndefined()
    expect(valueOf('상품 이름')).toBe('상품 3')
    expect(hasText('재고 변경 이력이 없습니다.')).toBe(true)

    release()
    await advance(0)
    expect(isStockLoading()).toBe(false)
    expect(quantity()).toBe('지금 재고 7개')
  })
})

describe('재고 변경 이력', () => {
  it('운영자와 주문의 변경이 최신순으로 사유, 수량, 바뀐 뒤 재고, 때, 바꾼 쪽과 함께 보인다', async () => {
    setStockQuantity(PRODUCT_ID, 0)
    vi.setSystemTime('2026-11-18T01:05:00Z')
    changeStockInServer(PRODUCT_ID, 'INBOUND', 10)
    changeStockInServer(PRODUCT_ID, 'ORDER_CREATED', -2, { orderId: 101 })
    changeStockInServer(PRODUCT_ID, 'ORDER_EXPIRED', 2, { orderId: 101 })
    changeStockInServer(PRODUCT_ID, 'ORDER_CREATED', -3, { orderId: 102 })
    changeStockInServer(PRODUCT_ID, 'ORDER_ABANDONED', 3, { orderId: 102 })
    changeStockInServer(PRODUCT_ID, 'ORDER_CREATED', -1, { orderId: 103 })
    changeStockInServer(PRODUCT_ID, 'ORDER_CANCELED', 1, { orderId: 103 })
    await openApp(DETAIL)

    const time = localTimeOf('2026-11-18T01:05:00Z')
    expect(lineTexts()).toEqual([
      ['주문 취소', '+1', '재고 10개', time, '주문 103'],
      ['주문 생성', '-1', '재고 9개', time, '주문 103'],
      ['기존 주문 포기', '+3', '재고 10개', time, '주문 102'],
      ['주문 생성', '-3', '재고 7개', time, '주문 102'],
      ['주문 만료', '+2', '재고 10개', time, '주문 101'],
      ['주문 생성', '-2', '재고 8개', time, '주문 101'],
      ['입고', '+10', '재고 10개', time, '김운영(회원 1)'],
    ])
    expect(historyCount()).toBe('전체 7건')
  })

  it('폐기와 조정도 보이고, 메모는 있을 때만 보인다', async () => {
    changeStockInServer(PRODUCT_ID, 'DISPOSAL', -4, { memo: '박스 파손' })
    changeStockInServer(PRODUCT_ID, 'ADJUSTMENT', 1_000)
    await openApp(DETAIL)

    const texts = lineTexts()
    expect(texts.map(([reason, changed]) => [reason, changed])).toEqual([
      ['조정', '+1,000'],
      ['폐기', '-4'],
    ])
    expect(texts[0]).toHaveLength(5)
    expect(texts[1].at(-1)).toBe('박스 파손')
  })

  it('바뀐 때의 순서와 달라도 받은 순서대로 보인다', async () => {
    const lineOf = (stockQuantity: number, changedAt: string): AdminStockHistory => ({
      changedAt,
      changeQuantity: 1,
      stockQuantity,
      reason: 'INBOUND',
      memo: null,
      operator: { memberId: 1, username: '김운영' },
      orderId: null,
    })
    const histories = [
      lineOf(8, '2026-11-18T10:05:00+09:00'),
      lineOf(30, '2026-11-18T10:07:00+09:00'),
      lineOf(6, '2026-11-18T10:05:00+09:00'),
    ]
    handleWith(GET_ADMIN_STOCK_HISTORIES, async () => adminStockAnswer({ totalCount: 3, totalPages: 1, histories }))
    await openApp(DETAIL)

    expect(stocksInLines()).toEqual(['재고 8개', '재고 30개', '재고 6개'])
  })

  it('이력이 없으면 없다고 보이고 페이지 이동이 없다', async () => {
    await openApp(DETAIL)

    expect(hasText('재고 변경 이력이 없습니다.')).toBe(true)
    expect(historyCount()).toBe('전체 0건')
    expect(screen.queryByRole('navigation', { name: '이력 페이지 이동' })).toBeNull()
  })

  it('45줄이면 세 페이지로 넘겨 보고, 넘기는 동안 앞 페이지의 줄과 스피너가 보인다', async () => {
    setStockQuantity(PRODUCT_ID, 0)
    stockInTimes(45)
    await openApp(DETAIL)
    expect(historyCount()).toBe('전체 45건')
    expect(lines()).toHaveLength(20)
    expect(stocksInLines()[0]).toBe('재고 45개')
    expect(pageButtons().map(({ textContent }) => textContent)).toEqual(['1', '2', '3', '다음'])
    expect(currentPage()).toBe('1')

    const release = delayAnswer(GET_ADMIN_STOCK_HISTORIES, historiesAnswerInServer)
    await press(button('다음'))
    expect(currentPage()).toBe('2')
    expect(stocksInLines()[0]).toBe('재고 45개')
    expect(isHistoryLoading()).toBe(true)
    release()
    await advance(0)
    expect(stocksInLines()).toHaveLength(20)
    expect(stocksInLines()[0]).toBe('재고 25개')
    expect(isHistoryLoading()).toBe(false)

    await press(button('3'))
    expect(stocksInLines()).toEqual(['재고 5개', '재고 4개', '재고 3개', '재고 2개', '재고 1개'])
    expect(pageButtons().map(({ textContent }) => textContent)).toEqual(['이전', '1', '2', '3'])
    await press(button('이전'))
    expect(currentPage()).toBe('2')
    expect(sentPages()).toEqual(['1', '2', '3', '2'])
    expect(stockRequests()).toHaveLength(1)
  })

  it('페이지를 넘겨도 주소, 방문 기록, 상품 정보에 적던 값이 그대로고, 새로고침하면 1페이지가 보인다', async () => {
    stockInTimes(21)
    const app = await openApp(LIST, { pathname: DETAIL, state: { listSearch: '?page=2' } })
    const before = screenOf(app)
    const visited = historyOf(app.router).length
    fill({ '상품 이름': '적던 이름' })
    await press(button('2'))

    expect(lines()).toHaveLength(1)
    expect(screenOf(app)).toEqual(before)
    expect(historyOf(app.router)).toHaveLength(visited)
    expect(valueOf('상품 이름')).toBe('적던 이름')

    await refresh(app)
    expect(currentPage()).toBe('1')
    expect(lines()).toHaveLength(20)
  })
})

describe('상품 저장과 품절로 보임', () => {
  const save = () => press(button('저장'))

  it('저장에 성공하면 재고와 이력을 새로 조회한다', async () => {
    await openApp(DETAIL)
    changeStockInServer(PRODUCT_ID, 'ORDER_CREATED', -2, { orderId: 101 })
    await save()

    expect(stockRequests()).toHaveLength(2)
    expect(quantity()).toBe('지금 재고 5개')
    expect(lines()).toHaveLength(1)
  })

  it('저장에 실패하면 새로 조회하지 않는다', async () => {
    answerWith(UPDATE_ADMIN_PRODUCT, adminProductErrorAnswer('INVALID_REQUEST', { price: '1원부터입니다' }))
    await openApp(DETAIL)
    await save()

    expect(stockRequests()).toHaveLength(1)
  })

  it('저장한 뒤 재고를 받기 전에는 제목 옆이 저장한 응답을, 재고 영역이 앞서 받은 재고를 따른다', async () => {
    runAdminProductServer({ ...PRODUCT, status: 'SOLD_OUT' })
    await openApp(DETAIL)
    await advance(1_000)
    const release = delayAnswer(GET_ADMIN_STOCK, stockAnswerInServer)
    fill({ '판매 상태': 'ON_SALE' })
    await save()

    expect(isSoldOutInTitle()).toBe(false)
    expect(isSoldOutInStock()).toBe(true)
    expect(isStockLoading()).toBe(true)

    release()
    await advance(0)
    expect(isSoldOutInTitle()).toBe(false)
    expect(isSoldOutInStock()).toBe(false)
  })

  it('저장하기 전에 나간 재고 조회가 늦게 답해도 저장한 뒤 조회한 재고가 보인다', async () => {
    runAdminProductServer({ ...PRODUCT, status: 'SOLD_OUT' })
    await openApp(DETAIL)
    const release = delayAnswer(GET_ADMIN_STOCK, stockAnswerInServer)
    await comeBackToTab()
    fill({ '판매 상태': 'ON_SALE' })
    await save()
    release()
    await advance(0)

    expect(stockRequests()).toHaveLength(3)
    expect(isSoldOutInTitle()).toBe(false)
    expect(isSoldOutInStock()).toBe(false)
  })

  it('재고를 나중에 받았으면 제목 옆도 재고를 따른다', async () => {
    await openApp(DETAIL)
    expect(isSoldOutInTitle()).toBe(false)
    await advance(1_000)
    setStockQuantity(PRODUCT_ID, 0)
    await comeBackToTab()

    expect(isSoldOutInTitle()).toBe(true)
    expect(isSoldOutInStock()).toBe(true)
  })
})

const QUERIES = {
  재고: { target: GET_ADMIN_STOCK, other: GET_ADMIN_STOCK_HISTORIES, message: STOCK_FAILED },
  이력: { target: GET_ADMIN_STOCK_HISTORIES, other: GET_ADMIN_STOCK, message: HISTORIES_FAILED },
}
const QUERY_NAMES = Object.keys(QUERIES) as (keyof typeof QUERIES)[]

describe.each(QUERY_NAMES)('%s를 불러오지 못함', (name) => {
  const { target, other, message } = QUERIES[name]
  const otherMessage = message === STOCK_FAILED ? HISTORIES_FAILED : STOCK_FAILED
  const requests = () => adminProductRequests(target)

  it('서버 오류면 3초 간격으로 3번 다시 부른 뒤 그 자리에만 알리고, 상품 정보는 고쳐 저장할 수 있다', async () => {
    handleWith(target, async () => SERVER_ERROR)
    await openApp(DETAIL)
    fill({ '상품 이름': '새 이름' })
    await advance(UNTIL_GIVEN_UP - 1)
    expect(requests()).toHaveLength(3)
    expect(hasText(message)).toBe(false)

    await advance(1)
    expect(requests()).toHaveLength(4)
    expect(hasText(message)).toBe(true)
    expect(hasText(otherMessage)).toBe(false)
    expect(adminProductRequests(other)).toHaveLength(1)
    await press(button('저장'))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('새 이름')
  })

  it('답이 없어도 3번 다시 부른 뒤 알린다', async () => {
    handleWith(target, async () => NO_ANSWER)
    await openApp(DETAIL)
    await advance(49_000)

    expect(requests()).toHaveLength(4)
    expect(hasText(message)).toBe(true)
  })

  it('다시 불러오기를 누르면 새로 조회해 보인다', async () => {
    stockInTimes(1)
    answerWith(target, NEW_CODE)
    await openApp(DETAIL)
    expect(hasText(message)).toBe(true)
    await press(button(RELOAD))

    expect(requests()).toHaveLength(2)
    expect(hasText(message)).toBe(false)
    expect(quantity()).toBe('지금 재고 8개')
    expect(lines()).toHaveLength(1)
  })

  it.each<[string, Answer]>([
    ['모양이 어긋난 응답', adminStockAnswer({ stockQuantity: '받은 값', totalCount: '받은 값' })],
    ['계약에 없는 code', NEW_CODE],
  ])('%s이면 다시 부르지 않고 그 자리에 알리며, console에 토큰과 받은 값 없이 남긴다', async (_, answer) => {
    handleWith(target, async () => answer)
    await openApp(DETAIL)
    await advance(60_000)

    expect(requests()).toHaveLength(1)
    expect(hasText(message)).toBe(true)
    expect(valueOf('상품 이름')).toBe('상품 3')
    const logged = vi.mocked(console.error).mock.calls
    expect(logged).toHaveLength(1)
    expect(loggedText(logged)).not.toMatch(/test-access-token|받은 값|SOMETHING_NEW/)
  })
})

describe('받은 뒤의 조회가 실패함', () => {
  it('재고의 옛 수량 대신 알리고, 다시 불러오는 동안에는 스피너만 보인다', async () => {
    await openApp(DETAIL)
    fill({ '상품 이름': '적던 이름' })
    answerWith(GET_ADMIN_STOCK, NEW_CODE)
    await comeBackToTab()
    expect(hasText(STOCK_FAILED)).toBe(true)
    expect(quantity()).toBeUndefined()

    const release = delayAnswer(GET_ADMIN_STOCK, stockAnswerInServer)
    await press(button(RELOAD))
    expect(isStockLoading()).toBe(true)
    expect(quantity()).toBeUndefined()
    expect(isSoldOutInStock()).toBe(false)
    expect(hasText(STOCK_FAILED)).toBe(false)

    release()
    await advance(0)
    expect(quantity()).toBe('지금 재고 7개')
    expect(valueOf('상품 이름')).toBe('적던 이름')
  })

  const expectOnlySpinnerInHistory = () => {
    expect(isHistoryLoading()).toBe(true)
    expect(lines()).toEqual([])
    expect(historyCount()).toBeUndefined()
    expect(hasText(HISTORIES_FAILED)).toBe(false)
  }

  it('보던 이력의 옛 줄과 전체 이력 수 대신 알리고, 다시 불러오는 동안에는 스피너만 보인다', async () => {
    stockInTimes(1)
    await openApp(DETAIL)
    answerWith(GET_ADMIN_STOCK_HISTORIES, NEW_CODE)
    await comeBackToTab()
    expect(hasText(HISTORIES_FAILED)).toBe(true)
    expect(lines()).toEqual([])
    expect(historyCount()).toBeUndefined()

    const release = delayAnswer(GET_ADMIN_STOCK_HISTORIES, historiesAnswerInServer)
    await press(button(RELOAD))
    expectOnlySpinnerInHistory()

    release()
    await advance(0)
    expect(lines()).toHaveLength(1)
  })

  it('한 번도 받지 못한 이력 페이지를 다시 불러오는 동안에도 앞 페이지의 줄이 보이지 않는다', async () => {
    stockInTimes(21)
    await openApp(DETAIL)
    answerWith(GET_ADMIN_STOCK_HISTORIES, NEW_CODE)
    await press(button('2'))
    expect(hasText(HISTORIES_FAILED)).toBe(true)
    expect(lines()).toEqual([])

    const release = delayAnswer(GET_ADMIN_STOCK_HISTORIES, historiesAnswerInServer)
    await press(button(RELOAD))
    expectOnlySpinnerInHistory()

    release()
    await advance(0)
    expect(sentPages()).toEqual(['1', '2', '2'])
    expect(currentPage()).toBe('2')
    expect(lines()).toHaveLength(1)
  })
})

it('탭으로 돌아오면 재고와 보던 이력을 새로 조회하고, 그동안 앞서 받은 값과 스피너가 보이며 적던 값은 남는다', async () => {
  await openApp(DETAIL)
  fill({ '상품 이름': '적던 이름' })
  changeStockInServer(PRODUCT_ID, 'ORDER_CREATED', -2, { orderId: 101 })
  const releases = [
    delayAnswer(GET_ADMIN_STOCK, stockAnswerInServer),
    delayAnswer(GET_ADMIN_STOCK_HISTORIES, historiesAnswerInServer),
  ]
  await comeBackToTab()
  expect(quantity()).toBe('지금 재고 7개')
  expect(historyCount()).toBe('전체 0건')
  expect([isStockLoading(), isHistoryLoading()]).toEqual([true, true])

  for (const release of releases) release()
  await advance(0)
  expect(quantity()).toBe('지금 재고 5개')
  expect(historyCount()).toBe('전체 1건')
  expect([isStockLoading(), isHistoryLoading()]).toEqual([false, false])
  expect(adminProductRequests(GET_ADMIN_PRODUCT)).toHaveLength(1)
  expect(valueOf('상품 이름')).toBe('적던 이름')
})

describe('화면 전체가 바뀜', () => {
  const sentToStock = () => sentRequests().filter(({ url }) => url.includes('/stock'))

  it('로그인하지 않았으면 로그인 화면이 보이고 재고 요청을 보내지 않는다', async () => {
    signOut()
    const app = await openApp(DETAIL)

    expect(screenOf(app).pathname).toBe('/login')
    expect(sentToStock()).toEqual([])
  })

  it('운영자가 아니면 권한이 없다고 보이고 재고 요청을 보내지 않는다', async () => {
    signIn('buyer@example.com')
    await openApp(DETAIL)

    expect(hasText(NO_PERMISSION)).toBe(true)
    expect(sentToStock()).toEqual([])
  })

  describe.each(QUERY_NAMES)('%s 조회', (name) => {
    const { target } = QUERIES[name]

    it.each([
      ['FORBIDDEN', NO_PERMISSION],
      ['PRODUCT_NOT_FOUND', NOT_FOUND],
    ])('%s를 받으면 다시 부르지 않고 알리며, 탭에 다녀오는 동안에도 상품이 다시 보이지 않는다', async (code, message) => {
      handleWith(target, async () => adminProductErrorAnswer(code))
      await openApp(DETAIL)
      await advance(60_000)
      expect(adminProductRequests(target)).toHaveLength(1)
      expect(hasText(message)).toBe(true)
      expect(screen.queryByRole('button', { name: '저장' })).toBeNull()

      const release = delayAnswer(target, async () => adminProductErrorAnswer(code))
      await comeBackToTab()
      expect(hasText(message)).toBe(true)
      release()
      await advance(0)
      expect(hasText(message)).toBe(true)
    })
  })

  it('보는 사이 삭제된 상품이면 알리고 보던 목록으로 갈 수 있다', async () => {
    const app = await openApp({ pathname: DETAIL, state: { listSearch: '?sort=PRICE_ASC' } })
    runAdminProductServer()
    await comeBackToTab()

    expect(hasText(NOT_FOUND)).toBe(true)
    await press(screen.getByRole('link', { name: '← 목록으로' }))
    expect(screenOf(app)).toMatchObject({ pathname: LIST, search: '?sort=PRICE_ASC' })
  })
})

it('없어진 재고 관리 주소를 열면 운영자에게도 없는 페이지라고 보인다', async () => {
  await openApp('/admin/stocks')

  expect(hasText('페이지를 찾을 수 없습니다')).toBe(true)
})
