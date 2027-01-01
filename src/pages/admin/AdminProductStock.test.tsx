import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager } from '@tanstack/react-query'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminStockHistory } from '../../api/admin/stocks'
import {
  DELETE_ADMIN_PRODUCT,
  GET_ADMIN_PRODUCT,
  UPDATE_ADMIN_PRODUCT,
  adminProductErrorAnswer,
  adminProductOf,
  adminProductRequests,
  deleteInServer,
  runAdminProductServer,
  setStockQuantity,
  updateInServer,
} from '../../test/adminProducts'
import {
  DECREASE_ADMIN_STOCK,
  GET_ADMIN_STOCK,
  GET_ADMIN_STOCK_HISTORIES,
  INCREASE_ADMIN_STOCK,
  adminStockAnswer,
  changeAnswerInServer,
  changeStockInServer,
  delayAnswer,
  hideChangeResult,
  historiesAnswerInServer,
  runAdminStockServer,
  stockAnswerInServer,
} from '../../test/adminStocks'
import { advance, button, fill, loggedText, openApp, press, reasonOf, refresh, screenOf, valueOf } from '../../test/app'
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

type Direction = '늘리기' | '줄이기'

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const choose = (direction: Direction) => fireEvent.click(field(direction))
/** 확인 창이 닫혀 있을 때 찾는 폼의 버튼 */
const changeButton = () => within(stockArea()).getByRole<HTMLButtonElement>('button', { name: /^(늘리기|줄이기)$/ })
const stockDialog = () => screen.queryByRole<HTMLDialogElement>('dialog', { name: /^재고를 (늘릴|줄일)까요\?$/ })
const inStockDialog = (name: string) => within(stockDialog()!).getByRole('button', { name })
const confirmChange = () => press(within(stockDialog()!).getByRole('button', { name: /^(늘리기|줄이기)$/ }))
const openDialog = () => press(changeButton())
/** 지금 칸에 적힌 것을 확인 창까지 확인해 보낸다. */
const sendTyped = async () => {
  await openDialog()
  await confirmChange()
}

/** 사유와 메모는 준 것만 적는다. */
const send = async (direction: Direction, quantityText: string, rest: { 사유?: string; '메모(선택)'?: string } = {}) => {
  choose(direction)
  fill({ '변경 수량': quantityText, ...rest })
  await sendTyped()
}

const stockFields = () => ({
  direction: field('늘리기').checked ? '늘리기' : '줄이기',
  reason: valueOf('사유'),
  quantity: valueOf('변경 수량'),
  memo: valueOf('메모(선택)'),
})
const increases = () => adminProductRequests(INCREASE_ADMIN_STOCK)
const decreases = () => adminProductRequests(DECREASE_ADMIN_STOCK)
const changes = () => [...increases(), ...decreases()]
const bodiesOf = (requests: { body: unknown }[]) => requests.map(({ body }) => body)
const keysOf = (requests: { headers: Record<string, unknown> }[]) =>
  requests.map(({ headers }) => headers['idempotency-key'])
const notices = () => within(stockArea()).queryAllByRole('alert').map(({ textContent }) => textContent)
const toasts = () =>
  [toast.success, toast.warning, toast.error].flatMap((show) => vi.mocked(show).mock.calls.map(([message]) => message))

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
  for (const show of [toast.success, toast.warning, toast.error]) vi.mocked(show).mockReset()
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

