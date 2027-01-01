import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager } from '@tanstack/react-query'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DELETE_ADMIN_PRODUCT,
  GET_ADMIN_PRODUCT,
  GET_ADMIN_PRODUCTS,
  UPDATE_ADMIN_PRODUCT,
  adminProductAnswer,
  adminProductErrorAnswer,
  adminProductOf,
  adminProductPageAnswer,
  adminProductRequests,
  deleteInServer,
  runAdminProductServer,
  updateInServer,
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
  refresh,
  screenOf,
  valueOf,
  type App,
} from '../../test/app'
import { NO_ANSWER, answerWith, disconnect, handleWith, type Answer, type Handler, type Path } from '../../test/authServer'
import { runCartServer } from '../../test/cart'
import { answerAsMember, loginAnswer, signIn, signOut } from '../../test/member'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN = 'admin@example.com'
const LIST = '/admin/products'
const DETAIL = `${LIST}/3`
const REISSUE = '/auth/reissue'
const FIELDS = ['상품 이름', '가격(원)', '판매 상태', '설명', '대표 사진 주소']
const LOAD_FAILED = '상품을 불러오지 못했습니다.'
const NOT_FOUND = '삭제됐거나 없는 상품입니다.'
const SAVED = '저장했습니다.'
const UNKNOWN = '저장됐는지 확인하지 못했습니다.'
const UNKNOWN_NOTICE = `${UNKNOWN} 다시 저장하거나 상품 목록에서 이 상품을 열어 확인해 주세요.상품 목록 열기`
const DELETED = '상품을 삭제했습니다.'
const DELETE_UNKNOWN = '삭제됐는지 확인하지 못했습니다.'
const DELETE_UNKNOWN_NOTICE = `${DELETE_UNKNOWN} 다시 삭제하거나 상품 목록에서 확인해 주세요.상품 목록 열기`
const CHECK_INPUT = '입력한 값을 확인해 주세요.'
/** 처음 보낸 뒤 3번 다시 보낼 때까지 */
const UNTIL_GIVEN_UP = 9_000
const SERVER_ERROR = adminProductErrorAnswer('INTERNAL_ERROR')
const UNAUTHORIZED = adminProductErrorAnswer('UNAUTHORIZED')
const FORBIDDEN = adminProductErrorAnswer('FORBIDDEN')
const PRODUCT_NOT_FOUND = adminProductErrorAnswer('PRODUCT_NOT_FOUND')
const LOGIN_REFUSED: Answer = { status: 401, body: { code: 'REFRESH_TOKEN_REJECTED', message: '실패', data: null } }
const MALFORMED = adminProductAnswer({ ...adminProductOf(3), status: 'HIDDEN' })
const NEW_CODE = adminProductErrorAnswer('SOMETHING_NEW', { name: '받은 값' })

const CONDITIONS = '?keyword=상품&sort=PRICE_ASC&page=1'

const PRODUCT = adminProductOf(3)
const OTHER = adminProductOf(4)

const listRequests = () => adminProductRequests(GET_ADMIN_PRODUCTS)
const detailRequests = () => adminProductRequests(GET_ADMIN_PRODUCT)
const saves = () => adminProductRequests(UPDATE_ADMIN_PRODUCT)
const deletions = () => adminProductRequests(DELETE_ADMIN_PRODUCT)
const savedBodies = () => saves().map(({ body }) => body)

const link = (name: string) => screen.getByRole<HTMLAnchorElement>('link', { name })
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const values = () => FIELDS.map(valueOf)
const reasons = () => FIELDS.map(reasonOf)
const changeButtons = () => screen.queryAllByRole('button', { name: /^(저장|삭제)$/ })
const save = () => press(button('저장'))
const confirmDialog = () => screen.queryByRole<HTMLDialogElement>('dialog', { name: '상품을 삭제할까요?' })
const inDialog = (name: string) => within(confirmDialog()!).getByRole<HTMLButtonElement>('button', { name })
const deleteProduct = async () => {
  await press(button('삭제'))
  await press(inDialog('삭제'))
}
const hasText = (text: string) => screen.queryByText(text) !== null
const addressOf = (app: App) => {
  const { pathname, search } = screenOf(app)
  return pathname + decodeURIComponent(search)
}
const blocked = () => [...FIELDS.map(field), button('저장'), button('삭제')].map(({ disabled }) => disabled)
const expectOpen = () => expect(blocked()).not.toContain(true)
const expectBlocked = () => expect(blocked()).not.toContain(false)

const go = async ({ router }: App, to: string) => {
  await act(async () => {
    await router.navigate(to)
  })
  await advance(0)
}

