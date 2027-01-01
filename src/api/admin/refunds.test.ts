import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { loginAnswer, memberIdOf, signIn, signOut } from '../../test/member'
import { LoginError } from '../client'
import { MalformedResponseError, NoResponseError, RequestAbandonedError } from '../errors'
import {
  AdminRefundError,
  classifyAdminRefundQueryError,
  classifyAdminRefundRetryError,
  getAdminRefunds,
  retryAdminRefund,
} from './refunds'

const ADMIN = 'admin@example.com'
const ADMIN_ID = memberIdOf(ADMIN)
const REISSUE = '/auth/reissue'
const REFUND_ID = 7

const NOT_COMPLETED_REFUND = {
  refundId: REFUND_ID,
  orderId: 123,
  paymentNumber: 'pay-20270101-0001',
  refundedAmount: 12_000,
  openedAt: '2027-01-01T09:30:00+09:00',
  reviewReason: 'NOT_COMPLETED',
  rejectReason: null,
}
const REJECTED_REFUND = {
  refundId: 9,
  orderId: 124,
  paymentNumber: 'pay-20270101-0002',
  refundedAmount: 5_000,
  openedAt: '2027-01-01T01:00:00Z',
  reviewReason: 'PG_REJECTED',
  rejectReason: '취소 기한이 지난 결제입니다.',
}
const PAGE = { totalCount: 45, totalPages: 3, refunds: [NOT_COMPLETED_REFUND, REJECTED_REFUND] }

const SUCCEEDED = { refundId: REFUND_ID, refundStatus: 'SUCCEEDED', reviewReason: null, rejectReason: null }
const PENDING = {
  refundId: REFUND_ID,
  refundStatus: 'PENDING',
  reviewReason: 'PG_REJECTED',
  rejectReason: '취소 기한이 지난 결제입니다.',
}

interface SendOptions {
  isWanted?: () => boolean
}

const REQUESTS = {
  목록: {
    method: 'GET',
    path: '/admin/refunds',
    query: '?page=2',
    timeoutMs: 10_000,
    data: PAGE,
    result: PAGE,
    send: (): Promise<unknown> => getAdminRefunds(ADMIN_ID, '2'),
    classify: (error: unknown) => classifyAdminRefundQueryError(error),
  },
  '운영자 환불': {
    method: 'POST',
    path: `/admin/refunds/${REFUND_ID}/retry`,
    query: '',
    timeoutMs: 30_000,
    data: SUCCEEDED,
    result: { kind: 'completed' },
    send: (options?: SendOptions): Promise<unknown> => retryAdminRefund(ADMIN_ID, REFUND_ID, options),
    classify: (error: unknown) => classifyAdminRefundRetryError(error),
  },
} as const
type RequestName = keyof typeof REQUESTS
const REQUEST_NAMES = Object.keys(REQUESTS) as RequestName[]

const succeed = (data: unknown, status = 200): Answer => ({ status, body: { code: 'SUCCESS', message: '성공', data } })
const fail = (status: number, code: unknown, data: unknown = null): Answer => ({
  status,
  body: { code, message: '실패', data },
})
const UNAUTHORIZED = fail(401, 'UNAUTHORIZED')

const reissued = (): Answer => {
  const answer = loginAnswer(ADMIN, 'ROLE_ADMIN')
  if (answer === NO_ANSWER) throw new Error('로그인 응답이 없습니다')
  const body = answer.body as { data: object }
  return { ...answer, body: { ...body, data: { ...body.data, accessToken: 'reissued-access-token' } } }
}

const answerTo = (name: RequestName, ...answers: (Answer | Handler)[]) => {
  const { method, path } = REQUESTS[name]
  answerWith({ method, path }, ...answers)
}

const errorOf = async (request: Promise<unknown>): Promise<Error> => {
  const error = await request.then(
    () => null,
    (reason: unknown) => reason,
  )
  if (!(error instanceof Error)) throw new Error('오류로 끝나지 않았습니다')
  return error
}

/** 정한 답을 차례로 받은 요청의 오류 */
const errorFrom = (name: RequestName, ...answers: (Answer | Handler)[]) => {
  answerTo(name, ...answers)
  return errorOf(REQUESTS[name].send())
}