describe('재고 늘리기와 줄이기', () => {
  it('입고로 늘리면 새로 조회한 재고와 새 이력 줄이 보이고, 바꿨다고 알리며 변경 수량과 메모를 비운다', async () => {
    setStockQuantity(PRODUCT_ID, 5)
    const app = await openApp(DETAIL)
    const before = screenOf(app)
    await send('늘리기', ' 10 ', { '메모(선택)': '  추가 입고 ' })

    expect(bodiesOf(increases())).toEqual([{ reason: 'INBOUND', quantity: 10, memo: '추가 입고' }])
    expect(quantity()).toBe('지금 재고 15개')
    expect(lineTexts()[0]).toEqual(expect.arrayContaining(['입고', '+10', '재고 15개', '추가 입고']))
    expect(toasts()).toEqual(['재고를 10개 늘렸습니다.'])
    expect(notices()).toEqual([])
    expect(stockFields()).toEqual({ direction: '늘리기', reason: 'INBOUND', quantity: '', memo: '' })
    expect(screenOf(app)).toEqual(before)
  })

  it('폐기로 모두 줄이면 0개와 품절로 보인다는 것이 보이고 판매 상태는 그대로다', async () => {
    await openApp(DETAIL)
    await send('줄이기', '7')

    expect(bodiesOf(decreases())).toEqual([{ reason: 'DISPOSAL', quantity: 7 }])
    expect(quantity()).toBe('지금 재고 0개')
    expect([isSoldOutInTitle(), isSoldOutInStock()]).toEqual([true, true])
    expect(valueOf('판매 상태')).toBe('ON_SALE')
    expect(lineTexts()[0].slice(0, 3)).toEqual(['폐기', '-7', '재고 0개'])
    expect(toasts()).toEqual(['재고를 7개 줄였습니다.'])
    expect(stockFields()).toEqual({ direction: '줄이기', reason: 'DISPOSAL', quantity: '', memo: '' })
  })

  it.each<[Direction, string, string]>([
    ['늘리기', '+3', '재고 10개'],
    ['줄이기', '-3', '재고 4개'],
  ])('조정으로도 %s를 한다', async (direction, changed, left) => {
    await openApp(DETAIL)
    await send(direction, '3', { 사유: 'ADJUSTMENT' })

    expect(bodiesOf(changes())).toEqual([{ reason: 'ADJUSTMENT', quantity: 3 }])
    expect(lineTexts()[0].slice(0, 3)).toEqual(['조정', changed, left])
  })

  it('늘리기면 입고와 조정을, 줄이기면 폐기와 조정을 고를 수 있고, 바꾸면 앞의 것이 골라진다', async () => {
    await openApp(DETAIL)
    const options = () => [...screen.getByLabelText<HTMLSelectElement>('사유').options].map(({ text }) => text)
    expect(stockFields()).toMatchObject({ direction: '늘리기', reason: 'INBOUND' })
    expect(options()).toEqual(['입고', '조정'])

    fill({ 사유: 'ADJUSTMENT' })
    choose('줄이기')
    expect(stockFields()).toMatchObject({ direction: '줄이기', reason: 'DISPOSAL' })
    expect(options()).toEqual(['폐기', '조정'])
    expect(changeButton().textContent).toBe('줄이기')

    fill({ 사유: 'ADJUSTMENT' })
    choose('늘리기')
    expect(stockFields()).toMatchObject({ direction: '늘리기', reason: 'INBOUND' })
    expect(options()).toEqual(['입고', '조정'])
    expect(changeButton().textContent).toBe('늘리기')

    fill({ '변경 수량': '1' })
    await sendTyped()
    expect(bodiesOf(changes())).toEqual([{ reason: 'INBOUND', quantity: 1 }])
  })

  it('공백뿐인 메모는 싣지 않고 확인 창에도 보이지 않는다', async () => {
    await openApp(DETAIL)
    fill({ '변경 수량': '1', '메모(선택)': '   ' })
    await openDialog()
    expect(within(stockDialog()!).queryByText('메모')).toBeNull()
    await confirmChange()

    expect(bodiesOf(increases())).toEqual([{ reason: 'INBOUND', quantity: 1 }])
    expect(valueOf('메모(선택)')).toBe('')
  })

  it('판매 중지 상품의 재고도 늘리고 줄인다', async () => {
    runAdminProductServer({ ...PRODUCT, status: 'STOPPED' })
    await openApp(DETAIL)
    await send('늘리기', '10')
    expect(quantity()).toBe('지금 재고 15개')
    await send('줄이기', '4')
    expect(quantity()).toBe('지금 재고 11개')
    expect(valueOf('판매 상태')).toBe('STOPPED')
  })

  it('입고하면 두 곳의 품절로 보임이 사라지고, 다시 0이 되면 나타난다', async () => {
    setStockQuantity(PRODUCT_ID, 0)
    await openApp(DETAIL)
    expect([isSoldOutInTitle(), isSoldOutInStock()]).toEqual([true, true])
    await send('늘리기', '5')
    expect([isSoldOutInTitle(), isSoldOutInStock()]).toEqual([false, false])
    await send('줄이기', '5')
    expect([isSoldOutInTitle(), isSoldOutInStock()]).toEqual([true, true])
  })

  it('이력의 다른 페이지를 보고 있었어도 1페이지의 새 줄과 바뀐 재고가 보인다', async () => {
    stockInTimes(41)
    await openApp(DETAIL)
    await press(button('3'))
    expect(currentPage()).toBe('3')
    await send('늘리기', '10')

    expect(currentPage()).toBe('1')
    expect(lineTexts()[0].slice(0, 3)).toEqual(['입고', '+10', '재고 58개'])
    expect(historyCount()).toBe('전체 42건')
    expect(quantity()).toBe('지금 재고 58개')
    expect(toasts()).toEqual(['재고를 10개 늘렸습니다.'])
  })

  it('응답에 실린 수량이 아니라 새로 조회한 재고를 보인다', async () => {
    answerWith(INCREASE_ADMIN_STOCK, adminStockAnswer({ stockQuantity: 999 }))
    await openApp(DETAIL)
    await send('늘리기', '10')

    expect(quantity()).toBe('지금 재고 7개')
  })

  it('먼저 나간 재고와 이력의 조회가 늦게 옛 값으로 답해도 새 값이 보인다', async () => {
    await openApp(DETAIL)
    const releases = [
      delayAnswer(GET_ADMIN_STOCK, stockAnswerInServer),
      delayAnswer(GET_ADMIN_STOCK_HISTORIES, historiesAnswerInServer),
    ]
    await comeBackToTab()
    await send('늘리기', '10')
    for (const release of releases) release()
    await advance(0)

    expect(quantity()).toBe('지금 재고 17개')
    expect(stocksInLines()).toEqual(['재고 17개'])
  })

  it('로그인 필요 응답을 받으면 로그인을 이어 가 같은 재고 멱등 키로 한 번만 다시 보낸다', async () => {
    answerWith(INCREASE_ADMIN_STOCK, adminProductErrorAnswer('UNAUTHORIZED'))
    await openApp(DETAIL)
    await send('늘리기', '10')

    expect(increases()).toHaveLength(2)
    expect(new Set(keysOf(increases())).size).toBe(1)
    expect(quantity()).toBe('지금 재고 17개')
    expect(toasts()).toEqual(['재고를 10개 늘렸습니다.'])
  })
})

