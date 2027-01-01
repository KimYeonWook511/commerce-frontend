import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager } from '@tanstack/react-query'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminRefundRetryResult } from '../../api/admin/refunds'
import {
  GET_ADMIN_REFUNDS,
  RETRY_ADMIN_REFUND,
  adminRefundErrorAnswer,
  adminRefundOf,
  adminRefundPageAnswer,
  adminRefundRetryAnswer,
  completeInServer,
  refundsAnswerInServer,
  retryAnswerInServer,
  runAdminRefundServer,
  setRetryResult,
} from '../../test/adminRefunds'
import { delayAnswer } from '../../test/adminStocks'
import { advance, button, fill, goBack, loggedText, openApp, press, refresh, screenOf, type App } from '../../test/app'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { runCartServer } from '../../test/cart'
import { answerAsMember, loginAnswer, signIn, signOut } from '../../test/member'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const ADMIN = 'admin@example.com'
const OTHER_ADMIN = 'other@example.com'
const LIST = '/admin/refunds'
const REISSUE = '/auth/reissue'
const FAILED = '환불을 불러오지 못했습니다.'
const WRONG_ADDRESS = '주소가 잘못됐습니다.'
const NOT_COMPLETED = '결제사의 거절 없이 완료되지 않음'
const PG_REJECTED = '결제사가 거절함'
const NO_PERMISSION = '권한이 없습니다'
/** 처음 부른 뒤 3번 다시 부를 때까지 */
const UNTIL_GIVEN_UP = 9_000
const SERVER_ERROR = adminRefundErrorAnswer('INTERNAL_ERROR')
const UNAUTHORIZED = adminRefundErrorAnswer('UNAUTHORIZED')
const FORBIDDEN = adminRefundErrorAnswer('FORBIDDEN')
const LOGIN_REFUSED: Answer = { status: 401, body: { code: 'REFRESH_TOKEN_REJECTED', message: '실패', data: null } }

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
  for (const show of [toast.success, toast.warning, toast.error]) vi.mocked(show).mockReset()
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

    expect(screen.getByText(NO_PERMISSION)).toBeTruthy()
    expect(refundRequests()).toHaveLength(0)
  })

  it('화면을 연 뒤 권한이 없다는 응답을 받으면 다시 부르지 않고 권한이 없다고 보인다', async () => {
    await openApp(LIST)
    handleWith(GET_ADMIN_REFUNDS, async () => FORBIDDEN)
    await press(link('2'))
    await advance(60_000)

    expect(refundRequests()).toHaveLength(2)
    expect(screen.getByText(NO_PERMISSION)).toBeTruthy()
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
    handleWith(REISSUE, async () => LOGIN_REFUSED)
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

const listRequests = () => refundRequests().filter(({ method }) => method === 'GET')
/** 운영자 환불을 보낸 환불의 번호 */
const retriedIds = () =>
  refundRequests()
    .filter(({ method }) => method === 'POST')
    .map(({ url }) => Number(/\/refunds\/(\d+)\/retry$/.exec(url)?.[1]))

const requestButton = (refundId: number) => button(`주문 ${100 + refundId} 운영자 환불`)
const dialog = () => screen.queryByRole<HTMLDialogElement>('dialog', { name: '운영자 환불을 요청할까요?' })
const inDialog = (name: string) => within(dialog()!).getByRole('button', { name })
const openDialog = (refundId: number) => press(requestButton(refundId))
/** 확인 창까지 확인해 보낸다. */
const requestRefund = async (refundId: number) => {
  await openDialog(refundId)
  await press(inDialog('운영자 환불'))
}

/** 알린 순서는 종류 안에서만 지켜진다. */
const shownToasts = () =>
  (['success', 'warning', 'error'] as const).flatMap((kind) =>
    vi.mocked(toast[kind]).mock.calls.map(([message, { description, duration } = {}]) => ({
      kind,
      message,
      ...(description !== undefined && { description }),
      ...(duration !== undefined && { duration }),
    })),
  )
const actionOfUnknown = () =>
  vi.mocked(toast.warning).mock.lastCall?.[1]?.action as { label: string; onClick: (event: unknown) => void } | undefined

const completedToast = (orderId: number) => ({ kind: 'success', message: `주문 ${orderId}의 환불이 완료됐습니다.` })
const pendingToast = (orderId: number, description: string) => ({
  kind: 'warning',
  message: `주문 ${orderId}의 환불이 아직 완료되지 않았습니다.`,
  description,
  duration: 10_000,
})
const unknownToast = (orderId: number) => ({
  kind: 'warning',
  message: `주문 ${orderId}의 환불이 완료됐는지 확인하지 못했습니다.`,
  description: '환불 관리에 남아 있으면 다시 요청할 수 있습니다.',
  duration: 10_000,
})
const errorToast = (message: string) => ({ kind: 'error', message, duration: 10_000 })

const COMPLETED: AdminRefundRetryResult = { kind: 'completed' }
const REJECT_REASON = '취소 기한이 지난 결제입니다. (code: EXCEED_CANCEL_PERIOD)'
const REJECTED: AdminRefundRetryResult = { kind: 'pending', reviewReason: 'PG_REJECTED', rejectReason: REJECT_REASON }
const UNANSWERED: AdminRefundRetryResult = { kind: 'pending', reviewReason: 'NOT_COMPLETED', rejectReason: null }

/** 다음 운영자 환불의 답을 돌려준 함수를 부를 때까지 늦춘다. 서버에는 답할 때 반영된다. */
const holdNextRetry = (handler: Handler = retryAnswerInServer) => {
  const release = delayAnswer(RETRY_ADMIN_REFUND, handler, 'answer')
  return async () => {
    release()
    await advance(0)
  }
}

const go = async ({ router }: App, to: string) => {
  await act(async () => {
    await router.navigate(to)
  })
  await advance(0)
}

describe('운영자 환불의 확인 창', () => {
  it('주문 번호, 환불 금액, 결제 번호, 열린 때, 이유를 보이고, 확인해야 그 환불로 한 번 보낸다', async () => {
    const openedAt = new Date(2027, 0, 1, 9, 30).toISOString()
    runAdminRefundServer(
      adminRefundOf(1),
      adminRefundOf(2, { refundedAmount: 12_000, openedAt, reviewReason: 'PG_REJECTED', rejectReason: REJECT_REASON }),
    )
    await openApp(LIST)
    await openDialog(2)

    const rowsInDialog = [...dialog()!.querySelectorAll('dl > div')].map(({ children }) =>
      [...children].map(({ textContent }) => textContent),
    )
    expect(rowsInDialog).toEqual([
      ['주문 번호', '102'],
      ['환불 금액', '12,000원'],
      ['결제 번호', 'pay-2'],
      ['열린 때', '2027.01.01 09:30'],
      ['이유', `${PG_REJECTED}: ${REJECT_REASON}`],
    ])
    expect(retriedIds()).toEqual([])

    await press(inDialog('운영자 환불'))
    expect(dialog()).toBeNull()
    expect(retriedIds()).toEqual([2])
  })

  it.each([
    ['취소를 누르면', () => press(inDialog('취소'))],
    [
      'Esc로 닫으면',
      async () => {
        dialog()!.close()
        await advance(0)
      },
    ],
  ])('%s 보내지 않는다', async (_, close) => {
    await openApp(LIST)
    await openDialog(1)
    await close()
    await advance(60_000)

    expect(dialog()).toBeNull()
    expect(retriedIds()).toEqual([])
    expect(requestButton(1).disabled).toBe(false)
  })

  it('여는 동안 목록이 바뀌어도 연 때의 환불을 보이고 그 환불로 보낸다', async () => {
    await openApp(LIST)
    await openDialog(1)
    completeInServer(1)
    await returnToTab()
    expect(shownRefundIds()).toEqual(range(2, 21))
    expect(within(dialog()!).getByText('pay-1')).toBeTruthy()

    await press(inDialog('운영자 환불'))
    expect(retriedIds()).toEqual([1])
    expect(shownToasts()).toEqual([completedToast(101)])
  })
})

describe('운영자 환불의 결과', () => {
  it('완료를 받으면 알리고, 새로 조회한 목록에서 그 환불이 사라진다', async () => {
    await openApp(LIST)
    await requestRefund(3)

    expect(shownToasts()).toEqual([completedToast(103)])
    expect(listRequests()).toHaveLength(2)
    expect(shownRefundIds()).toEqual([1, 2, ...range(4, 21)])
    expect(screen.getByText('환불 44건')).toBeTruthy()
  })

  it('완료를 받아도 새로 조회한 목록에 있으면 그대로 보인다', async () => {
    answerWith(RETRY_ADMIN_REFUND, adminRefundRetryAnswer(3, COMPLETED))
    await openApp(LIST)
    await requestRefund(3)

    expect(shownToasts()).toEqual([completedToast(103)])
    expect(shownRefundIds()).toContain(3)
  })

  it.each<[string, AdminRefundRetryResult, string]>([
    ['결제사의 거절 없이 완료되지 않았으면', UNANSWERED, NOT_COMPLETED],
    ['결제사가 거절했으면', REJECTED, `${PG_REJECTED}: ${REJECT_REASON}`],
    ['결제사가 거절했고 사유가 없으면', { ...REJECTED, rejectReason: null }, PG_REJECTED],
  ])('%s 완료되지 않았다는 것과 이유를 알리고, 이번 이유가 목록에도 보이며 다시 눌러 완료할 수 있다', async (_, result, reason) => {
    runAdminRefundServer(
      adminRefundOf(1, { reviewReason: 'PG_REJECTED', rejectReason: '지난번 사유' }),
      adminRefundOf(2),
    )
    setRetryResult(1, result)
    await openApp(LIST)
    await requestRefund(1)
    await advance(60_000)

    expect(shownToasts()).toEqual([pendingToast(101, reason)])
    expect(shownReasons()).toEqual([reason, NOT_COMPLETED])
    expect(retriedIds()).toEqual([1])

    setRetryResult(1, COMPLETED)
    await requestRefund(1)
    expect(shownToasts()).toContainEqual(completedToast(101))
    expect(shownRefundIds()).toEqual([2])
  })

  it('결제사의 거절이 아닌데 실려 온 거절 사유는 알리지 않는다', async () => {
    answerWith(RETRY_ADMIN_REFUND, adminRefundRetryAnswer(1, UNANSWERED, { rejectReason: '실려 온 사유' }))
    await openApp(LIST)
    await requestRefund(1)

    expect(shownToasts()).toEqual([pendingToast(101, NOT_COMPLETED)])
  })

  it('목록에 남아 있어도 서버에서 이미 완료된 환불이면 완료했다고 알린다', async () => {
    await openApp(LIST)
    setRetryResult(1, REJECTED)
    completeInServer(1)
    await requestRefund(1)

    expect(shownToasts()).toEqual([completedToast(101)])
    expect(shownRefundIds()).toEqual(range(2, 21))
  })

  it.each(['REFUND_NOT_FOUND', 'REFUND_NOT_RETRYABLE', 'INVALID_REQUEST'])(
    '%s로 거부되면 운영자 환불할 수 없는 환불이라고 알리고 목록을 새로 조회한다',
    async (code) => {
      answerWith(RETRY_ADMIN_REFUND, adminRefundErrorAnswer(code))
      await openApp(LIST)
      runAdminRefundServer(...refundsUpTo(2))
      await requestRefund(1)

      expect(shownToasts()).toEqual([errorToast('주문 101: 운영자 환불할 수 없는 환불입니다.')])
      expect(shownRefundIds()).toEqual([1, 2])
    },
  )

  it('마지막 환불이 완료돼 지금 페이지가 비면 그렇다고 알리고 첫 페이지로 갈 수 있다', async () => {
    runAdminRefundServer(...refundsUpTo(21))
    const app = await openApp(`${LIST}?page=2`)
    await requestRefund(21)
    expect(shownToasts()).toEqual([completedToast(121)])
    expect(screen.getByText('이 페이지에는 환불이 없습니다.')).toBeTruthy()

    await press(link('첫 페이지로'))
    expect(addressOf(app)).toBe(LIST)
    expect(shownRefundIds()).toEqual(range(1, 20))
  })

  it('끝난 뒤의 새 조회가 실패하면 앞서 받은 환불과 버튼 없이 불러오지 못했다고 보인다', async () => {
    await openApp(LIST)
    handleWith(GET_ADMIN_REFUNDS, async () => SERVER_ERROR)
    await requestRefund(1)
    await openDialog(2)
    await advance(UNTIL_GIVEN_UP)

    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /운영자 환불$/ })).toBeNull()
  })
})

