import { act, screen, within } from '@testing-library/react'
import { focusManager, notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GET_ADMIN_REFUNDS,
  adminRefundErrorAnswer,
  adminRefundOf,
  adminRefundPageAnswer,
  refundsAnswerInServer,
  runAdminRefundServer,
} from '../../test/adminRefunds'
import { advance, button, fill, goBack, loggedText, openApp, press, refresh, screenOf, type App } from '../../test/app'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { runCartServer } from '../../test/cart'
import { answerAsMember, loginAnswer, signIn, signOut } from '../../test/member'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN = 'admin@example.com'
const LIST = '/admin/refunds'
const REISSUE = '/auth/reissue'
const FAILED = '환불을 불러오지 못했습니다.'
const WRONG_ADDRESS = '주소가 잘못됐습니다.'
const NOT_COMPLETED = '결제사의 거절 없이 완료되지 않음'
const PG_REJECTED = '결제사가 거절함'
/** 처음 부른 뒤 3번 다시 부를 때까지 */
const UNTIL_GIVEN_UP = 9_000
const SERVER_ERROR = adminRefundErrorAnswer('INTERNAL_ERROR')
const UNAUTHORIZED = adminRefundErrorAnswer('UNAUTHORIZED')

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
/** 번호가 1부터 `count`까지인 환불. 번호가 클수록 늦게 열렸다 */
const refundsUpTo = (count: number) => range(1, count).map((refundId) => adminRefundOf(refundId))

const refundRequests = () => sentRequests().filter(({ url }) => url.includes('/admin/refunds'))
/** 보낸 요청마다의 메서드와 `page` */
const sentPages = () =>
  refundRequests().map(({ method, url }) => [method, new URL(url, 'http://localhost').searchParams.get('page')])
const reissues = () => sentRequests().filter(({ url }) => url.endsWith(REISSUE))

const link = (name: string) => screen.getByRole('link', { name })
const rows = () => screen.queryAllByRole('listitem')
const shownRefundIds = () => rows().map((row) => Number(within(row).getByText(/^주문 \d+$/).textContent.slice(3)) - 100)
/** 환불마다 보이는 이유와 거절 사유 */
const shownReasons = () => rows().map((row) => row.querySelector('p')?.textContent)
const isLoading = () => screen.queryByRole('status', { name: '불러오는 중' }) !== null
const addressOf = (app: App) => {
  const { pathname, search } = screenOf(app)
  return pathname + search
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

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  runCartServer()
  signIn(ADMIN, 'ROLE_ADMIN')
  answerAsMember()
  runAdminRefundServer(...refundsUpTo(45))
})

afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('환불', () => {
  it('전체 수와 환불마다 주문 번호·환불 금액·열린 때·결제 번호·이유가 받은 순서대로 보인다', async () => {
    const openedAt = new Date(2027, 0, 1, 9, 30).toISOString()
    answerWith(
      GET_ADMIN_REFUNDS,
      adminRefundPageAnswer([
        adminRefundOf(3, { refundedAmount: 12_000, openedAt }),
        adminRefundOf(1),
        adminRefundOf(2, { orderId: 101 }),
      ]),
    )
    await openApp(LIST)

    expect(screen.getByText('환불 3건')).toBeTruthy()
    expect(rows().map((row) => within(row).getByText(/^결제 번호/).textContent)).toEqual([
      '결제 번호 pay-3',
      '결제 번호 pay-1',
      '결제 번호 pay-2',
    ])
    const first = within(rows()[0])
    for (const text of ['주문 103', '12,000원', '2027.01.01 09:30', NOT_COMPLETED]) {
      expect(first.getByText(text)).toBeTruthy()
    }
    expect(screen.queryByRole('link', { name: /주문 \d/ })).toBeNull()
  })

  it('결제사가 거절했으면 거절 사유를 받은 문장 그대로 붙이고, 사유가 없으면 이유만 보인다', async () => {
    const rejectReason = '취소 기한이 지난 결제입니다. (code: EXCEED_CANCEL_PERIOD) '
    runAdminRefundServer(
      adminRefundOf(1, { reviewReason: 'PG_REJECTED', rejectReason }),
      adminRefundOf(2, { reviewReason: 'PG_REJECTED', rejectReason: null }),
    )
    await openApp(LIST)

    expect(shownReasons()[0]).toBe(`${PG_REJECTED}: ${rejectReason}`)
    expect(shownReasons()[1]).toBe(PG_REJECTED)
  })

  it('결제사의 거절이 아닌데 실려 온 거절 사유는 보이지 않는다', async () => {
    runAdminRefundServer(adminRefundOf(1, { rejectReason: '실려 온 사유' }))
    await openApp(LIST)

    expect(shownReasons()[0]).toBe(NOT_COMPLETED)
    expect(screen.queryByText(/실려 온 사유/)).toBeNull()
  })

  it('목록을 열고 오래 두어도 운영자 환불은 나가지 않는다', async () => {
    await openApp(LIST)
    await advance(60_000)

    expect(sentPages()).toEqual([['GET', null]])
  })
})