/** 정한 답을 차례로 받은 요청의 실패 분류 */
const failureFrom = async (name: RequestName, ...answers: (Answer | Handler)[]) =>
  REQUESTS[name].classify(await errorFrom(name, ...answers))

const sentPaths = () =>
  sentRequests().map(({ method, url }) => `${method} ${url.replace(import.meta.env.VITE_API_BASE_URL ?? '', '')}`)

const lineOf = (name: RequestName) => `${REQUESTS[name].method} ${REQUESTS[name].path}${REQUESTS[name].query}`
const REISSUE_LINE = `POST ${REISSUE}`

beforeEach(() => {
  localStorage.clear()
  signIn(ADMIN, 'ROLE_ADMIN')
})

afterEach(() => {
  vi.useRealTimers()
  signOut()
})

describe('보내는 요청', () => {
  it.each(REQUEST_NAMES)(
    '%s 요청은 정한 메서드와 주소로 화면이 보고 있는 회원의 토큰을 실어 본문과 멱등 키 없이 한 번 보낸다',
    async (name) => {
      answerTo(name, succeed(REQUESTS[name].data))

      await expect(REQUESTS[name].send()).resolves.toEqual(REQUESTS[name].result)
      expect(sentPaths()).toEqual([lineOf(name)])
      const [{ headers, body }] = sentRequests()
      expect(headers).toMatchObject({ authorization: 'Bearer test-access-token' })
      expect(headers).not.toHaveProperty('idempotency-key')
      expect(body).toBeUndefined()
    },
  )

  it.each(['3', '0', '-1', '1.5', 'abc', '', ' 2 '])('목록은 주소에 적힌 페이지 번호 "%s"를 그대로 보낸다', async (page) => {
    answerTo('목록', succeed(PAGE))
    await getAdminRefunds(ADMIN_ID, page)

    const { searchParams } = new URL(sentRequests()[0].url, 'http://localhost')
    expect([...searchParams]).toEqual([['page', page]])
  })

  it('목록은 주소에 페이지 번호가 없으면 싣지 않는다', async () => {
    answerTo('목록', succeed(PAGE))
    await getAdminRefunds(ADMIN_ID, undefined)

    expect(sentPaths()).toEqual(['GET /admin/refunds'])
  })

  it('운영자 환불은 보낼 때가 지났으면 처음부터 나가지 않는다', async () => {
    const error = await errorOf(retryAdminRefund(ADMIN_ID, REFUND_ID, { isWanted: () => false }))

    expect(error).toBeInstanceOf(RequestAbandonedError)
    expect(sentRequests()).toHaveLength(0)
  })

  it('운영자 환불은 로그인을 이어 가는 동안 보낼 때가 지나면 다시 나가지 않는다', async () => {
    let isWanted = true
    answerTo('운영자 환불', UNAUTHORIZED)
    handleWith(REISSUE, async () => {
      isWanted = false
      return reissued()
    })

    const error = await errorOf(retryAdminRefund(ADMIN_ID, REFUND_ID, { isWanted: () => isWanted }))
    expect(error).toBeInstanceOf(RequestAbandonedError)
    expect(sentPaths()).toEqual([lineOf('운영자 환불'), REISSUE_LINE])
  })
})

describe('로그인이 필요하다는 응답', () => {
  it.each(REQUEST_NAMES)('%s 요청은 로그인을 이어 간 뒤 같은 내용으로 한 번만 다시 보낸다', async (name) => {
    answerTo(name, UNAUTHORIZED, succeed(REQUESTS[name].data))
    answerWith(REISSUE, reissued())

    await expect(REQUESTS[name].send()).resolves.toEqual(REQUESTS[name].result)
    expect(sentPaths()).toEqual([lineOf(name), REISSUE_LINE, lineOf(name)])
    const [first, , second] = sentRequests()
    expect(second).toEqual({ ...first, headers: { ...first.headers, authorization: 'Bearer reissued-access-token' } })
  })

  it.each(REQUEST_NAMES)('%s 요청은 다시 보낸 것도 거부되면 더 보내지 않는다', async (name) => {
    answerWith(REISSUE, reissued())

    expect(await errorFrom(name, UNAUTHORIZED, UNAUTHORIZED)).toMatchObject({ name: 'LoginError', reason: 'unavailable' })
    expect(sentPaths()).toEqual([lineOf(name), REISSUE_LINE, lineOf(name)])
  })
})