describe('재고 변경의 확인 창', () => {
  it('상품 이름, 사유, 변경 수량, 메모를 보이고, 확인해야 그 내용으로 한 번 보낸다', async () => {
    await openApp(DETAIL)
    fill({ '변경 수량': '1000', '메모(선택)': ' 추가 입고 ' })
    await openDialog()

    expect(within(stockDialog()!).getByRole('heading').textContent).toBe('재고를 늘릴까요?')
    expect(within(stockDialog()!).getByText('상품 3')).toBeTruthy()
    const rows = [...stockDialog()!.querySelectorAll('dl > div')].map(({ children }) =>
      [...children].map(({ textContent }) => textContent),
    )
    expect(rows).toEqual([
      ['사유', '입고'],
      ['변경 수량', '1,000개'],
      ['메모', '추가 입고'],
    ])
    expect(changes()).toEqual([])

    await confirmChange()
    expect(stockDialog()).toBeNull()
    expect(bodiesOf(changes())).toEqual([{ reason: 'INBOUND', quantity: 1_000, memo: '추가 입고' }])
  })

  it('줄일 때는 줄일지 묻는다', async () => {
    await openApp(DETAIL)
    choose('줄이기')
    fill({ '변경 수량': '4' })
    await openDialog()

    expect(within(stockDialog()!).getByRole('heading').textContent).toBe('재고를 줄일까요?')
    expect(inStockDialog('줄이기')).toBeTruthy()
  })

  it.each([
    ['취소를 누르면', () => press(inStockDialog('취소'))],
    [
      'Esc로 닫으면',
      async () => {
        stockDialog()!.close()
        await advance(0)
      },
    ],
  ])('%s 보내지 않고 적던 값이 남는다', async (_, close) => {
    await openApp(DETAIL)
    choose('줄이기')
    fill({ 사유: 'ADJUSTMENT', '변경 수량': '4', '메모(선택)': '박스 파손' })
    await openDialog()
    await close()

    expect(stockDialog()).toBeNull()
    expect(changes()).toEqual([])
    expect(stockFields()).toEqual({ direction: '줄이기', reason: 'ADJUSTMENT', quantity: '4', memo: '박스 파손' })
  })

  it.each([
    ['', '변경 수량을 입력해 주세요'],
    ['  ', '변경 수량을 입력해 주세요'],
    ['1,000', '변경 수량은 숫자로만 입력해 주세요'],
    ['1.5', '변경 수량은 숫자로만 입력해 주세요'],
    ['-1', '변경 수량은 숫자로만 입력해 주세요'],
    ['１０', '변경 수량은 숫자로만 입력해 주세요'],
  ])('변경 수량이 %j면 열리지 않고 그 칸 아래에 이유를 보인다', async (value, reason) => {
    await openApp(DETAIL)
    fill({ '변경 수량': value })
    await openDialog()

    expect(stockDialog()).toBeNull()
    expect(changes()).toEqual([])
    expect(reasonOf('변경 수량')).toBe(reason)
    expect(valueOf('변경 수량')).toBe(value)
    expect(document.activeElement).toBe(field('변경 수량'))
  })
})