describe('페이지', () => {
  it('45건을 세 페이지로 넘겨 보고, 넘길 때마다 주소가 바뀌고 화면의 맨 위로 올라간다', async () => {
    const app = await openApp(LIST)
    const pages = within(screen.getByRole('navigation', { name: '페이지 이동' })).getAllByRole('link')
    expect(pages.map(({ textContent }) => textContent)).toEqual(['1', '2', '3', '다음'])
    expect(screen.getByText('환불 45건')).toBeTruthy()
    expect(shownRefundIds()).toEqual(range(1, 20))
    expect(window.scrollTo).not.toHaveBeenCalled()

    await press(link('다음'))
    expect(addressOf(app)).toBe(`${LIST}?page=2`)
    expect(shownRefundIds()).toEqual(range(21, 40))
    expect(window.scrollTo).toHaveBeenCalledTimes(1)

    await press(link('3'))
    expect(addressOf(app)).toBe(`${LIST}?page=3`)
    expect(shownRefundIds()).toEqual(range(41, 45))

    await press(link('1'))
    expect(addressOf(app)).toBe(LIST)
    expect(shownRefundIds()).toEqual(range(1, 20))
  })

  it('새로고침하거나 탭으로 돌아오면 그 페이지를 새로 조회한다', async () => {
    const app = await openApp(`${LIST}?page=2`)
    runAdminRefundServer(...refundsUpTo(22))
    await refresh(app)
    expect(shownRefundIds()).toEqual([21, 22])

    runAdminRefundServer(...refundsUpTo(21))
    await returnToTab()
    expect(shownRefundIds()).toEqual([21])
    expect(sentPages()).toEqual(Array(3).fill(['GET', '2']))
  })

  it('탭으로 돌아와 다시 조회하는 동안에는 앞서 받은 환불을 그대로 둔다', async () => {
    await openApp(LIST)
    answerWith(GET_ADMIN_REFUNDS, NO_ANSWER)
    await returnToTab()

    expect(refundRequests()).toHaveLength(2)
    expect(isLoading()).toBe(false)
    expect(shownRefundIds()).toEqual(range(1, 20))
  })

  it('뒤로 가기와 앞으로 가기로 오가면 그 페이지를 새로 조회한다', async () => {
    const app = await openApp(LIST)
    await press(link('2'))
    runAdminRefundServer(...refundsUpTo(21))

    await goBack(app)
    expect(addressOf(app)).toBe(LIST)
    expect(screen.getByText('환불 21건')).toBeTruthy()
    expect(shownRefundIds()).toEqual(range(1, 20))

    await goForward(app)
    expect(addressOf(app)).toBe(`${LIST}?page=2`)
    expect(shownRefundIds()).toEqual([21])
    expect(sentPages()).toEqual([null, '2', null, '2'].map((page) => ['GET', page]))
  })

  it('지금 페이지의 번호를 누르면 불러오는 중부터 다시 조회한다', async () => {
    await openApp(`${LIST}?page=2`)
    answerWith(GET_ADMIN_REFUNDS, NO_ANSWER)
    await press(link('2'))

    expect(sentPages()).toEqual(Array(2).fill(['GET', '2']))
    expect(isLoading()).toBe(true)
    expect(rows()).toHaveLength(0)
  })

  it.each(['0', '-1', 'abc', '1.5'])('잘못된 페이지 번호 %s도 그대로 보내고, 거부되면 주소가 잘못됐다고 보인다', async (page) => {
    const app = await openApp(`${LIST}?page=${page}`)
    await advance(60_000)
    expect(sentPages()).toEqual([['GET', page]])
    expect(screen.getByText(WRONG_ADDRESS)).toBeTruthy()
    expect(rows()).toHaveLength(0)

    await press(link('첫 페이지로'))
    expect(addressOf(app)).toBe(LIST)
    expect(shownRefundIds()).toEqual(range(1, 20))
  })
})