describe('제한 시간', () => {
  it.each(REQUEST_NAMES)('%s 요청은 제한 시간 직전까지 기다리고, 그때까지 답이 없으면 끝나며 다시 보내지 않는다', async (name) => {
    vi.useFakeTimers()
    const settled = vi.fn()
    const error = errorFrom(name, NO_ANSWER)
    void error.then(settled)

    await vi.advanceTimersByTimeAsync(REQUESTS[name].timeoutMs - 1)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toHaveBeenCalled()
    expect(await error).toBeInstanceOf(NoResponseError)
    await vi.runAllTimersAsync()
    expect(sentRequests()).toHaveLength(1)
  })

  it('로그인을 이어 간 뒤 다시 보낸 운영자 환불은 30초를 새로 센다', async () => {
    vi.useFakeTimers()
    answerWith(REISSUE, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
      return reissued()
    })
    const settled = vi.fn()
    const error = errorFrom('운영자 환불', UNAUTHORIZED, NO_ANSWER)
    void error.then(settled)

    await vi.advanceTimersByTimeAsync(5_000 + 29_999)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toHaveBeenCalled()
    expect(await error).toBeInstanceOf(NoResponseError)
  })
})

describe('성공 응답', () => {
  it('목록은 환불을 계약의 항목만 받은 순서대로 돌려준다', async () => {
    const refunds = [REJECTED_REFUND, NOT_COMPLETED_REFUND, { ...REJECTED_REFUND, refundId: 3, rejectReason: null }]
    const received = refunds.map((refund) => ({ ...refund, extra: '모르는 값' }))
    answerTo('목록', succeed({ ...PAGE, refunds: received, extra: '모르는 값' }))

    await expect(getAdminRefunds(ADMIN_ID, '1')).resolves.toEqual({ ...PAGE, refunds })
  })

  it('환불이 없는 목록도 받아들인다', async () => {
    const empty = { totalCount: 0, totalPages: 0, refunds: [] }
    answerTo('목록', succeed(empty))

    await expect(getAdminRefunds(ADMIN_ID, undefined)).resolves.toEqual(empty)
  })

  it('열린 때에 시간대가 없어도 받아들인다', async () => {
    const page = { ...PAGE, refunds: [{ ...NOT_COMPLETED_REFUND, openedAt: '2027-01-01T09:30:00' }] }
    answerTo('목록', succeed(page))

    await expect(getAdminRefunds(ADMIN_ID, '1')).resolves.toEqual(page)
  })

  it.each([
    ['이유가 없어도', {}],
    ['이유가 실려 와도', { reviewReason: 'PG_REJECTED', rejectReason: '거절' }],
    ['이유가 모르는 값이어도', { reviewReason: 'SOMETHING_NEW', rejectReason: 3 }],
    ['이유의 항목이 빠져도', { reviewReason: undefined, rejectReason: undefined }],
  ])('운영자 환불은 환불 상태가 완료면 %s 완료로 돌려준다', async (_, change) => {
    answerTo('운영자 환불', succeed({ ...SUCCEEDED, ...change, extra: '모르는 값' }))

    await expect(retryAdminRefund(ADMIN_ID, REFUND_ID)).resolves.toEqual({ kind: 'completed' })
  })

  it.each([
    ['결제사가 거절했고 환불 거절 사유가 있는', 'PG_REJECTED', '취소 기한이 지난 결제입니다.'],
    ['결제사가 거절했고 환불 거절 사유가 없는', 'PG_REJECTED', null],
    ['결제사의 거절 없이 완료되지 않은', 'NOT_COMPLETED', null],
  ])('운영자 환불은 %s 진행 중을 완료로 돌려주지 않고 이유와 함께 돌려준다', async (_, reviewReason, rejectReason) => {
    answerTo('운영자 환불', succeed({ ...PENDING, reviewReason, rejectReason, extra: '모르는 값' }))

    await expect(retryAdminRefund(ADMIN_ID, REFUND_ID)).resolves.toEqual({ kind: 'pending', reviewReason, rejectReason })
  })
})