describe('운영자 환불의 답을 기다리는 동안', () => {
  it('확인을 두 번 눌러도 한 번만 보내고, 그 환불의 버튼만 막히며 결과를 한 번만 알린다', async () => {
    const release = holdNextRetry()
    await openApp(LIST)
    await openDialog(1)
    const confirm = inDialog('운영자 환불')
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await advance(0)
    expect(requestButton(1).disabled).toBe(true)
    await press(requestButton(1))
    expect(dialog()).toBeNull()

    await requestRefund(2)
    expect(retriedIds()).toEqual([1, 2])
    expect(shownToasts()).toEqual([completedToast(102)])
    expect(requestButton(1).disabled).toBe(true)
    expect(requestButton(3).disabled).toBe(false)

    await release()
    expect(retriedIds()).toEqual([1, 2])
    expect(shownToasts()).toEqual([completedToast(102), completedToast(101)])
    expect(shownRefundIds()).toEqual(range(3, 22))
  })

  it('다른 화면에 다녀와도 그 환불의 버튼이 막혀 있고, 답이 오면 다시 열린다', async () => {
    setRetryResult(1, UNANSWERED)
    const release = holdNextRetry()
    const app = await openApp(LIST)
    await requestRefund(1)
    await go(app, '/cart')
    await go(app, LIST)
    expect(requestButton(1).disabled).toBe(true)
    expect(requestButton(2).disabled).toBe(false)

    await release()
    expect(requestButton(1).disabled).toBe(false)
    expect(retriedIds()).toEqual([1])
  })
})