describe('재고 변경의 답을 기다리는 동안', () => {
  it('확인을 두 번 눌러도 한 번만 늘고, 같은 내용이면 버튼이 막힌다', async () => {
    const release = delayAnswer(INCREASE_ADMIN_STOCK, changeAnswerInServer, 'answer')
    await openApp(DETAIL)
    fill({ '변경 수량': '10' })
    await openDialog()
    const confirm = inStockDialog('늘리기')
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await advance(0)
    expect(changeButton().disabled).toBe(true)
    await press(changeButton())
    expect(stockDialog()).toBeNull()

    release()
    await advance(0)
    expect(increases()).toHaveLength(1)
    expect(quantity()).toBe('지금 재고 17개')
    expect(lines()).toHaveLength(1)
    expect(changeButton().disabled).toBe(false)
    expect(toasts()).toEqual(['재고를 10개 늘렸습니다.'])
  })

  it('10을 20으로 바꿔 누르면 서로 다른 재고 멱등 키로 나가 둘 다 반영된다', async () => {
    const releases = [
      delayAnswer(INCREASE_ADMIN_STOCK, changeAnswerInServer, 'answer'),
      delayAnswer(INCREASE_ADMIN_STOCK, changeAnswerInServer, 'answer'),
    ]
    await openApp(DETAIL)
    await send('늘리기', '10')
    await send('늘리기', '20')
    expect(bodiesOf(increases())).toEqual([
      { reason: 'INBOUND', quantity: 10 },
      { reason: 'INBOUND', quantity: 20 },
    ])
    expect(new Set(keysOf(increases())).size).toBe(2)
    expect(quantity()).toBe('지금 재고 7개')

    for (const release of releases) release()
    await advance(0)
    expect(increases()).toHaveLength(2)
    expect(quantity()).toBe('지금 재고 37개')
    expect(lines()).toHaveLength(2)
  })

  it('칸은 열려 있고, 내용을 바꾸면 버튼이 열리며 되돌리면 다시 막힌다', async () => {
    const release = delayAnswer(INCREASE_ADMIN_STOCK, changeAnswerInServer)
    await openApp(DETAIL)
    await send('늘리기', '10', { '메모(선택)': '추가 입고' })
    const fields = ['늘리기', '줄이기', '사유', '변경 수량', '메모(선택)'].map(field)
    expect(fields.map(({ disabled }) => disabled)).not.toContain(true)
    expect(changeButton().disabled).toBe(true)

    fill({ '변경 수량': '20' })
    expect(changeButton().disabled).toBe(false)
    fill({ '변경 수량': ' 010 ', '메모(선택)': ' 추가 입고 ' })
    expect(changeButton().disabled).toBe(true)
    fill({ '메모(선택)': '' })
    expect(changeButton().disabled).toBe(false)
    fill({ '메모(선택)': '추가 입고', 사유: 'ADJUSTMENT' })
    expect(changeButton().disabled).toBe(false)
    choose('줄이기')
    expect(changeButton().disabled).toBe(false)
    choose('늘리기')
    expect(changeButton().disabled).toBe(true)

    release()
    await advance(0)
    expect(changeButton().disabled).toBe(false)
  })

  it('그사이 칸을 바꿨으면 성공해도 비우지 않는다', async () => {
    const release = delayAnswer(INCREASE_ADMIN_STOCK, changeAnswerInServer)
    await openApp(DETAIL)
    await send('늘리기', '10', { '메모(선택)': '추가 입고' })
    fill({ '변경 수량': '20' })
    release()
    await advance(0)

    expect(quantity()).toBe('지금 재고 17개')
    expect(stockFields()).toMatchObject({ quantity: '20', memo: '추가 입고' })
  })
})

const QUANTITY_REASON = '1부터 10,000까지의 정수입니다'
const MEMO_REASON = '100자까지입니다'