describe('응답 검사', () => {
  it.each([
    ['전체 환불 수가 음수다', { totalCount: -1 }],
    ['전체 환불 수가 정수가 아니다', { totalCount: 1.5 }],
    ['전체 환불 수가 문자열이다', { totalCount: '45' }],
    ['전체 환불 수가 없다', { totalCount: undefined }],
    ['페이지 수가 음수다', { totalPages: -1 }],
    ['페이지 수가 정수가 아니다', { totalPages: 1.5 }],
    ['페이지 수가 문자열이다', { totalPages: '3' }],
    ['페이지 수가 없다', { totalPages: undefined }],
    ['환불이 배열이 아니다', { refunds: {} }],
    ['환불이 없다', { refunds: undefined }],
    ['환불 자리에 null이 있다', { refunds: [null] }],
  ])('%s면 목록을 받아들이지 않는다', async (_, change) => {
    expect(await errorFrom('목록', succeed({ ...PAGE, ...change }))).toBeInstanceOf(MalformedResponseError)
  })

  it.each([
    ['환불 번호가 0이다', { refundId: 0 }],
    ['환불 번호가 정수가 아니다', { refundId: 1.5 }],
    ['환불 번호가 문자열이다', { refundId: '7' }],
    ['환불 번호가 없다', { refundId: undefined }],
    ['주문 번호가 0이다', { orderId: 0 }],
    ['주문 번호가 정수가 아니다', { orderId: 1.5 }],
    ['주문 번호가 문자열이다', { orderId: '123' }],
    ['주문 번호가 없다', { orderId: undefined }],
    ['결제 번호가 빈 글자다', { paymentNumber: '' }],
    ['결제 번호가 숫자다', { paymentNumber: 1 }],
    ['결제 번호가 없다', { paymentNumber: undefined }],
    ['환불 금액이 0이다', { refundedAmount: 0 }],
    ['환불 금액이 음수다', { refundedAmount: -1 }],
    ['환불 금액이 정수가 아니다', { refundedAmount: 1.5 }],
    ['환불 금액이 문자열이다', { refundedAmount: '12000' }],
    ['환불 금액이 없다', { refundedAmount: undefined }],
    ['열린 때를 시각으로 읽을 수 없다', { openedAt: '어제' }],
    ['열린 때가 숫자다', { openedAt: 1_798_763_400_000 }],
    ['열린 때가 없다', { openedAt: undefined }],
    ['이유가 모르는 값이다', { reviewReason: 'SOMETHING_NEW' }],
    ['이유가 null이다', { reviewReason: null }],
    ['이유가 없다', { reviewReason: undefined }],
    ['환불 거절 사유가 문자열이 아니다', { rejectReason: 3 }],
    ['환불 거절 사유가 빠졌다', { rejectReason: undefined }],
  ])('환불 하나라도 %s면 목록을 받아들이지 않는다', async (_, change) => {
    const answer = succeed({ ...PAGE, refunds: [REJECTED_REFUND, { ...NOT_COMPLETED_REFUND, ...change }] })
    expect(await errorFrom('목록', answer)).toBeInstanceOf(MalformedResponseError)
  })

  it.each([
    ['다른 환불의 번호다', { refundId: REFUND_ID + 1 }],
    ['환불 번호가 문자열이다', { refundId: String(REFUND_ID) }],
    ['환불 번호가 없다', { refundId: undefined }],
    ['환불 상태가 모르는 값이다', { refundStatus: 'DONE' }],
    ['환불 상태가 null이다', { refundStatus: null }],
    ['환불 상태가 없다', { refundStatus: undefined }],
  ])('%s면 완료로 온 것이든 진행 중으로 온 것이든 운영자 환불의 결과로 받아들이지 않는다', async (_, change) => {
    for (const data of [SUCCEEDED, PENDING]) {
      expect(await errorFrom('운영자 환불', succeed({ ...data, ...change }))).toBeInstanceOf(MalformedResponseError)
    }
  })

  it.each([
    ['이유가 null이다', { reviewReason: null }],
    ['이유가 모르는 값이다', { reviewReason: 'SOMETHING_NEW' }],
    ['이유가 없다', { reviewReason: undefined }],
    ['환불 거절 사유가 문자열이 아니다', { rejectReason: 3 }],
    ['환불 거절 사유가 빠졌다', { rejectReason: undefined }],
  ])('진행 중인데 %s면 운영자 환불의 결과로 받아들이지 않는다', async (_, change) => {
    expect(await errorFrom('운영자 환불', succeed({ ...PENDING, ...change }))).toBeInstanceOf(MalformedResponseError)
  })

  it.each(REQUEST_NAMES)('%s 요청은 상태 200과 code SUCCESS가 모두 맞고 data가 있을 때만 받아들인다', async (name) => {
    const { data } = REQUESTS[name]
    const answers: Answer[] = [
      succeed(data, 201),
      { status: 200, body: { code: 'OK', message: '성공', data } },
      { status: 200, body: { data } },
      { status: 200, body: '<!doctype html>' },
      { status: 200 },
      succeed(null),
    ]
    for (const answer of answers) {
      expect(await errorFrom(name, answer)).toBeInstanceOf(MalformedResponseError)
    }
  })
})