describe('운영자 환불의 결과를 모름', () => {
  it.each<[string, Handler]>([
    ['연결이 끊기면', disconnect],
    ['30초 동안 답이 없으면', async () => NO_ANSWER],
    ['서버 오류면', async () => SERVER_ERROR],
    ['계약에 없는 code면', async () => adminRefundErrorAnswer('SOMETHING_NEW', { memo: '받은 값' })],
    ['다른 환불의 응답이면', async () => adminRefundRetryAnswer(2, COMPLETED)],
    ['환불 상태를 읽을 수 없으면', async () => adminRefundRetryAnswer(1, COMPLETED, { refundStatus: '받은 값' })],
    ['진행 중인데 이유가 없으면', async () => adminRefundRetryAnswer(1, UNANSWERED, { reviewReason: null })],
  ])('%s 확인하지 못했다고 알리고, 1분이 지나도 저절로 보내지 않으며 다시 눌러 완료할 수 있다', async (_, handler) => {
    answerWith(RETRY_ADMIN_REFUND, handler)
    await openApp(LIST)
    await requestRefund(1)
    await advance(90_000)

    expect(shownToasts()).toEqual([unknownToast(101)])
    expect(actionOfUnknown()).toBeUndefined()
    expect(retriedIds()).toEqual([1])
    expect(listRequests()).toHaveLength(2)
    expect(loggedText(vi.mocked(console.error).mock.calls)).not.toMatch(/test-access-token|받은 값|SOMETHING_NEW/)

    await requestRefund(1)
    expect(retriedIds()).toEqual([1, 1])
    expect(shownToasts()).toContainEqual(completedToast(101))
    expect(shownRefundIds()).toEqual(range(2, 21))
  })

  it('답을 잃었지만 서버가 완료했으면 새로 조회한 목록에서 사라진다', async () => {
    answerWith(RETRY_ADMIN_REFUND, async (request) => {
      await retryAnswerInServer(request)
      return SERVER_ERROR
    })
    await openApp(LIST)
    await requestRefund(1)

    expect(shownToasts()).toEqual([unknownToast(101)])
    expect(shownRefundIds()).toEqual(range(2, 21))
  })
})