/** 다음에 `target`으로 보내는 요청의 답을 `release`를 부를 때까지 붙잡는다. */
const hold = (target: Path) => {
  let answer!: () => void
  const released = new Promise<void>((resolve) => (answer = resolve))
  return {
    with: (handler: Handler) =>
      answerWith(target, async (request) => {
        await released
        return handler(request)
      }),
    release: async () => {
      answer()
      await advance(0)
    },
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
  runAdminProductServer(PRODUCT, OTHER)
  runAdminStockServer()
  signIn(ADMIN, 'ROLE_ADMIN')
  answerAsMember()
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('상품을 보인다', () => {
  it('판매 중지 상품의 모든 값이 칸에 채워지고 제목·판매 상태·사진이 보인다', async () => {
    runAdminProductServer({ ...PRODUCT, status: 'STOPPED', description: '첫 줄\n둘째 줄' })
    await openApp(DETAIL)

    expect(values()).toEqual(['상품 3', '3000', 'STOPPED', '첫 줄\n둘째 줄', 'https://example.com/3.jpg'])
    expect(field('판매 상태')).toHaveProperty('selectedOptions.0.text', '판매 중지')
    expect(title()).toBe('상품 3')
    expect(screen.getAllByText('판매 중지').map(({ tagName }) => tagName)).toContain('SPAN')
    expect(screen.getByRole('img', { name: '상품 3' }).getAttribute('src')).toBe('https://example.com/3.jpg')
    expectOpen()
  })

  it('없는 설명과 사진 주소는 빈칸이다', async () => {
    runAdminProductServer({ ...PRODUCT, description: null, imageUrl: null })
    await openApp(DETAIL)

    expect(values()).toEqual(['상품 3', '3000', 'ON_SALE', '', ''])
    expect(hasText('사진 없음')).toBe(true)
  })

  it('판매 중인데 재고가 없으면 품절로 보인다는 것도 함께 보인다', async () => {
    runAdminProductServer({ ...PRODUCT, soldOut: true })
    await openApp(DETAIL)

    expect(valueOf('판매 상태')).toBe('ON_SALE')
    expect(within(screen.getByRole('heading', { level: 1 }).parentElement!).getByText('품절로 보임')).toBeTruthy()
  })

  it('적는 동안 제목은 받은 값 그대로다', async () => {
    await openApp(DETAIL)
    fill({ '상품 이름': '적는 중' })

    expect(title()).toBe('상품 3')
  })

  it.each(['abc', '0', '1e2'])('주소의 상품 번호가 %s면 서버에 묻지 않고 없는 상품이라고 보인다', async (param) => {
    const app = await openApp(`${LIST}/${param}`)
    await advance(60_000)

    expect(detailRequests()).toHaveLength(0)
    expect(hasText(NOT_FOUND)).toBe(true)
    expect(changeButtons()).toEqual([])
    await press(link('← 목록으로'))
    expect(addressOf(app)).toBe(LIST)
  })
})

describe('저장', () => {
  it('모든 값을 보내고, 그 화면에 남아 서버가 돌려준 값을 칸과 제목에 보이며 저장했다고 알린다', async () => {
    const app = await openApp(DETAIL)
    fill({
      '상품 이름': '  새 이름 ',
      '가격(원)': ' 5000 ',
      '판매 상태': 'STOPPED',
      설명: ' 새 설명 ',
      '대표 사진 주소': 'https://example.com/new.jpg',
    })
    await save()

    expect(savedBodies()).toEqual([
      {
        name: '  새 이름 ',
        price: 5_000,
        status: 'STOPPED',
        description: ' 새 설명 ',
        imageUrl: 'https://example.com/new.jpg',
      },
    ])
    expect(values()).toEqual(['새 이름', '5000', 'STOPPED', ' 새 설명 ', 'https://example.com/new.jpg'])
    expect(title()).toBe('새 이름')
    expect(screen.getByRole('img', { name: '새 이름' }).getAttribute('src')).toBe('https://example.com/new.jpg')
    expect(toasts()).toEqual({ ...NO_TOAST, success: [SAVED] })
    expect(addressOf(app)).toBe(DETAIL)
    expect(detailRequests()).toHaveLength(1)
    expectOpen()
  })

  it('서버가 공백을 떼어 저장 전과 같은 값이 돼도 칸에 공백이 남지 않는다', async () => {
    await openApp(DETAIL)
    fill({ '상품 이름': ' 상품 3 ', '가격(원)': '03000' })
    await save()

    expect(values()).toEqual(['상품 3', '3000', 'ON_SALE', '상품 3의 설명', 'https://example.com/3.jpg'])
  })

  it('저장한 뒤 이어서 고쳐 다시 저장할 수 있다', async () => {
    await openApp(DETAIL)
    fill({ '상품 이름': '둘째 이름' })
    await save()
    fill({ '가격(원)': '7000' })
    await save()

    expect(savedBodies()[1]).toMatchObject({ name: '둘째 이름', price: 7_000 })
    expect(title()).toBe('둘째 이름')
    expect(valueOf('가격(원)')).toBe('7000')
  })

  it.each(['', '   '])('설명과 사진 주소를 %j로 비우면 그 값만 싣지 않는다', async (blank) => {
    await openApp(DETAIL)
    fill({ 설명: blank, '대표 사진 주소': blank })
    await save()

    expect(savedBodies()).toEqual([{ name: '상품 3', price: 3_000, status: 'ON_SALE' }])
    expect(values()).toEqual(['상품 3', '3000', 'ON_SALE', '', ''])
  })

  it('연달아 눌러도 한 번만 보내고, 처리하는 동안 칸과 저장·삭제를 막고 목록으로는 막지 않는다', async () => {
    const held = hold(UPDATE_ADMIN_PRODUCT)
    held.with(updateInServer)
    await openApp(DETAIL)
    fill({ '상품 이름': '새 이름' })
    fireEvent.click(button('저장'))
    fireEvent.click(button('저장'))
    await advance(0)

    expectBlocked()
    expect(link('← 목록으로')).toBeTruthy()
    expect(valueOf('상품 이름')).toBe('새 이름')

    await held.release()
    expect(saves()).toHaveLength(1)
    expect(toasts()).toEqual({ ...NO_TOAST, success: [SAVED] })
    expectOpen()
  })
})

describe('목록으로', () => {
  it.each([
    ['저장한 뒤', async (app: App) => app],
    ['새로고침하고 저장한 뒤', refresh],
  ])('목록에서 열어 %s 누르면 같은 조건의 목록에 새로 조회한 값이 보인다', async (_, before) => {
    const listApp = await openApp(`${LIST}${CONDITIONS}`)
    await press(screen.getByRole('link', { name: /상품 3/ }))
    const app = await before(listApp)
    fill({ '상품 이름': '새 이름' })
    await save()
    await press(link('← 목록으로'))

    expect(addressOf(app)).toBe(`${LIST}${CONDITIONS}`)
    expect(hasText('새 이름')).toBe(true)
    expect(hasText('상품 3')).toBe(false)
  })

  it('주소를 직접 쳐서 열었으면 목록의 처음으로 간다', async () => {
    const app = await openApp(DETAIL)
    await press(link('← 목록으로'))

    expect(addressOf(app)).toBe(LIST)
  })
})

describe('입력이 잘못됨', () => {
  it.each([
    ['상품 이름', '', '상품 이름을 입력해 주세요'],
    ['상품 이름', '   ', '상품 이름을 입력해 주세요'],
    ['가격(원)', '', '가격을 입력해 주세요'],
    ['가격(원)', '  ', '가격을 입력해 주세요'],
    ['가격(원)', '1,000', '가격은 숫자로만 입력해 주세요'],
    ['가격(원)', '1.5', '가격은 숫자로만 입력해 주세요'],
    ['가격(원)', '-1', '가격은 숫자로만 입력해 주세요'],
    ['가격(원)', '1e3', '가격은 숫자로만 입력해 주세요'],
    ['판매 상태', '', '판매 상태를 선택해 주세요'],
  ])('%s 칸이 %j면 보내지 않고 그 칸 아래에 이유를 보인다', async (label, value, reason) => {
    await openApp(DETAIL)
    fill({ [label]: value })
    await save()

    expect(saves()).toHaveLength(0)
    expect(reasons()).toEqual(FIELDS.map((name) => (name === label ? reason : undefined)))
    expect(document.activeElement).toBe(field(label))
    expect(valueOf(label)).toBe(value)
  })

  it('서버가 거부하면 틀린 칸마다 이유를 보이고 적은 값을 남기며 첫 틀린 칸으로 초점을 옮긴다', async () => {
    const typed = {
      '상품 이름': '가'.repeat(51),
      '가격(원)': '0',
      '판매 상태': 'SOLD_OUT',
      설명: '나'.repeat(2_001),
      '대표 사진 주소': 'http://example.com',
    }
    answerWith(
      UPDATE_ADMIN_PRODUCT,
      adminProductErrorAnswer('INVALID_REQUEST', {
        imageUrl: 'https로 시작해야 합니다',
        description: '2,000자까지입니다',
        price: '1원부터입니다',
        stock: '모르는 칸입니다',
      }),
    )
    await openApp(DETAIL)
    fill(typed)
    await save()
    // React Hook Form은 초점을 0초 타이머로 옮긴다.
    await advance(1)

    expect(saves()).toHaveLength(1)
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
    expect(title()).toBe('상품 3')
    expect(toasts()).toEqual(NO_TOAST)
    expectOpen()
  })

  it('거부된 값을 고치면 다시 저장할 수 있고 이유가 사라진다', async () => {
    answerWith(UPDATE_ADMIN_PRODUCT, adminProductErrorAnswer('INVALID_REQUEST', { price: '1원부터입니다' }))
    await openApp(DETAIL)
    fill({ '가격(원)': '0' })
    await save()
    fill({ '가격(원)': '1' })
    await save()

    expect(savedBodies()[1]).toMatchObject({ price: 1 })
    expect(reasons()).toEqual(FIELDS.map(() => undefined))
    expect(toasts().success).toEqual([SAVED])
  })

  it.each<[string, unknown]>([
    ['이 화면에 없는 칸만 가리키면', { stock: '틀린 값' }],
    ['이유가 문자열이 아니면', { name: ['틀린 값'] }],
    ['이유가 비어 있으면', { name: '' }],
    ['이유가 없으면', null],
  ])('거부가 %s 입력한 값을 확인해 달라고 보이고 적은 값을 남긴다', async (_, data) => {
    answerWith(UPDATE_ADMIN_PRODUCT, adminProductErrorAnswer('INVALID_REQUEST', data))
    await openApp(DETAIL)
    fill({ '상품 이름': '새 이름' })
    await save()

    expect(alertText()).toBe(CHECK_INPUT)
    expect(reasons()).toEqual(FIELDS.map(() => undefined))
    expect(valueOf('상품 이름')).toBe('새 이름')
    expectOpen()
  })
})

describe('저장의 결과를 모름', () => {
  it.each<[string, Answer]>([
    ['서버 오류를 받으면', SERVER_ERROR],
    ['계약의 모양과 다른 응답을 받으면', MALFORMED],
    ['계약에 없는 code를 받으면', NEW_CODE],
  ])('%s 칸을 막은 채 3번 다시 보낸 뒤 확인하지 못했다고 보이고 다시 저장할 수 있다', async (_, answer) => {
    handleWith(UPDATE_ADMIN_PRODUCT, async () => answer)
    await openApp(DETAIL)
    fill({ '상품 이름': '새 이름' })
    await save()
    await advance(UNTIL_GIVEN_UP - 1)
    expect(saves()).toHaveLength(3)
    expectBlocked()
    expect(alertText()).toBeUndefined()

    await advance(1)
    const bodies = savedBodies()
    expect(bodies).toHaveLength(4)
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1)
    expect(alertText()).toBe(UNKNOWN_NOTICE)
    expect(link('상품 목록 열기').getAttribute('href')).toBe(LIST)
    expect(link('상품 목록 열기').target).toBe('_blank')
    expect(title()).toBe('상품 3')
    expect(valueOf('상품 이름')).toBe('새 이름')
    expect(toasts()).toEqual(NO_TOAST)
    expectOpen()
    await advance(60_000)
    expect(saves()).toHaveLength(4)

    handleWith(UPDATE_ADMIN_PRODUCT, updateInServer)
    await save()
    expect(alertText()).toBeUndefined()
    expect(title()).toBe('새 이름')
    expect(loggedText(vi.mocked(console.error).mock.calls)).not.toMatch(/test-access-token|HIDDEN|받은 값|SOMETHING_NEW/)
  })

  it('네 번 모두 답이 없으면 확인하지 못했다고 보인다', async () => {
    handleWith(UPDATE_ADMIN_PRODUCT, async () => NO_ANSWER)
    await openApp(DETAIL)
    await save()
    await advance(49_000)

    expect(saves()).toHaveLength(4)
    expect(alertText()).toBe(UNKNOWN_NOTICE)
  })

  it('다시 보낸 저장이 성공하면 저장한 것으로 보인다', async () => {
    answerWith(UPDATE_ADMIN_PRODUCT, SERVER_ERROR, disconnect)
    await openApp(DETAIL)
    fill({ '상품 이름': '새 이름' })
    await save()
    await advance(6_000)

    expect(saves()).toHaveLength(3)
    expect(toasts()).toEqual({ ...NO_TOAST, success: [SAVED] })
    expect(alertText()).toBeUndefined()
    expect(title()).toBe('새 이름')
  })

  it('안내가 보일 때 다시 누르면, 웹의 검사에 걸려 보내지 않아도 안내를 지운다', async () => {
    handleWith(UPDATE_ADMIN_PRODUCT, async () => SERVER_ERROR)
    await openApp(DETAIL)
    await save()
    await advance(UNTIL_GIVEN_UP)
    fill({ '상품 이름': '' })
    await save()

    expect(alertText()).toBeUndefined()
    expect(reasonOf('상품 이름')).toBe('상품 이름을 입력해 주세요')
    expect(saves()).toHaveLength(4)
  })
})

describe('삭제', () => {
  it('누르면 무엇을 삭제하는지 묻고, 확인하기 전에는 보내지 않는다', async () => {
    await openApp(DETAIL)
    expect(confirmDialog()).toBeNull()
    fill({ '상품 이름': '적던 이름' })
    await press(button('삭제'))
    await advance(60_000)

    expect(confirmDialog()!.textContent).toBe(
      '상품을 삭제할까요?상품 3삭제하면 되돌릴 수 없습니다. 지난 주문에는 상품 이름이 남습니다.취소삭제',
    )
    expect(deletions()).toHaveLength(0)
  })

  it.each([
    ['취소를 누르면', () => fireEvent.click(inDialog('취소'))],
    // 브라우저는 Esc를 받으면 창을 닫는다.
    ['Esc로 닫으면', () => confirmDialog()!.close()],
  ])('%s 보내지 않고 적던 값이 남으며, 다시 삭제를 누르면 또 묻는다', async (_, cancel) => {
    await openApp(DETAIL)
    fill({ '상품 이름': '적던 이름' })
    await press(button('삭제'))
    cancel()
    await advance(60_000)

    expect(confirmDialog()).toBeNull()
    expect(deletions()).toHaveLength(0)
    expect(valueOf('상품 이름')).toBe('적던 이름')
    expectOpen()

    await press(button('삭제'))
    expect(confirmDialog()).not.toBeNull()
  })

  it.each([
    ['바로', async (app: App) => app],
    ['새로고침하고', refresh],
  ])('목록에서 열어 %s 삭제하면 같은 조건의 목록으로 가서 알리고 새로 조회한 목록이 보인다', async (_, before) => {
    const listApp = await openApp(`${LIST}${CONDITIONS}`)
    await press(screen.getByRole('link', { name: /상품 3/ }))
    const app = await before(listApp)
    const asked = detailRequests().length
    await deleteProduct()

    expect(deletions().map(({ url }) => url)).toEqual([expect.stringMatching(/\/admin\/products\/3$/)])
    expect(addressOf(app)).toBe(`${LIST}${CONDITIONS}`)
    expect(toasts()).toEqual({ ...NO_TOAST, success: [DELETED] })
    expect(hasText('상품 4')).toBe(true)
    expect(hasText('상품 3')).toBe(false)
    expect(detailRequests()).toHaveLength(asked)
  })

  it('삭제한 뒤 뒤로 가면 삭제한 상품이 아니라 보던 목록이 보인다', async () => {
    const app = await openApp(`${LIST}${CONDITIONS}`)
    await press(screen.getByRole('link', { name: /상품 3/ }))
    await deleteProduct()
    await goBack(app)

    expect(addressOf(app)).toBe(`${LIST}${CONDITIONS}`)
    expect(hasText('상품 4')).toBe(true)
    expect(hasText('상품 3')).toBe(false)
  })

  it('목록으로 가기 전에 찾을 수 없다는 안내가 스치지 않는다', async () => {
    await openApp(DETAIL)
    let flashed = false
    const observer = new MutationObserver(() => (flashed ||= hasText(NOT_FOUND)))
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    await deleteProduct()
    observer.disconnect()

    expect(hasText('상품 4')).toBe(true)
    expect(flashed).toBe(false)
  })

  it('삭제하기 전에 나간 목록 조회가 늦게 답해도 삭제한 뒤 조회한 목록이 보인다', async () => {
    const oldList = hold(GET_ADMIN_PRODUCTS)
    oldList.with(async () => adminProductPageAnswer([OTHER, PRODUCT]))
    const app = await openApp(LIST)
    await go(app, DETAIL)
    await deleteProduct()
    await oldList.release()

    expect(addressOf(app)).toBe(LIST)
    expect(listRequests()).toHaveLength(2)
    expect(hasText('상품 4')).toBe(true)
    expect(hasText('상품 3')).toBe(false)
  })

  it('연달아 확인해도 창을 닫고 한 번만 보내며, 처리하는 동안 칸과 저장·삭제를 막고 목록으로는 막지 않는다', async () => {
    const held = hold(DELETE_ADMIN_PRODUCT)
    held.with(deleteInServer)
    const app = await openApp(DETAIL)
    fill({ '상품 이름': '적던 이름' })
    await press(button('삭제'))
    const confirm = inDialog('삭제')
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await advance(0)

    expect(confirmDialog()).toBeNull()
    expectBlocked()
    expect(link('← 목록으로')).toBeTruthy()
    expect(valueOf('상품 이름')).toBe('적던 이름')

    await held.release()
    expect(deletions()).toHaveLength(1)
    expect(saves()).toHaveLength(0)
    expect(addressOf(app)).toBe(LIST)
    expect(toasts()).toEqual({ ...NO_TOAST, success: [DELETED] })
  })
})

describe('삭제의 결과를 모름', () => {
  it.each<[string, Answer]>([
    ['서버 오류를 받으면', SERVER_ERROR],
    ['계약의 모양과 다른 응답을 받으면', { status: 200, body: '받은 값' }],
    ['계약에 없는 code를 받으면', NEW_CODE],
  ])('%s 칸을 막은 채 3번 다시 보낸 뒤 확인하지 못했다고 보이고 다시 삭제할 수 있다', async (_, answer) => {
    handleWith(DELETE_ADMIN_PRODUCT, async () => answer)
    const app = await openApp(DETAIL)
    fill({ '상품 이름': '적던 이름' })
    await deleteProduct()
    await advance(UNTIL_GIVEN_UP - 1)
    expect(deletions()).toHaveLength(3)
    expectBlocked()
    expect(alertText()).toBeUndefined()

    await advance(1)
    expect(deletions()).toHaveLength(4)
    expect(alertText()).toBe(DELETE_UNKNOWN_NOTICE)
    expect(link('상품 목록 열기').getAttribute('href')).toBe(LIST)
    expect(link('상품 목록 열기').target).toBe('_blank')
    expect(valueOf('상품 이름')).toBe('적던 이름')
    expect(addressOf(app)).toBe(DETAIL)
    expect(toasts()).toEqual(NO_TOAST)
    expectOpen()
    await advance(60_000)
    expect(deletions()).toHaveLength(4)

    const held = hold(DELETE_ADMIN_PRODUCT)
    held.with(deleteInServer)
    await deleteProduct()
    expect(alertText()).toBeUndefined()
    await held.release()
    expect(addressOf(app)).toBe(LIST)
    expect(toasts().success).toEqual([DELETED])
    expect(loggedText(vi.mocked(console.error).mock.calls)).not.toMatch(/test-access-token|받은 값|SOMETHING_NEW/)
  })

  it('네 번 모두 답이 없으면 확인하지 못했다고 보인다', async () => {
    handleWith(DELETE_ADMIN_PRODUCT, async () => NO_ANSWER)
    await openApp(DETAIL)
    await deleteProduct()
    await advance(49_000)

    expect(deletions()).toHaveLength(4)
    expect(alertText()).toBe(DELETE_UNKNOWN_NOTICE)
  })

  it('처리하고 답만 잃은 삭제를 다시 보내 찾을 수 없다는 응답을 받으면 삭제됐거나 없는 상품이라고 보인다', async () => {
    answerWith(DELETE_ADMIN_PRODUCT, async (request) => {
      await deleteInServer(request)
      return SERVER_ERROR
    })
    await openApp(DETAIL)
    await deleteProduct()
    await advance(3_000)

    expect(deletions()).toHaveLength(2)
    expect(hasText(NOT_FOUND)).toBe(true)
    expect(toasts()).toEqual(NO_TOAST)
  })
})

describe('불러오기 실패', () => {
  it('3번 다시 부른 뒤 알리고, 저장과 삭제 없이 다시 불러오기와 목록으로를 보인다', async () => {
    handleWith(GET_ADMIN_PRODUCT, async () => SERVER_ERROR)
    const app = await openApp({ pathname: DETAIL, state: { listSearch: '?page=2' } })
    await advance(UNTIL_GIVEN_UP - 1)
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()

    await advance(1)
    expect(detailRequests()).toHaveLength(4)
    expect(hasText(LOAD_FAILED)).toBe(true)
    expect(changeButtons()).toEqual([])

    handleWith(GET_ADMIN_PRODUCT, async () => adminProductAnswer(PRODUCT))
    await press(button('다시 불러오기'))
    expect(detailRequests()).toHaveLength(5)
    expect(hasText(LOAD_FAILED)).toBe(false)
    expect(valueOf('상품 이름')).toBe('상품 3')

    await press(link('← 목록으로'))
    expect(addressOf(app)).toBe(`${LIST}?page=2`)
  })

  it.each<[string, Answer]>([
    ['계약의 모양과 다른 응답', MALFORMED],
    ['계약에 없는 code', NEW_CODE],
  ])('%s를 받으면 다시 부르지 않고 오류 화면을 보이며, console에 토큰과 받은 값 없이 남긴다', async (_, answer) => {
    handleWith(GET_ADMIN_PRODUCT, async () => answer)
    await openApp(DETAIL)
    await advance(60_000)

    expect(detailRequests()).toHaveLength(1)
    expect(hasText('문제가 생겼습니다')).toBe(true)
    expect(changeButtons()).toEqual([])
    const logged = vi.mocked(console.error).mock.calls
    expect(logged).toHaveLength(1)
    expect(loggedText(logged)).not.toMatch(/test-access-token|HIDDEN|받은 값|SOMETHING_NEW|상품 3/)
  })
})

describe('찾을 수 없음', () => {
  it.each([
    ['조회', GET_ADMIN_PRODUCT],
    ['저장', UPDATE_ADMIN_PRODUCT],
    ['삭제', DELETE_ADMIN_PRODUCT],
  ])('%s에서 상품을 찾을 수 없다는 응답을 받으면 알리고 보던 목록으로 갈 수 있다', async (_, target) => {
    handleWith(target, async () => PRODUCT_NOT_FOUND)
    const app = await openApp({ pathname: DETAIL, state: { listSearch: '?sort=PRICE_ASC' } })
    if (target === UPDATE_ADMIN_PRODUCT) await save()
    if (target === DELETE_ADMIN_PRODUCT) await deleteProduct()

    expect(hasText(NOT_FOUND)).toBe(true)
    expect(changeButtons()).toEqual([])
    expect(toasts()).toEqual(NO_TOAST)
    await press(link('← 목록으로'))
    expect(addressOf(app)).toBe(`${LIST}?sort=PRICE_ASC`)
  })
})

describe('권한', () => {
  it('로그인하지 않았으면 로그인 화면이 보이고 상품을 조회하지 않는다', async () => {
    signOut()
    const app = await openApp(DETAIL)

    expect(screenOf(app).pathname).toBe('/login')
    expect(detailRequests()).toHaveLength(0)
  })

  it('운영자가 아니면 권한이 없다고 보이고 상품을 조회하지 않는다', async () => {
    signIn('buyer@example.com')
    await openApp(DETAIL)

    expect(hasText('권한이 없습니다')).toBe(true)
    expect(detailRequests()).toHaveLength(0)
  })

  it.each([
    ['조회', GET_ADMIN_PRODUCT],
    ['저장', UPDATE_ADMIN_PRODUCT],
    ['삭제', DELETE_ADMIN_PRODUCT],
  ])('%s에서 권한이 없다는 응답을 받으면 다시 보내지 않고 권한이 없다고 보인다', async (_, target) => {
    handleWith(target, async () => FORBIDDEN)
    await openApp(DETAIL)
    if (target === UPDATE_ADMIN_PRODUCT) await save()
    if (target === DELETE_ADMIN_PRODUCT) await deleteProduct()
    await advance(60_000)

    expect(adminProductRequests(target)).toHaveLength(1)
    expect(hasText('권한이 없습니다')).toBe(true)
    expect(changeButtons()).toEqual([])
  })
})

describe('저장이 로그인 필요 응답을 받음', () => {
  it('로그인을 이어 간 뒤 한 번 다시 보내 저장한다', async () => {
    answerWith(UPDATE_ADMIN_PRODUCT, UNAUTHORIZED)
    await openApp(DETAIL)
    fill({ '상품 이름': '새 이름' })
    await save()

    expect(saves()).toHaveLength(2)
    expect(title()).toBe('새 이름')
    expect(toasts().success).toEqual([SAVED])
  })

  it('로그인을 이어 가지 못했지만 끝나지 않았으면 다시 보내지 않고 확인하지 못했다고 보인다', async () => {
    await openApp(DETAIL)
    answerWith(UPDATE_ADMIN_PRODUCT, UNAUTHORIZED)
    handleWith(REISSUE, disconnect)
    fill({ '상품 이름': '새 이름' })
    await save()
    await advance(60_000)

    expect(saves()).toHaveLength(1)
    expect(alertText()).toBe(UNKNOWN_NOTICE)
    expect(valueOf('상품 이름')).toBe('새 이름')
  })

  it('로그인이 끝났으면 로그인 화면으로 가고, 로그인하면 그 상세로 돌아와 저장을 저절로 보내지 않는다', async () => {
    const app = await openApp(DETAIL)
    answerWith(UPDATE_ADMIN_PRODUCT, UNAUTHORIZED)
    handleWith(REISSUE, async () => LOGIN_REFUSED)
    fill({ '상품 이름': '새 이름' })
    await save()
    await advance(60_000)
    expect(screenOf(app).pathname).toBe('/login')
    expect(toasts()).toEqual(NO_TOAST)

    answerWith('/auth/login', loginAnswer(ADMIN, 'ROLE_ADMIN'))
    fill({ 이메일: ADMIN, 비밀번호: 'password' })
    await press(button('로그인'))
    await advance(60_000)
    expect(addressOf(app)).toBe(DETAIL)
    expect(valueOf('상품 이름')).toBe('상품 3')
    expect(saves()).toHaveLength(1)
  })
})

describe('삭제가 로그인 필요 응답을 받음', () => {
  it('로그인을 이어 간 뒤 한 번 다시 보내 삭제한다', async () => {
    answerWith(DELETE_ADMIN_PRODUCT, UNAUTHORIZED)
    const app = await openApp(DETAIL)
    await deleteProduct()

    expect(deletions()).toHaveLength(2)
    expect(addressOf(app)).toBe(LIST)
    expect(toasts()).toEqual({ ...NO_TOAST, success: [DELETED] })
  })

  it('로그인을 이어 가지 못했지만 끝나지 않았으면 다시 보내지 않고 확인하지 못했다고 보인다', async () => {
    await openApp(DETAIL)
    answerWith(DELETE_ADMIN_PRODUCT, UNAUTHORIZED)
    handleWith(REISSUE, disconnect)
    await deleteProduct()
    await advance(60_000)

    expect(deletions()).toHaveLength(1)
    expect(alertText()).toBe(DELETE_UNKNOWN_NOTICE)
    expectOpen()
  })

  it('로그인이 끝났으면 로그인 화면으로 가고, 로그인하면 그 상세로 돌아와 삭제를 저절로 보내지 않는다', async () => {
    const app = await openApp(DETAIL)
    answerWith(DELETE_ADMIN_PRODUCT, UNAUTHORIZED)
    handleWith(REISSUE, async () => LOGIN_REFUSED)
    await deleteProduct()
    await advance(60_000)
    expect(screenOf(app).pathname).toBe('/login')
    expect(toasts()).toEqual(NO_TOAST)

    answerWith('/auth/login', loginAnswer(ADMIN, 'ROLE_ADMIN'))
    fill({ 이메일: ADMIN, 비밀번호: 'password' })
    await press(button('로그인'))
    await advance(60_000)
    expect(addressOf(app)).toBe(DETAIL)
    expect(confirmDialog()).toBeNull()
    expect(deletions()).toHaveLength(1)
  })
})

it('고치다가 탭에 다녀오거나 인터넷이 이어져도 다시 조회하지 않고 고치던 값이 남는다', async () => {
  await openApp(DETAIL)
  fill({ '상품 이름': '적던 이름', 설명: '적던 설명' })
  act(() => focusManager.setFocused(false))
  act(() => focusManager.setFocused(true))
  act(() => onlineManager.setOnline(false))
  act(() => onlineManager.setOnline(true))
  await advance(60_000)

  expect(detailRequests()).toHaveLength(1)
  expect(valueOf('상품 이름')).toBe('적던 이름')
  expect(valueOf('설명')).toBe('적던 설명')
})

describe('저장하는 동안 화면을 떠남', () => {
  /** 이름을 고쳐 저장을 누르고 답을 받기 전에 `to`로 옮긴다. 돌려준 함수가 `handler`로 답한다. */
  const leaveWhileSaving = async (to: string, handler: Handler) => {
    const held = hold(UPDATE_ADMIN_PRODUCT)
    held.with(handler)
    const app = await openApp(DETAIL)
    fill({ '상품 이름': '새 이름' })
    await save()
    await go(app, to)
    return { app, release: held.release }
  }

  const toastAction = () =>
    vi.mocked(toast.warning).mock.lastCall?.[1]?.action as { label: string; onClick: (event: unknown) => void }

  it('성공하면 화면을 옮기지 않고 알리고, 보고 있는 목록을 새로 조회한다', async () => {
    const { app, release } = await leaveWhileSaving(LIST, updateInServer)
    expect(hasText('상품 3')).toBe(true)
    await release()

    expect(toasts()).toEqual({ ...NO_TOAST, success: [SAVED] })
    expect(addressOf(app)).toBe(LIST)
    expect(listRequests()).toHaveLength(2)
    expect(hasText('새 이름')).toBe(true)
  })

  it.each<[string, Answer, ReturnType<typeof toasts>]>([
    ['찾을 수 없으면', PRODUCT_NOT_FOUND, { ...NO_TOAST, error: [NOT_FOUND] }],
    [
      '거부되면',
      adminProductErrorAnswer('INVALID_REQUEST', { name: '너무 김' }),
      { ...NO_TOAST, error: ['저장하지 못했습니다.'] },
    ],
    ['권한이 없으면', FORBIDDEN, { ...NO_TOAST, error: ['저장하지 못했습니다.'] }],
    ['결과를 모르면', SERVER_ERROR, { ...NO_TOAST, warning: [UNKNOWN] }],
  ])('%s 다시 보내지 않고 알리며, 보던 화면은 그대로다', async (_, answer, expected) => {
    const { app, release } = await leaveWhileSaving(LIST, async () => answer)
    await release()
    await advance(60_000)

    expect(toasts()).toEqual(expected)
    expect(saves()).toHaveLength(1)
    expect(addressOf(app)).toBe(LIST)
    expect(hasText('상품 3')).toBe(true)
    expect(listRequests()).toHaveLength(2)
  })

  it.each([LIST, `${LIST}?page=1`, `${LIST}/4`])(
    '결과를 모른다는 알림의 상품 목록을 %s에서 누르면 조건 없는 목록을 새로 조회한다',
    async (address) => {
      const { app, release } = await leaveWhileSaving(address, async () => SERVER_ERROR)
      await release()
      expect(toastAction().label).toBe('상품 목록')
      const sent = listRequests().length
      // 답을 잃은 저장이 그사이 처리됐다.
      runAdminProductServer({ ...PRODUCT, name: '늦게 저장된 이름' }, OTHER)

      await act(async () => {
        toastAction().onClick({})
        await vi.advanceTimersByTimeAsync(0)
      })

      expect(addressOf(app)).toBe(LIST)
      expect(listRequests().length).toBeGreaterThan(sent)
      expect(new URL(listRequests().at(-1)!.url, 'http://localhost').search).toBe('')
      expect(hasText('늦게 저장된 이름')).toBe(true)
    },
  )

  it('그사이 다시 연 같은 상품의 칸과 제목은 바뀌지 않는다', async () => {
    const { app, release } = await leaveWhileSaving(LIST, updateInServer)
    await go(app, DETAIL)
    fill({ 설명: '다시 적던 설명' })
    await release()

    expect(toasts()).toEqual({ ...NO_TOAST, success: [SAVED] })
    expect(title()).toBe('상품 3')
    expect(values()).toEqual(['상품 3', '3000', 'ON_SALE', '다시 적던 설명', 'https://example.com/3.jpg'])
    expectOpen()
  })

  it('다른 상품의 상세로 바로 옮기면 앞 상품의 폼을 이어받지 않고, 앞 저장을 다시 보내지 않는다', async () => {
    const { release } = await leaveWhileSaving(`${LIST}/4`, async () => SERVER_ERROR)
    expect(title()).toBe(OTHER.name)
    expect(valueOf('상품 이름')).toBe(OTHER.name)
    expectOpen()

    await release()
    await advance(60_000)
    expect(saves().map(({ url }) => url)).toEqual([expect.stringMatching(/\/admin\/products\/3$/)])
    expect(alertText()).toBeUndefined()
    expect(valueOf('상품 이름')).toBe(OTHER.name)
    expect(toasts()).toEqual({ ...NO_TOAST, warning: [UNKNOWN] })
  })

  it('결과를 모른다는 안내가 보일 때 다른 상품의 상세로 옮기면 안내가 없다', async () => {
    handleWith(UPDATE_ADMIN_PRODUCT, async () => SERVER_ERROR)
    const app = await openApp(DETAIL)
    await save()
    await advance(UNTIL_GIVEN_UP)
    expect(alertText()).toBe(UNKNOWN_NOTICE)
    await go(app, `${LIST}/4`)

    expect(alertText()).toBeUndefined()
    expect(valueOf('상품 이름')).toBe('상품 4')
  })

  it('로그아웃했으면 알리지 않는다', async () => {
    const { release } = await leaveWhileSaving('/', updateInServer)
    act(signOut)
    await release()

    expect(saves()).toHaveLength(1)
    expect(toasts()).toEqual(NO_TOAST)
  })

  it('로그인을 이어 가느라 아직 나가지 못한 저장은 그대로 보내고 결과를 알린다', async () => {
    const held = hold(UPDATE_ADMIN_PRODUCT)
    held.with(async () => UNAUTHORIZED)
    const app = await openApp(DETAIL)
    fill({ '상품 이름': '새 이름' })
    await save()
    await go(app, LIST)
    await held.release()

    expect(saves()).toHaveLength(2)
    expect(toasts()).toEqual({ ...NO_TOAST, success: [SAVED] })
    expect(hasText('새 이름')).toBe(true)
  })
})

describe('삭제하는 동안 화면을 떠남', () => {
  /** 삭제를 확인하고 답을 받기 전에 `to`로 옮긴다. 돌려준 함수가 `handler`로 답한다. */
  const leaveWhileDeleting = async (to: string, handler: Handler) => {
    const held = hold(DELETE_ADMIN_PRODUCT)
    held.with(handler)
    const app = await openApp(DETAIL)
    await deleteProduct()
    await go(app, to)
    return { app, release: held.release }
  }

  it('성공하면 화면을 옮기지 않고 알리고, 보고 있는 목록을 새로 조회한다', async () => {
    const { app, release } = await leaveWhileDeleting(`${LIST}?page=1`, deleteInServer)
    expect(hasText('상품 3')).toBe(true)
    await release()

    expect(toasts()).toEqual({ ...NO_TOAST, success: [DELETED] })
    expect(addressOf(app)).toBe(`${LIST}?page=1`)
    expect(listRequests()).toHaveLength(2)
    expect(hasText('상품 3')).toBe(false)
  })

  it('떠난 뒤 나간 목록 조회가 삭제보다 늦게 답해도 삭제한 뒤 조회한 목록이 보인다', async () => {
    const oldList = hold(GET_ADMIN_PRODUCTS)
    oldList.with(async () => adminProductPageAnswer([OTHER, PRODUCT]))
    const { release } = await leaveWhileDeleting(LIST, deleteInServer)
    await release()
    await oldList.release()

    expect(listRequests()).toHaveLength(2)
    expect(hasText('상품 4')).toBe(true)
    expect(hasText('상품 3')).toBe(false)
  })

  it.each<[string, Answer, ReturnType<typeof toasts>]>([
    ['찾을 수 없으면', PRODUCT_NOT_FOUND, { ...NO_TOAST, error: [NOT_FOUND] }],
    ['권한이 없으면', FORBIDDEN, { ...NO_TOAST, error: ['삭제하지 못했습니다.'] }],
    ['결과를 모르면', SERVER_ERROR, { ...NO_TOAST, warning: [DELETE_UNKNOWN] }],
  ])('%s 다시 보내지 않고 알리며, 보던 화면은 그대로다', async (_, answer, expected) => {
    const { app, release } = await leaveWhileDeleting(LIST, async () => answer)
    await release()
    await advance(60_000)

    expect(toasts()).toEqual(expected)
    expect(deletions()).toHaveLength(1)
    expect(addressOf(app)).toBe(LIST)
    expect(hasText('상품 4')).toBe(true)
    expect(listRequests()).toHaveLength(2)
  })

  it('다른 상품의 상세로 바로 옮기면 그 화면은 그대로이고 그 상품을 삭제하지 않는다', async () => {
    const { app, release } = await leaveWhileDeleting(`${LIST}/4`, deleteInServer)
    expectOpen()
    fill({ '상품 이름': '적던 이름' })
    await release()
    await advance(60_000)

    expect(deletions().map(({ url }) => url)).toEqual([expect.stringMatching(/\/admin\/products\/3$/)])
    expect(toasts()).toEqual({ ...NO_TOAST, success: [DELETED] })
    expect(addressOf(app)).toBe(`${LIST}/4`)
    expect(valueOf('상품 이름')).toBe('적던 이름')
  })
})

it('확인 창이 열렸을 때 다른 상품의 상세로 옮기면 창이 없다', async () => {
  const app = await openApp(DETAIL)
  await press(button('삭제'))
  await go(app, `${LIST}/4`)

  expect(title()).toBe('상품 4')
  expect(confirmDialog()).toBeNull()
})