const WITHOUT_CODE = [
  ['본문이 없는 404', { status: 404 }],
  ['본문이 HTML인 404', { status: 404, body: '<!doctype html>' }],
  ['code가 없는 403', { status: 403, body: { message: '실패' } }],
  ['code가 없는 502', { status: 502, body: {} }],
] satisfies [string, Answer][]

describe('목록 조회 실패의 분류', () => {
  it.each([
    ['끊긴 연결', disconnect],
    ['INTERNAL_ERROR', fail(500, 'INTERNAL_ERROR')],
    ...WITHOUT_CODE,
  ] satisfies [string, Answer | Handler][])('%s을 받으면 failed다', async (_, answer) => {
    expect(await failureFrom('목록', answer)).toEqual({ kind: 'failed' })
  })

  it.each(['ended', 'changed', 'unavailable'] as const)('로그인이 이어지지 않으면(%s) failed다', (reason) => {
    expect(classifyAdminRefundQueryError(new LoginError(reason))).toEqual({ kind: 'failed' })
  })

  it.each([
    ['INVALID_REQUEST', 400, 'invalid'],
    ['FORBIDDEN', 403, 'forbidden'],
  ])('%s를 받으면 상태 코드와 상관없이 정한 분류가 된다', async (code, status, kind) => {
    expect(await failureFrom('목록', fail(status, code))).toEqual({ kind })
    expect(await failureFrom('목록', fail(404, code))).toEqual({ kind })
  })

  it.each([
    [404, 'REFUND_NOT_FOUND'],
    [409, 'REFUND_NOT_RETRYABLE'],
    [404, 'ORDER_NOT_FOUND'],
    [400, 'SOMETHING_NEW'],
  ])('그 밖의 %i %s를 받으면 other다', async (status, code) => {
    expect(await failureFrom('목록', fail(status, code))).toEqual({ kind: 'other' })
  })

  it('검사를 통과하지 못한 성공 응답을 받으면 other다', async () => {
    expect(await failureFrom('목록', succeed({}))).toEqual({ kind: 'other' })
    expect(await failureFrom('목록', { status: 200, body: { code: 'OK' } })).toEqual({ kind: 'other' })
  })
})