describe('재고 변경이 거부됨', () => {
  it('값이 틀렸으면 칸마다 서버가 알려 준 이유를 보이고, 적은 값을 남기며 첫 틀린 칸으로 초점을 옮긴다', async () => {
    const memo = '가'.repeat(101)
    await openApp(DETAIL)
    await send('늘리기', '10001', { '메모(선택)': memo })

    expect([reasonOf('변경 수량'), reasonOf('메모(선택)')]).toEqual([QUANTITY_REASON, MEMO_REASON])
    expect(stockFields()).toMatchObject({ quantity: '10001', memo })
    expect(document.activeElement).toBe(field('변경 수량'))
    expect(notices()).toEqual([])
    expect(toasts()).toEqual([])
    expect(quantity()).toBe('지금 재고 7개')

    fill({ '변경 수량': '10', '메모(선택)': '추가 입고' })
    await sendTyped()
    expect([reasonOf('변경 수량'), reasonOf('메모(선택)')]).toEqual([undefined, undefined])
    expect(quantity()).toBe('지금 재고 17개')
  })

  it('메모만 틀렸으면 메모 칸으로 초점을 옮긴다', async () => {
    await openApp(DETAIL)
    await send('늘리기', '10', { '메모(선택)': '가'.repeat(101) })

    expect([reasonOf('변경 수량'), reasonOf('메모(선택)')]).toEqual([undefined, MEMO_REASON])
    expect(document.activeElement).toBe(field('메모(선택)'))
  })

  it.each(['Idempotency-Key', 'reason'])('%s가 틀렸으면 요청이 잘못됐다고 안내한다', async (name) => {
    answerWith(INCREASE_ADMIN_STOCK, adminProductErrorAnswer('INVALID_REQUEST', { [name]: '틀린 값입니다' }))
    await openApp(DETAIL)
    await send('늘리기', '10')

    expect(notices()).toEqual(['입고로 10개 늘리기: 요청이 잘못돼 재고를 바꾸지 못했습니다.'])
    expect(valueOf('변경 수량')).toBe('10')
  })

  it('답을 기다리는 동안 칸을 바꿨으면 지금 칸이 아니라 안내에 어느 변경이 왜 거부됐는지 보인다', async () => {
    const release = delayAnswer(DECREASE_ADMIN_STOCK, changeAnswerInServer)
    await openApp(DETAIL)
    await send('줄이기', '10001', { 사유: 'ADJUSTMENT', '메모(선택)': '박스 파손' })
    fill({ '변경 수량': '20' })
    release()
    await advance(0)

    expect(notices()).toEqual([
      `조정으로 10,001개 줄이기(메모: 박스 파손): 재고를 바꾸지 못했습니다. 변경 수량: ${QUANTITY_REASON}`,
    ])
    expect(reasonOf('변경 수량')).toBeUndefined()
    expect(valueOf('변경 수량')).toBe('20')
  })

  it('거부가 왔을 때 상품 정보를 적고 있으면 이유만 보이고 초점을 옮기지 않는다', async () => {
    const release = delayAnswer(INCREASE_ADMIN_STOCK, changeAnswerInServer)
    await openApp(DETAIL)
    await send('늘리기', '0')
    act(() => field('설명').focus())
    release()
    await advance(0)

    expect(reasonOf('변경 수량')).toBe(QUANTITY_REASON)
    expect(document.activeElement).toBe(field('설명'))
  })

  const REFUSALS: [string, Direction, string, string, number, string, () => void][] = [
    [
      '재고가 모자라면',
      '줄이기',
      '12',
      '폐기로 12개 줄이기: 재고가 모자라 줄이지 못했습니다.',
      11,
      '지금 재고 9개',
      () => changeStockInServer(PRODUCT_ID, 'ORDER_CREATED', -2, { orderId: 101 }),
    ],
    [
      '재고 상한을 넘으면',
      '늘리기',
      '10',
      '입고로 10개 늘리기: 재고 상한을 넘어 늘리지 못했습니다.',
      999_990,
      '지금 재고 999,995개',
      () => changeStockInServer(PRODUCT_ID, 'ORDER_CANCELED', 5, { orderId: 101 }),
    ],
    [
      '재고 멱등 키가 다른 변경에 쓰였으면',
      '늘리기',
      '10',
      '입고로 10개 늘리기: 이 요청으로는 재고가 바뀌지 않았습니다.',
      11,
      '지금 재고 9개',
      () => {
        changeStockInServer(PRODUCT_ID, 'ORDER_CREATED', -2, { orderId: 101 })
        answerWith(INCREASE_ADMIN_STOCK, adminProductErrorAnswer('STOCK_IDEMPOTENCY_KEY_CONFLICT'))
      },
    ],
  ]

  it.each(REFUSALS)('%s 이유와 그사이 바뀐 재고·이력을 보이고 적은 값을 남긴다', async (_, direction, typed, message, stock, left, changeMeanwhile) => {
    setStockQuantity(PRODUCT_ID, stock)
    await openApp(DETAIL)
    changeMeanwhile()
    await send(direction, typed)

    expect(notices()).toEqual([message])
    expect(lines()).toHaveLength(1)
    expect(quantity()).toBe(left)
    expect(stockFields()).toMatchObject({ direction, quantity: typed })
    expect(toasts()).toEqual([])
  })

  it('안내는 확인 창을 여는 것으로는 남고, 확인해 새로 보내면 사라진다', async () => {
    await openApp(DETAIL)
    await send('줄이기', '12')
    expect(notices()).toHaveLength(1)
    fill({ '변경 수량': '5' })
    await openDialog()
    expect(notices()).toHaveLength(1)
    await confirmChange()

    expect(notices()).toEqual([])
    expect(quantity()).toBe('지금 재고 2개')
  })

  it('겹쳐 보낸 두 변경이 거부되면 변경마다 안내가 있다', async () => {
    const releases = [
      delayAnswer(DECREASE_ADMIN_STOCK, changeAnswerInServer),
      delayAnswer(DECREASE_ADMIN_STOCK, changeAnswerInServer),
    ]
    await openApp(DETAIL)
    await send('줄이기', '12')
    await send('줄이기', '13')
    for (const release of releases) release()
    await advance(0)

    expect(notices()).toEqual([
      '폐기로 12개 줄이기: 재고가 모자라 줄이지 못했습니다.',
      '폐기로 13개 줄이기: 재고가 모자라 줄이지 못했습니다.',
    ])
  })

  describe.each<[Direction, typeof INCREASE_ADMIN_STOCK]>([
    ['늘리기', INCREASE_ADMIN_STOCK],
    ['줄이기', DECREASE_ADMIN_STOCK],
  ])('%s', (direction, target) => {
    it.each([
      ['FORBIDDEN', NO_PERMISSION],
      ['PRODUCT_NOT_FOUND', NOT_FOUND],
    ])('%s를 받으면 화면 전체가 바뀐다', async (code, message) => {
      answerWith(target, adminProductErrorAnswer(code))
      await openApp(DETAIL)
      await send(direction, '1')

      expect(hasText(message)).toBe(true)
      expect(screen.queryByRole('region', { name: '재고' })).toBeNull()
      expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    })
  })
})