describe('환불이 없음', () => {
  it('대상이 없으면 없다고 보인다', async () => {
    runAdminRefundServer()
    await openApp(LIST)

    expect(screen.getByText('운영자 환불할 환불이 없습니다.')).toBeTruthy()
    expect(screen.queryByText(/^환불 \d+건$/)).toBeNull()
    expect(screen.queryByRole('link', { name: '첫 페이지로' })).toBeNull()
  })

  it('지금 페이지만 비었으면 그렇다고 알리고 첫 페이지로 갈 수 있다', async () => {
    const app = await openApp(`${LIST}?page=4`)
    expect(screen.getByText('이 페이지에는 환불이 없습니다.')).toBeTruthy()
    expect(screen.queryByText(/^환불 \d+건$/)).toBeNull()

    await press(link('첫 페이지로'))
    expect(addressOf(app)).toBe(LIST)
    expect(shownRefundIds()).toEqual(range(1, 20))
  })
})

describe('불러오기 실패', () => {
  it.each<[string, Handler]>([
    ['응답 없음', disconnect],
    ['서버 오류', async () => SERVER_ERROR],
  ])('%s이면 3번 다시 부른 뒤 알리고, 다시 불러오기를 누르면 불러오는 중부터 새로 조회한다', async (_, fail) => {
    handleWith(GET_ADMIN_REFUNDS, fail)
    await openApp(LIST)
    await advance(UNTIL_GIVEN_UP - 1)
    expect(isLoading()).toBe(true)

    await advance(1)
    expect(refundRequests()).toHaveLength(4)
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(isLoading()).toBe(false)

    answerWith(GET_ADMIN_REFUNDS, NO_ANSWER)
    await press(button('다시 불러오기'))
    expect(isLoading()).toBe(true)
    expect(screen.queryByText(FAILED)).toBeNull()

    handleWith(GET_ADMIN_REFUNDS, refundsAnswerInServer)
    await advance(13_000)
    expect(shownRefundIds()).toEqual(range(1, 20))
  })

  it('한 번 받은 뒤의 조회가 끝내 실패하면 앞서 받은 환불과 전체 수는 보이지 않는다', async () => {
    await openApp(LIST)
    handleWith(GET_ADMIN_REFUNDS, async () => SERVER_ERROR)
    await returnToTab()
    await advance(UNTIL_GIVEN_UP)

    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(button('다시 불러오기')).toBeTruthy()
    expect(rows()).toHaveLength(0)
    expect(screen.queryByText('환불 45건')).toBeNull()
    expect(screen.queryByRole('navigation', { name: '페이지 이동' })).toBeNull()
  })
})

describe('계약 밖의 응답', () => {
  it.each<[string, Answer]>([
    ['모르는 이유가 섞임', adminRefundPageAnswer([adminRefundOf(1), { ...adminRefundOf(2), reviewReason: 'ON_HOLD' }])],
    ['목록의 계약에 없는 code', adminRefundErrorAnswer('REFUND_NOT_FOUND', { memo: '받은 값' })],
  ])('%s이면 다시 부르지 않고 오류 화면을 보이며, console에 토큰과 받은 값 없이 남긴다', async (_, answer) => {
    handleWith(GET_ADMIN_REFUNDS, async () => answer)
    await openApp(LIST)
    await advance(60_000)

    expect(refundRequests()).toHaveLength(1)
    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(rows()).toHaveLength(0)
    const logged = vi.mocked(console.error).mock.calls
    expect(logged).toHaveLength(1)
    expect(loggedText(logged)).not.toMatch(/test-access-token|ON_HOLD|받은 값|pay-1/)
  })
})