describe('운영자 환불 실패의 분류', () => {
  const UNKNOWN = { kind: 'unknown', outsideContract: false }
  const OUTSIDE_CONTRACT = { kind: 'unknown', outsideContract: true }

  it.each([
    ['REFUND_NOT_FOUND', 404, 'notRetryable'],
    ['REFUND_NOT_RETRYABLE', 409, 'notRetryable'],
    ['INVALID_REQUEST', 400, 'notRetryable'],
    ['FORBIDDEN', 403, 'forbidden'],
  ])('%s를 받으면 상태 코드와 상관없이 정한 분류가 된다', async (code, status, kind) => {
    expect(await failureFrom('운영자 환불', fail(status, code))).toEqual({ kind })
    expect(await failureFrom('운영자 환불', fail(422, code))).toEqual({ kind })
  })

  it.each([
    ['끊긴 연결', disconnect],
    ['INTERNAL_ERROR', fail(500, 'INTERNAL_ERROR')],
    ...WITHOUT_CODE,
  ] satisfies [string, Answer | Handler][])('%s을 받으면 결과를 모르고 다시 보내지 않는다', async (_, answer) => {
    expect(await failureFrom('운영자 환불', answer)).toEqual(UNKNOWN)
    expect(sentPaths()).toEqual([lineOf('운영자 환불')])
  })

  it('로그인이 끝났으면 loginEnded, 그 밖의 로그인 문제와 보내지 않은 것이면 결과를 모른다', () => {
    expect(classifyAdminRefundRetryError(new LoginError('ended'))).toEqual({ kind: 'loginEnded' })
    expect(classifyAdminRefundRetryError(new LoginError('changed'))).toEqual(UNKNOWN)
    expect(classifyAdminRefundRetryError(new LoginError('unavailable'))).toEqual(UNKNOWN)
    expect(classifyAdminRefundRetryError(new RequestAbandonedError())).toEqual(UNKNOWN)
  })

  it.each([
    [404, 'ORDER_NOT_FOUND'],
    [409, 'ORDER_NOT_CANCELLABLE'],
    [400, 'SOMETHING_NEW'],
  ])('계약에 없는 %i %s를 받으면 계약 밖의 응답이고 결과를 모른다', async (status, code) => {
    expect(await failureFrom('운영자 환불', fail(status, code))).toEqual(OUTSIDE_CONTRACT)
  })

  it('검사를 통과하지 못한 성공 응답을 받으면 계약 밖의 응답이고 결과를 모른다', async () => {
    expect(await failureFrom('운영자 환불', { status: 200, body: { code: 'OK' } })).toEqual(OUTSIDE_CONTRACT)
    expect(await failureFrom('운영자 환불', succeed({ ...PENDING, reviewReason: null }))).toEqual(OUTSIDE_CONTRACT)
  })
})

describe('오류에 남는 것', () => {
  const DATA = { page: 'secret-reason' }

  it('거절의 오류에서 code를 읽을 수 있다', async () => {
    const error = await errorFrom('운영자 환불', fail(409, 'REFUND_NOT_RETRYABLE'))

    expect(error).toBeInstanceOf(AdminRefundError)
    expect((error as AdminRefundError).code).toBe('REFUND_NOT_RETRYABLE')
  })

  it.each([
    ['로그인이 필요하다는 응답', [UNAUTHORIZED, UNAUTHORIZED]],
    ['입력이 거부된 응답', [fail(400, 'INVALID_REQUEST', DATA)]],
    ['서버 오류', [fail(500, 'INTERNAL_ERROR', DATA)]],
    ['계약에 없는 code', [fail(400, 'secret-code', DATA)]],
    ['code가 없는 오류 응답', [{ status: 502, body: 'secret-body' }]],
    ['모양이 어긋난 성공 응답', [succeed({ refundId: REFUND_ID, refundStatus: 'secret-status', refunds: ['secret-refund'] })]],
  ] satisfies [string, Answer[]][])(
    '%s의 오류를 console에 펼쳐도 토큰과 받은 값이 없고 원래 오류도 달지 않는다',
    async (_, answers) => {
      for (const name of REQUEST_NAMES) {
        answerWith(REISSUE, reissued())
        const error = await errorFrom(name, ...answers)

        const ownValues = Object.getOwnPropertyNames(error).map((key) => Reflect.get(error, key) as unknown)
        expect(JSON.stringify(ownValues)).not.toMatch(/access-token|Bearer|admin@example\.com|secret/)
        expect(`${error.message}\n${error.stack}`).not.toMatch(/UNAUTHORIZED|INVALID_REQUEST|INTERNAL_ERROR/)
        expect(error.cause).toBeUndefined()
      }
    },
  )
})