describe('재고를 바꿀 수 있는 때', () => {
  it('재고를 한 번도 받지 못했어도 늘리고 줄인다', async () => {
    handleWith(GET_ADMIN_STOCK, async () => NEW_CODE)
    await openApp(DETAIL)
    expect(hasText(STOCK_FAILED)).toBe(true)
    await send('늘리기', '10')
    await send('줄이기', '4')

    expect(stocksInLines()).toEqual(['재고 13개', '재고 17개'])
    expect(toasts()).toEqual(['재고를 10개 늘렸습니다.', '재고를 4개 줄였습니다.'])
  })

  it('받은 뒤의 재고 조회가 실패해도 적던 칸이 남고 그대로 보낼 수 있다', async () => {
    await openApp(DETAIL)
    fill({ '변경 수량': '10', '메모(선택)': '추가 입고' })
    answerWith(GET_ADMIN_STOCK, NEW_CODE)
    await comeBackToTab()
    expect(hasText(STOCK_FAILED)).toBe(true)
    expect(stockFields()).toMatchObject({ quantity: '10', memo: '추가 입고' })
    await sendTyped()

    expect(hasText(STOCK_FAILED)).toBe(false)
    expect(quantity()).toBe('지금 재고 17개')
  })

  it('탭으로 돌아와도 적던 값이 남는다', async () => {
    await openApp(DETAIL)
    choose('줄이기')
    fill({ 사유: 'ADJUSTMENT', '변경 수량': '4', '메모(선택)': '박스 파손' })
    await comeBackToTab()

    expect(stockRequests()).toHaveLength(2)
    expect(stockFields()).toEqual({ direction: '줄이기', reason: 'ADJUSTMENT', quantity: '4', memo: '박스 파손' })
  })

  it('상품을 저장하는 동안에도 바꾼다', async () => {
    const release = delayAnswer(UPDATE_ADMIN_PRODUCT, updateInServer)
    await openApp(DETAIL)
    await press(button('저장'))
    expect(button('저장').disabled).toBe(true)
    await send('늘리기', '10')
    expect(quantity()).toBe('지금 재고 17개')

    release()
    await advance(0)
    expect(quantity()).toBe('지금 재고 17개')
  })

  it('상품을 삭제하는 동안에는 칸과 버튼이 막힌다', async () => {
    const release = delayAnswer(DELETE_ADMIN_PRODUCT, deleteInServer)
    await openApp(DETAIL)
    fill({ '변경 수량': '10' })
    await press(button('삭제'))
    await press(within(screen.getByRole('dialog', { name: '상품을 삭제할까요?' })).getByRole('button', { name: '삭제' }))

    const blocked = [...['늘리기', '줄이기', '사유', '변경 수량', '메모(선택)'].map(field), changeButton()]
    expect(blocked.map(({ disabled }) => disabled)).not.toContain(false)
    release()
    await advance(0)
    expect(changes()).toEqual([])
  })
})

const UNKNOWN_GUIDE =
  '재고 수량과 이력에서 확인해 주세요. 이 화면에서 같은 내용으로 다시 누르면 한 번만 반영됩니다.'
const unknownOf = (change: string) => `${change}가 반영됐는지 확인하지 못했습니다.`
const unknownNoticeOf = (change: string) => `${unknownOf(change)} ${UNKNOWN_GUIDE}`
const EARLIER_UNKNOWN = '앞서 보낸 같은 변경이 반영됐는지는 확인하지 못했습니다.'
const INBOUND_10 = '입고로 10개 늘리기'
/** 답을 기다리는 제한 시간 */
const ANSWER_LIMIT = 10_000

const UNKNOWN_ANSWERS: [string, Answer][] = [
  ['답이 없으면', NO_ANSWER],
  ['서버 오류면', SERVER_ERROR],
  ['모양이 어긋난 응답이면', adminStockAnswer({ stockQuantity: '받은 값' })],
  ['계약에 없는 code면', NEW_CODE],
]

/** 다음 변경의 결과를 알려 주지 않는다. */
const hideNext = (target: typeof INCREASE_ADMIN_STOCK, isApplied: boolean, answer: Answer = SERVER_ERROR) =>
  answerWith(target, hideChangeResult(answer, { isApplied }))