describe('운영자 환불의 권한', () => {
  it('권한이 없다는 답을 받으면 알림 대신 권한이 없다고 보이고, 탭으로 돌아와도 그대로다', async () => {
    answerWith(RETRY_ADMIN_REFUND, FORBIDDEN)
    await openApp(LIST)
    await requestRefund(1)
    expect(screen.getByText(NO_PERMISSION)).toBeTruthy()

    await returnToTab()
    expect(screen.getByText(NO_PERMISSION)).toBeTruthy()
    expect(rows()).toHaveLength(0)
    expect(shownToasts()).toEqual([])
    expect(retriedIds()).toEqual([1])
  })
})

describe('운영자 환불이 로그인 필요 응답을 받음', () => {
  it('로그인을 이어 간 뒤 한 번 다시 보내 결과를 알린다', async () => {
    const app = await openApp(LIST)
    const reissued = reissues().length
    answerWith(RETRY_ADMIN_REFUND, UNAUTHORIZED)
    await requestRefund(1)

    expect(reissues()).toHaveLength(reissued + 1)
    expect(retriedIds()).toEqual([1, 1])
    expect(shownToasts()).toEqual([completedToast(101)])
    expect(addressOf(app)).toBe(LIST)
  })

  it('다시 보낸 것도 로그인 필요 응답을 받으면 더 보내지 않고 확인하지 못했다고 알린다', async () => {
    await openApp(LIST)
    answerWith(RETRY_ADMIN_REFUND, UNAUTHORIZED, UNAUTHORIZED)
    await requestRefund(1)
    await advance(60_000)

    expect(retriedIds()).toEqual([1, 1])
    expect(shownToasts()).toEqual([unknownToast(101)])
  })

  it('로그인이 끝났으면 다시 보내지 않고 로그인 화면으로 가며, 로그인해 돌아와도 저절로 보내지 않는다', async () => {
    const app = await openApp(`${LIST}?page=2`)
    answerWith(RETRY_ADMIN_REFUND, UNAUTHORIZED)
    handleWith(REISSUE, async () => LOGIN_REFUSED)
    await requestRefund(21)
    await advance(60_000)
    expect(screenOf(app).pathname).toBe('/login')

    answerWith('/auth/login', loginAnswer(ADMIN, 'ROLE_ADMIN'))
    fill({ 이메일: ADMIN, 비밀번호: 'password' })
    await press(button('로그인'))
    await advance(60_000)
    expect(addressOf(app)).toBe(`${LIST}?page=2`)
    expect(shownRefundIds()).toEqual(range(21, 40))
    expect(requestButton(21).disabled).toBe(false)
    expect(dialog()).toBeNull()
    expect(retriedIds()).toEqual([21])
    expect(shownToasts()).toEqual([])
  })
})