describe('권한', () => {
  it('로그인하지 않았으면 로그인 화면이 보이고 환불을 조회하지 않는다', async () => {
    signOut()
    const app = await openApp(LIST)

    expect(screenOf(app).pathname).toBe('/login')
    expect(refundRequests()).toHaveLength(0)
  })

  it('운영자가 아니면 권한이 없다고 보이고 환불을 조회하지 않는다', async () => {
    signIn('buyer@example.com')
    await openApp(LIST)

    expect(screen.getByText('권한이 없습니다')).toBeTruthy()
    expect(refundRequests()).toHaveLength(0)
  })

  it('화면을 연 뒤 권한이 없다는 응답을 받으면 다시 부르지 않고 권한이 없다고 보인다', async () => {
    await openApp(LIST)
    handleWith(GET_ADMIN_REFUNDS, async () => adminRefundErrorAnswer('FORBIDDEN'))
    await press(link('2'))
    await advance(60_000)

    expect(refundRequests()).toHaveLength(2)
    expect(screen.getByText('권한이 없습니다')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '환불 관리' })).toBeNull()
  })
})

describe('로그인 필요 응답', () => {
  /** 화면을 열며 보낸 재발급이 끝난 뒤, 2페이지의 조회가 `answers`를 받게 한다. */
  const openThenReject = async (...answers: Answer[]) => {
    const app = await openApp(LIST)
    answerWith(GET_ADMIN_REFUNDS, ...answers)
    return { app, reissued: reissues().length }
  }

  it('로그인을 이어 간 뒤 한 번 다시 보내 환불을 보인다', async () => {
    const { reissued } = await openThenReject(UNAUTHORIZED)
    await press(link('2'))

    expect(reissues()).toHaveLength(reissued + 1)
    expect(sentPages().slice(1)).toEqual(Array(2).fill(['GET', '2']))
    expect(shownRefundIds()).toEqual(range(21, 40))
  })

  it('다시 보낸 것도 로그인 필요 응답을 받으면 더 부르지 않고 불러오지 못했다고 보인다', async () => {
    await openThenReject(UNAUTHORIZED, UNAUTHORIZED)
    await press(link('2'))
    await advance(60_000)

    expect(refundRequests()).toHaveLength(3)
    expect(screen.getByText(FAILED)).toBeTruthy()
  })

  it('로그인을 이어 가는 요청의 답을 받지 못하면 다시 부르지 않고 불러오지 못했다고 보인다', async () => {
    const { reissued } = await openThenReject(UNAUTHORIZED)
    handleWith(REISSUE, disconnect)
    await press(link('2'))
    await advance(UNTIL_GIVEN_UP)
    expect(reissues()).toHaveLength(reissued + 4)
    expect(screen.getByText(FAILED)).toBeTruthy()

    await advance(60_000)
    expect(refundRequests()).toHaveLength(2)
  })

  it('로그인이 끝났으면 다시 보내지 않고 로그인 화면으로 가며, 로그인하면 보던 페이지로 돌아온다', async () => {
    const { app } = await openThenReject(UNAUTHORIZED)
    handleWith(REISSUE, async () => ({ status: 401, body: { code: 'REFRESH_TOKEN_REJECTED', message: '실패', data: null } }))
    await press(link('2'))
    await advance(60_000)
    expect(refundRequests()).toHaveLength(2)
    expect(screenOf(app).pathname).toBe('/login')

    answerWith('/auth/login', loginAnswer(ADMIN, 'ROLE_ADMIN'))
    fill({ 이메일: ADMIN, 비밀번호: 'password' })
    await press(button('로그인'))
    expect(addressOf(app)).toBe(`${LIST}?page=2`)
    expect(shownRefundIds()).toEqual(range(21, 40))
  })
})