describe('재고 변경의 결과를 모름', () => {
  describe.each(UNKNOWN_ANSWERS)('%s', (_, answer) => {
    it.each([
      [true, '지금 재고 17개', 1],
      [false, '지금 재고 7개', 0],
    ])('서버가 반영했는지(%s)와 상관없이 어느 변경인지와 새로 조회한 재고·이력을 보인다', async (isApplied, left, lineCount) => {
      hideNext(INCREASE_ADMIN_STOCK, isApplied, answer)
      await openApp(DETAIL)
      await send('늘리기', '10')
      await advance(ANSWER_LIMIT)

      expect(notices()).toEqual([unknownNoticeOf(INBOUND_10)])
      expect(quantity()).toBe(left)
      expect(lines()).toHaveLength(lineCount)
      expect(toasts()).toEqual([])
      expect(valueOf('변경 수량')).toBe('10')
      expect(changeButton().disabled).toBe(false)
    })

    it('같은 입고를 다시 넣으면 재고가 한 번만 늘고 안내가 사라지며, 성공한 뒤 또 넣으면 한 번 더 는다', async () => {
      hideNext(INCREASE_ADMIN_STOCK, true, answer)
      await openApp(DETAIL)
      await send('늘리기', '10')
      await advance(ANSWER_LIMIT)
      await sendTyped()

      expect(quantity()).toBe('지금 재고 17개')
      expect(lines()).toHaveLength(1)
      expect(notices()).toEqual([])
      expect(toasts()).toEqual(['재고를 10개 늘렸습니다.'])

      await send('늘리기', '10')
      expect(quantity()).toBe('지금 재고 27개')
      expect(lines()).toHaveLength(2)
    })

    it('1분이 지나도 저절로 다시 보내지 않는다', async () => {
      hideNext(INCREASE_ADMIN_STOCK, false, answer)
      await openApp(DETAIL)
      await send('늘리기', '10')
      await advance(ANSWER_LIMIT + 120_000)

      expect(changes()).toHaveLength(1)
      expect(notices()).toEqual([unknownNoticeOf(INBOUND_10)])
    })
  })

  it('줄이기도 메모와 함께 알리고, 다시 넣으면 한 번만 준다', async () => {
    hideNext(DECREASE_ADMIN_STOCK, true)
    await openApp(DETAIL)
    await send('줄이기', '4', { '메모(선택)': '박스 파손' })
    expect(notices()).toEqual([unknownNoticeOf('폐기로 4개 줄이기(메모: 박스 파손)')])
    await sendTyped()

    expect(quantity()).toBe('지금 재고 3개')
    expect(lines()).toHaveLength(1)
    expect(notices()).toEqual([])
  })

  it('그사이 폐기를 보냈어도 같은 입고를 다시 넣으면 한 번만 는다', async () => {
    hideNext(INCREASE_ADMIN_STOCK, true)
    await openApp(DETAIL)
    await send('늘리기', '10')
    await send('줄이기', '4')
    expect(notices()).toEqual([unknownNoticeOf(INBOUND_10)])
    await send('늘리기', '10')

    expect(quantity()).toBe('지금 재고 13개')
    expect(stocksInLines()).toEqual(['재고 13개', '재고 17개'])
    expect(notices()).toEqual([])
  })

  it('다시 넣은 것이 거부된 뒤 또 넣어도 한 번만 는다', async () => {
    hideNext(INCREASE_ADMIN_STOCK, true)
    await openApp(DETAIL)
    await send('늘리기', '10')
    answerWith(INCREASE_ADMIN_STOCK, adminProductErrorAnswer('STOCK_LIMIT_EXCEEDED'))
    await sendTyped()
    await sendTyped()

    expect(increases()).toHaveLength(3)
    expect(quantity()).toBe('지금 재고 17개')
    expect(lines()).toHaveLength(1)
    expect(notices()).toEqual([])
  })

  it('상세를 다시 열면 안내가 없고, 같은 입고를 넣으면 한 번 더 는다', async () => {
    hideNext(INCREASE_ADMIN_STOCK, true)
    const app = await openApp(DETAIL)
    await send('늘리기', '10')
    await refresh(app)
    expect(notices()).toEqual([])
    await send('늘리기', '10')

    expect(quantity()).toBe('지금 재고 27개')
    expect(lines()).toHaveLength(2)
  })

  it('계약 밖의 응답은 console에 토큰과 받은 값 없이 남긴다', async () => {
    answerWith(INCREASE_ADMIN_STOCK, NEW_CODE)
    await openApp(DETAIL)
    await send('늘리기', '10')

    const logged = vi.mocked(console.error).mock.calls
    expect(logged).toHaveLength(1)
    expect(loggedText(logged)).not.toMatch(/test-access-token|받은 값|SOMETHING_NEW/)
  })
})

describe('결과를 모른다는 안내', () => {
  it('변경마다 있고, 다른 변경이 성공하거나 거부돼도 남으며, 같은 내용이 성공한 것만 사라진다', async () => {
    hideNext(INCREASE_ADMIN_STOCK, false)
    hideNext(DECREASE_ADMIN_STOCK, false)
    await openApp(DETAIL)
    await send('늘리기', '10')
    await send('줄이기', '4')
    const both = [unknownNoticeOf(INBOUND_10), unknownNoticeOf('폐기로 4개 줄이기')]
    expect(notices()).toEqual(both)

    await send('줄이기', '12')
    expect(notices()).toEqual([...both, '폐기로 12개 줄이기: 재고가 모자라 줄이지 못했습니다.'])
    await send('늘리기', '1')
    expect(notices()).toEqual(both)

    await send('늘리기', '10')
    expect(notices()).toEqual([unknownNoticeOf('폐기로 4개 줄이기')])
  })

  it('같은 내용을 다시 보내 기다리는 동안에도, 그것이 거부된 뒤 다른 변경을 보내도 남는다', async () => {
    hideNext(DECREASE_ADMIN_STOCK, false)
    await openApp(DETAIL)
    await send('줄이기', '12')
    const unknown = unknownNoticeOf('폐기로 12개 줄이기')
    const release = delayAnswer(DECREASE_ADMIN_STOCK, changeAnswerInServer)
    await sendTyped()
    expect(notices()).toEqual([unknown])

    release()
    await advance(0)
    const refused = `폐기로 12개 줄이기: 재고가 모자라 줄이지 못했습니다. ${EARLIER_UNKNOWN}`
    expect(notices()).toEqual([refused])
    await send('늘리기', '1')
    expect(notices()).toEqual([refused])

    hideNext(DECREASE_ADMIN_STOCK, false)
    await send('줄이기', '12')
    expect(notices()).toEqual([unknown])
  })
})