describe('운영자 환불의 답을 기다리는 동안 화면을 떠남', () => {
  /** 1번 환불을 보내고 답을 받기 전에 장바구니로 옮긴다. 돌려준 `release`가 `handler`로 답한다. */
  const leaveWhileRequesting = async (handler?: Handler) => {
    const app = await openApp(LIST)
    const release = holdNextRetry(handler)
    await requestRefund(1)
    await go(app, '/cart')
    return { app, release }
  }

  it.each<[string, Handler, object]>([
    ['완료', retryAnswerInServer, completedToast(101)],
    [
      '진행 중',
      async () => adminRefundRetryAnswer(1, REJECTED),
      pendingToast(101, `${PG_REJECTED}: ${REJECT_REASON}`),
    ],
    [
      '거부',
      async () => adminRefundErrorAnswer('REFUND_NOT_RETRYABLE'),
      errorToast('주문 101: 운영자 환불할 수 없는 환불입니다.'),
    ],
    ['권한 없음', async () => FORBIDDEN, errorToast('주문 101: 권한이 없어 환불을 요청하지 못했습니다.')],
    ['결과 모름', async () => SERVER_ERROR, unknownToast(101)],
  ])('%s을 주문 번호와 함께 알리고, 보던 화면은 그대로다', async (_, handler, expected) => {
    const { app, release } = await leaveWhileRequesting(handler)
    await release()
    await advance(60_000)

    expect(shownToasts()).toEqual([expected])
    expect(addressOf(app)).toBe('/cart')
    expect(screen.queryByText(NO_PERMISSION)).toBeNull()
    expect(retriedIds()).toEqual([1])
  })

  it.each(['/cart', LIST, `${LIST}?page=2`])(
    '결과를 모른다는 알림의 환불 관리를 %s에서 누르면 환불 목록의 첫 페이지를 새로 조회해 보인다',
    async (address) => {
      const { app, release } = await leaveWhileRequesting(async () => SERVER_ERROR)
      await go(app, address)
      await release()
      const action = actionOfUnknown()!
      expect(action.label).toBe('환불 관리')
      // 답을 잃은 운영자 환불이 그사이 끝났다.
      completeInServer(1)
      await act(async () => {
        action.onClick({})
        await vi.advanceTimersByTimeAsync(0)
      })

      expect(addressOf(app)).toBe(LIST)
      expect(shownRefundIds()).toEqual(range(2, 21))
      expect(retriedIds()).toEqual([1])
    },
  )

  it('떠난 뒤 로그인을 이어 가게 돼도 그만두지 않고 다시 보내 결과를 알린다', async () => {
    const { release } = await leaveWhileRequesting(async () => UNAUTHORIZED)
    await release()

    expect(retriedIds()).toEqual([1, 1])
    expect(shownToasts()).toEqual([completedToast(101)])
  })

  describe.each<[string, () => void]>([
    ['로그아웃했으면', () => signOut()],
    ['다른 회원이 로그인했으면', () => signIn(OTHER_ADMIN, 'ROLE_ADMIN')],
  ])('%s', (_, changeMember) => {
    it.each<[string, Handler]>([
      ['완료', retryAnswerInServer],
      ['결과 모름', async () => SERVER_ERROR],
      ['권한 없음', async () => FORBIDDEN],
    ])('%s을 알리지 않는다', async (_, handler) => {
      const { release } = await leaveWhileRequesting(handler)
      act(changeMember)
      await advance(0)
      await release()

      expect(retriedIds()).toEqual([1])
      expect(shownToasts()).toEqual([])
    })
  })
})