describe('결과를 모르고 끝난 것과 같은 내용을 다시 보낸 것이 거부됨', () => {
  it.each<[string, Direction, typeof INCREASE_ADMIN_STOCK, string]>([
    ['STOCK_NOT_ENOUGH', '줄이기', DECREASE_ADMIN_STOCK, '폐기로 5개 줄이기: 재고가 모자라 줄이지 못했습니다.'],
    ['STOCK_LIMIT_EXCEEDED', '늘리기', INCREASE_ADMIN_STOCK, '입고로 5개 늘리기: 재고 상한을 넘어 늘리지 못했습니다.'],
    [
      'STOCK_IDEMPOTENCY_KEY_CONFLICT',
      '늘리기',
      INCREASE_ADMIN_STOCK,
      '입고로 5개 늘리기: 이 요청으로는 재고가 바뀌지 않았습니다.',
    ],
    ['INVALID_REQUEST', '늘리기', INCREASE_ADMIN_STOCK, '입고로 5개 늘리기: 요청이 잘못돼 재고를 바꾸지 못했습니다.'],
  ])('%s면 그 이유와 함께 앞서 보낸 변경이 반영됐는지 모른다고 보인다', async (code, direction, target, message) => {
    hideNext(target, true)
    await openApp(DETAIL)
    await send(direction, '5')
    answerWith(target, adminProductErrorAnswer(code))
    await sendTyped()

    expect(notices()).toEqual([`${message} ${EARLIER_UNKNOWN}`])
    expect(valueOf('변경 수량')).toBe('5')
  })

  it('칸 아래에 이유를 보여도 안내에는 앞서 보낸 변경이 반영됐는지 모른다고 남는다', async () => {
    hideNext(INCREASE_ADMIN_STOCK, false)
    await openApp(DETAIL)
    await send('늘리기', '10001')
    await sendTyped()

    expect(reasonOf('변경 수량')).toBe(QUANTITY_REASON)
    expect(notices()).toEqual([`입고로 10,001개 늘리기: ${EARLIER_UNKNOWN}`])
    await send('늘리기', '1')
    expect(notices()).toEqual([`입고로 10,001개 늘리기: ${EARLIER_UNKNOWN}`])
  })

  it('그사이 칸을 바꿨으면 칸의 이유도 안내에 함께 보인다', async () => {
    hideNext(INCREASE_ADMIN_STOCK, false)
    await openApp(DETAIL)
    await send('늘리기', '10001')
    const release = delayAnswer(INCREASE_ADMIN_STOCK, changeAnswerInServer)
    await sendTyped()
    fill({ '변경 수량': '20' })
    release()
    await advance(0)

    expect(reasonOf('변경 수량')).toBeUndefined()
    expect(notices()).toEqual([
      `입고로 10,001개 늘리기: 재고를 바꾸지 못했습니다. 변경 수량: ${QUANTITY_REASON} ${EARLIER_UNKNOWN}`,
    ])
  })
})

describe('결과를 모르고 끝난 변경이 있는데 상품을 찾을 수 없음', () => {
  it('같은 내용을 다시 보내 알게 되면 그 변경이 반영됐는지 모른다고 함께 보인다', async () => {
    hideNext(INCREASE_ADMIN_STOCK, false)
    await openApp(DETAIL)
    await send('늘리기', '10')
    runAdminProductServer()
    await sendTyped()

    expect(hasText(NOT_FOUND)).toBe(true)
    expect(hasText(unknownOf(INBOUND_10))).toBe(true)
    expect(screen.getByRole('link', { name: '← 목록으로' })).toBeTruthy()
  })

  it('조회로 알게 되면 결과를 모르고 끝난 변경만 하나씩 보인다', async () => {
    hideNext(INCREASE_ADMIN_STOCK, false)
    hideNext(DECREASE_ADMIN_STOCK, false)
    await openApp(DETAIL)
    await send('늘리기', '10')
    await send('줄이기', '12')
    await sendTyped()
    await send('줄이기', '13')
    expect(notices()).toHaveLength(3)
    runAdminProductServer()
    await comeBackToTab()

    expect(hasText(NOT_FOUND)).toBe(true)
    expect(screen.getAllByText(/반영됐는지/).map(({ textContent }) => textContent)).toEqual([
      unknownOf(INBOUND_10),
      unknownOf('폐기로 12개 줄이기'),
    ])
  })

  it('화면이 바뀐 뒤 변경이 결과를 모르고 끝나도 보인다', async () => {
    const release = delayAnswer(INCREASE_ADMIN_STOCK, async () => SERVER_ERROR)
    await openApp(DETAIL)
    await send('늘리기', '10')
    runAdminProductServer()
    await comeBackToTab()
    expect(hasText(NOT_FOUND)).toBe(true)
    expect(hasText(unknownOf(INBOUND_10))).toBe(false)
    release()
    await advance(0)

    expect(hasText(unknownOf(INBOUND_10))).toBe(true)
  })
})
