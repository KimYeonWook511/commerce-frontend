import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../store/authStore'
import { NO_ANSWER, answerWith, handleWith, sentRequests, type Answer } from '../test/authServer'
import { loginAnswer, memberIdOf, signIn, signOut } from '../test/member'
import { LoginError } from './client'
import { MalformedResponseError, NoResponseError } from './errors'
import {
  PAYMENT_ERROR_CODES,
  PaymentError,
  approvePayment,
  classifyApprovalData,
  classifyApprovalError,
  classifyPaymentQueryError,
  classifyStartError,
  getPayment,
  isContractErrorCode,
  parsePayment,
  parsePaymentStart,
  startPayment,
  type PaymentApproveRequest,
  type PaymentStartRequest,
} from './payments'

const PAYMENT_NUMBER = 'pay_123456'

describe('요청별 오류 코드', () => {
  it('결제 시작은 계약 오류 표에서 결제 시작에 오는 코드만 계약 오류로 본다', () => {
    expect([...PAYMENT_ERROR_CODES.start].sort()).toEqual(
      [
        'UNAUTHORIZED',
        'INVALID_REQUEST',
        'PAYMENT_PG_NOT_SUPPORTED',
        'ORDER_NOT_FOUND',
        'PAYMENT_IDEMPOTENCY_KEY_CONFLICT',
        'ORDER_ALREADY_PAID',
        'PAYMENT_RESULT_PENDING',
        'ORDER_NOT_PAYABLE',
        'INTERNAL_ERROR',
      ].sort(),
    )
  })

  it('승인 요청은 계약 오류 표에서 승인 요청에 오는 코드만 계약 오류로 본다', () => {
    expect([...PAYMENT_ERROR_CODES.approve].sort()).toEqual(
      [
        'UNAUTHORIZED',
        'INVALID_REQUEST',
        'PAYMENT_NOT_FOUND',
        'ORDER_NOT_PAYABLE',
        'PAYMENT_ATTEMPT_CLOSED',
        'PAYMENT_PG_UNAVAILABLE',
        'INTERNAL_ERROR',
      ].sort(),
    )
  })

  it('결제 상태 조회는 계약 오류 표에서 결제 상태 조회에 오는 코드만 계약 오류로 본다', () => {
    expect([...PAYMENT_ERROR_CODES.get].sort()).toEqual(
      ['UNAUTHORIZED', 'PAYMENT_NOT_FOUND', 'INTERNAL_ERROR'].sort(),
    )
  })

  it.each([
    ['start', 'PAYMENT_PG_UNAVAILABLE'],
    ['start', 'PAYMENT_ATTEMPT_CLOSED'],
    ['start', 'PAYMENT_NOT_FOUND'],
    ['approve', 'ORDER_ALREADY_PAID'],
    ['approve', 'PAYMENT_RESULT_PENDING'],
    ['approve', 'ORDER_NOT_FOUND'],
    ['get', 'INVALID_REQUEST'],
    ['get', 'ORDER_NOT_PAYABLE'],
  ] as const)('%s 요청에 다른 요청에만 있는 %s가 오면 계약에 없는 code다', (request, code) => {
    expect(isContractErrorCode(request, code)).toBe(false)
  })

  it('어느 요청의 계약에도 없는 code는 계약에 없는 code다', () => {
    expect(isContractErrorCode('start', 'PRODUCT_NOT_FOUND')).toBe(false)
    expect(isContractErrorCode('approve', 'SOMETHING_NEW')).toBe(false)
    expect(isContractErrorCode('get', 'FORBIDDEN')).toBe(false)
  })
})

describe('parsePaymentStart', () => {
  it('결제 번호, 양수인 결제 금액, 계약의 상태가 있으면 그 값을 돌려준다', () => {
    expect(parsePaymentStart({ paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: 15000 })).toEqual({
      paymentNumber: PAYMENT_NUMBER,
      status: 'READY',
      amount: 15000,
    })
  })

  it.each(['READY', 'PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED'])('상태 %s를 받아들인다', (status) => {
    expect(parsePaymentStart({ paymentNumber: PAYMENT_NUMBER, status, amount: 1 })?.status).toBe(status)
  })

  it('REJECTED는 돌려줄 금액과 함께 받아들인다', () => {
    expect(
      parsePaymentStart({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', amount: 1000, refundAmount: 1000 }),
    ).toEqual({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', amount: 1000, refundAmount: 1000 })
  })

  it.each([
    ['결제 번호가 없다', { status: 'READY', amount: 1000 }],
    ['결제 번호가 빈 문자열이다', { paymentNumber: '', status: 'READY', amount: 1000 }],
    ['결제 번호가 문자열이 아니다', { paymentNumber: 123456, status: 'READY', amount: 1000 }],
    ['결제 금액이 없다', { paymentNumber: PAYMENT_NUMBER, status: 'READY' }],
    ['결제 금액이 0이다', { paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: 0 }],
    ['결제 금액이 음수다', { paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: -1000 }],
    ['결제 금액이 정수가 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: 10.5 }],
    ['결제 금액이 문자열이다', { paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: '1000' }],
    ['상태가 계약의 값이 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'CANCELED', amount: 1000 }],
    ['상태가 없다', { paymentNumber: PAYMENT_NUMBER, amount: 1000 }],
    ['REJECTED인데 돌려줄 금액이 없다', { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', amount: 1000 }],
    ['본문이 객체가 아니다', 'READY'],
    ['본문이 없다', null],
  ])('%s면 모양이 어긋난 성공 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parsePaymentStart(data)).toBeNull()
  })
})

describe('classifyStartError', () => {
  it('응답을 못 받았으면 같은 결제 멱등 키로 다시 보낼 수 있다', () => {
    expect(classifyStartError(new Error('Network Error'))).toEqual({ kind: 'retryable' })
  })

  it('INTERNAL_ERROR면 같은 결제 멱등 키로 다시 보낼 수 있다', () => {
    expect(classifyStartError(new PaymentError('INTERNAL_ERROR'))).toEqual({ kind: 'retryable' })
  })

  it.each([
    'UNAUTHORIZED',
    'INVALID_REQUEST',
    'PAYMENT_PG_NOT_SUPPORTED',
    'ORDER_NOT_FOUND',
    'PAYMENT_IDEMPOTENCY_KEY_CONFLICT',
    'ORDER_ALREADY_PAID',
    'PAYMENT_RESULT_PENDING',
    'ORDER_NOT_PAYABLE',
  ])('계약의 %s는 그 code의 거절이다', (code) => {
    expect(classifyStartError(new PaymentError(code))).toEqual({ kind: 'rejected', code })
  })

  it.each(['PAYMENT_PG_UNAVAILABLE', 'PAYMENT_ATTEMPT_CLOSED', 'PAYMENT_NOT_FOUND', 'SOMETHING_NEW'])(
    '계약에 없는 %s는 응답을 못 받은 것과 같이 같은 결제 멱등 키로 다시 보낼 수 있다',
    (code) => {
      expect(classifyStartError(new PaymentError(code))).toEqual({ kind: 'retryable' })
    },
  )
})

describe('parsePayment', () => {
  it.each(['READY', 'PENDING', 'SUCCEEDED', 'EXPIRED'])('결제 번호가 같고 상태가 %s면 그 결제를 돌려준다', (status) => {
    expect(parsePayment({ paymentNumber: PAYMENT_NUMBER, status }, PAYMENT_NUMBER)).toEqual({
      paymentNumber: PAYMENT_NUMBER,
      status,
    })
  })

  it('FAILED는 거절 사유가 있으면 함께 돌려준다', () => {
    expect(
      parsePayment({ paymentNumber: PAYMENT_NUMBER, status: 'FAILED', failureReason: '한도 초과' }, PAYMENT_NUMBER),
    ).toEqual({ paymentNumber: PAYMENT_NUMBER, status: 'FAILED', failureReason: '한도 초과' })
  })

  it('FAILED는 거절 사유가 없어도 받아들인다', () => {
    expect(parsePayment({ paymentNumber: PAYMENT_NUMBER, status: 'FAILED' }, PAYMENT_NUMBER)).toEqual({
      paymentNumber: PAYMENT_NUMBER,
      status: 'FAILED',
    })
  })

  it('REJECTED는 돌려줄 금액을 함께 돌려준다', () => {
    expect(
      parsePayment({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: 15000 }, PAYMENT_NUMBER),
    ).toEqual({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: 15000 })
  })

  it('다른 상태에 실려 온 거절 사유와 돌려줄 금액은 버린다', () => {
    expect(
      parsePayment(
        { paymentNumber: PAYMENT_NUMBER, status: 'SUCCEEDED', failureReason: 'x', refundAmount: 1 },
        PAYMENT_NUMBER,
      ),
    ).toEqual({ paymentNumber: PAYMENT_NUMBER, status: 'SUCCEEDED' })
  })

  it.each([
    ['상태가 계약의 값이 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'DONE' }],
    ['상태가 없다', { paymentNumber: PAYMENT_NUMBER }],
    ['REJECTED인데 돌려줄 금액이 없다', { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED' }],
    ['REJECTED인데 돌려줄 금액이 숫자가 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: '1000' }],
    ['결제 번호가 요청한 것과 다르다', { paymentNumber: 'pay_other1', status: 'SUCCEEDED' }],
    ['결제 번호가 없다', { status: 'SUCCEEDED' }],
    ['본문이 없다', undefined],
  ])('%s면 모양이 어긋난 성공 응답으로 보고 null을 돌려준다', (_, data) => {
    expect(parsePayment(data, PAYMENT_NUMBER)).toBeNull()
  })
})

describe('classifyPaymentQueryError', () => {
  it.each(['UNAUTHORIZED', 'PAYMENT_NOT_FOUND'])('계약의 %s는 그 code의 거절이다', (code) => {
    expect(classifyPaymentQueryError(new PaymentError(code))).toEqual({ kind: 'rejected', code })
  })

  it('INTERNAL_ERROR는 조회 실패다', () => {
    expect(classifyPaymentQueryError(new PaymentError('INTERNAL_ERROR'))).toEqual({ kind: 'failed' })
  })

  it('응답을 못 받았으면 조회 실패다', () => {
    expect(classifyPaymentQueryError(new Error('timeout'))).toEqual({ kind: 'failed' })
  })

  it.each(['INVALID_REQUEST', 'ORDER_NOT_PAYABLE', 'PAYMENT_PG_UNAVAILABLE', 'SOMETHING_NEW'])(
    '계약에 없는 %s는 그 밖이다',
    (code) => {
      expect(classifyPaymentQueryError(new PaymentError(code))).toEqual({ kind: 'other' })
    },
  )

  it('모양이 어긋난 성공 응답은 그 밖이다', () => {
    expect(classifyPaymentQueryError(new MalformedResponseError())).toEqual({ kind: 'other' })
  })
})

describe('classifyApprovalData', () => {
  it.each(['PENDING', 'SUCCEEDED', 'EXPIRED'])('결제 번호가 같은 %s는 그 상태다', (status) => {
    expect(classifyApprovalData({ paymentNumber: PAYMENT_NUMBER, status }, PAYMENT_NUMBER)).toEqual({
      kind: 'status',
      payment: { paymentNumber: PAYMENT_NUMBER, status },
    })
  })

  it('FAILED는 거절 사유와 함께 그 상태다', () => {
    expect(
      classifyApprovalData({ paymentNumber: PAYMENT_NUMBER, status: 'FAILED', failureReason: '잔액 부족' }, PAYMENT_NUMBER),
    ).toEqual({
      kind: 'status',
      payment: { paymentNumber: PAYMENT_NUMBER, status: 'FAILED', failureReason: '잔액 부족' },
    })
  })

  it('REJECTED는 돌려줄 금액과 함께 그 상태다', () => {
    expect(
      classifyApprovalData({ paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: 5000 }, PAYMENT_NUMBER),
    ).toEqual({
      kind: 'status',
      payment: { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED', refundAmount: 5000 },
    })
  })

  it.each([
    ['상태가 READY다', { paymentNumber: PAYMENT_NUMBER, status: 'READY' }],
    ['상태가 계약의 값이 아니다', { paymentNumber: PAYMENT_NUMBER, status: 'APPROVED' }],
    ['REJECTED인데 돌려줄 금액이 없다', { paymentNumber: PAYMENT_NUMBER, status: 'REJECTED' }],
    ['결제 번호가 요청한 것과 다르다', { paymentNumber: 'pay_other1', status: 'SUCCEEDED' }],
    ['본문이 없다', null],
  ])('%s면 결과를 모름이다', (_, data) => {
    expect(classifyApprovalData(data, PAYMENT_NUMBER)).toEqual({ kind: 'unknown' })
  })
})

describe('classifyApprovalError', () => {
  it('PAYMENT_PG_UNAVAILABLE는 결제사 장애다', () => {
    expect(classifyApprovalError(new PaymentError('PAYMENT_PG_UNAVAILABLE'))).toEqual({ kind: 'pgUnavailable' })
  })

  it.each(['INVALID_REQUEST', 'PAYMENT_NOT_FOUND', 'ORDER_NOT_PAYABLE', 'PAYMENT_ATTEMPT_CLOSED'])(
    '%s는 그 밖의 거절이다',
    (code) => {
      expect(classifyApprovalError(new PaymentError(code))).toEqual({ kind: 'rejected', code })
    },
  )

  it('INTERNAL_ERROR는 결과를 모름이다', () => {
    expect(classifyApprovalError(new PaymentError('INTERNAL_ERROR'))).toEqual({ kind: 'unknown' })
  })

  it.each(['ended', 'changed', 'unavailable'] as const)(
    '로그인이 이어지지 않으면(%s) 결제사로 가지 않았으므로 처리되지 않음이다',
    (reason) => {
      expect(classifyApprovalError(new LoginError(reason))).toEqual({ kind: 'notProcessed' })
    },
  )

  it('응답을 못 받았으면 결과를 모름이다', () => {
    expect(classifyApprovalError(new NoResponseError())).toEqual({ kind: 'unknown' })
  })

  it('모양이 어긋난 성공 응답은 결과를 모름이다', () => {
    expect(classifyApprovalError(new MalformedResponseError())).toEqual({ kind: 'unknown' })
  })

  it.each([
    'ORDER_ALREADY_PAID',
    'PAYMENT_RESULT_PENDING',
    'ORDER_NOT_FOUND',
    'PAYMENT_IDEMPOTENCY_KEY_CONFLICT',
    'PAYMENT_PG_NOT_SUPPORTED',
    'SOMETHING_NEW',
  ])('계약에 없는 %s는 결과를 모름이다', (code) => {
    expect(classifyApprovalError(new PaymentError(code))).toEqual({ kind: 'unknown' })
  })
})

describe('서버로 보내는 결제 요청', () => {
  const BUYER = 'buyer@example.com'
  const OTHER = 'other@example.com'
  const BUYER_ID = memberIdOf(BUYER)
  const PAYMENT_KEY = 'payment-key-1'
  const REISSUE = '/auth/reissue'
  const START_BODY: PaymentStartRequest = { orderId: 7, provider: 'TOSSPAYMENTS' }
  const APPROVE_BODY: PaymentApproveRequest = { paymentKey: 'secret-payment-key', amount: 45000 }
  const STARTED = { paymentNumber: PAYMENT_NUMBER, status: 'READY', amount: 45000 }
  const SUCCEEDED = { paymentNumber: PAYMENT_NUMBER, status: 'SUCCEEDED' }
  const READY = { paymentNumber: PAYMENT_NUMBER, status: 'READY' }

  type SendOptions = Parameters<typeof startPayment>[3]
  const sendStart = (options?: SendOptions) => startPayment(BUYER_ID, START_BODY, PAYMENT_KEY, options)
  const REQUESTS = {
    '결제 시작': { path: '/payments', data: STARTED, send: (): Promise<unknown> => sendStart() },
    '승인 요청': {
      path: `/payments/${PAYMENT_NUMBER}/approve`,
      data: SUCCEEDED,
      send: (): Promise<unknown> => approvePayment(BUYER_ID, PAYMENT_NUMBER, APPROVE_BODY),
    },
    '결제 상태 조회': {
      path: `/payments/${PAYMENT_NUMBER}`,
      data: READY,
      send: (): Promise<unknown> => getPayment(BUYER_ID, PAYMENT_NUMBER),
    },
  }
  type RequestName = keyof typeof REQUESTS
  const REQUEST_NAMES = Object.keys(REQUESTS) as RequestName[]
  const RESENT_REQUESTS = ['결제 시작', '결제 상태 조회'] as const

  const succeed = (data: unknown, status = 200): Answer => ({
    status,
    body: { code: 'SUCCESS', message: '성공', data },
  })
  const fail = (status: number, code: unknown, data: unknown = null): Answer => ({
    status,
    body: { code, message: 'secret-message', data },
  })
  const UNAUTHORIZED = fail(401, 'UNAUTHORIZED')

  const reissueAnswer = (email: string, accessToken: string): Answer => {
    const answer = loginAnswer(email)
    if (answer === NO_ANSWER) throw new Error('로그인 응답이 없습니다')
    const body = answer.body as { data: object }
    return { ...answer, body: { ...body, data: { ...body.data, accessToken } } }
  }
  const REISSUED = reissueAnswer(BUYER, 'reissued-access-token')

  const expireAccessToken = () => useAuthStore.setState({ accessTokenExpiresAt: 0 })

  const sentPaths = () => sentRequests().map(({ url }) => url.replace(import.meta.env.VITE_API_BASE_URL ?? '', ''))

  const errorOf = async (request: Promise<unknown>): Promise<Error> => {
    const error = await request.then(
      () => null,
      (reason: unknown) => reason,
    )
    if (!(error instanceof Error)) throw new Error('오류로 끝나지 않았습니다')
    return error
  }

  /** 정한 답을 차례로 받은 요청의 오류 */
  const errorFrom = (name: RequestName, ...answers: Answer[]) => {
    answerWith(REQUESTS[name].path, ...answers)
    return errorOf(REQUESTS[name].send())
  }

  const ownValues = (error: Error) => JSON.stringify(error, Object.getOwnPropertyNames(error))

  beforeEach(() => {
    localStorage.clear()
    signIn(BUYER)
  })

  afterEach(() => {
    vi.useRealTimers()
    signOut()
  })

  describe('보내고 받는 것', () => {
    it('결제 시작은 주문 번호, TOSSPAYMENTS, 결제 멱등 키를 싣고 결제 번호와 결제 금액을 돌려준다', async () => {
      answerWith('/payments', succeed({ ...STARTED, extra: '모르는 값' }))

      await expect(sendStart()).resolves.toEqual(STARTED)
      expect(sentPaths()).toEqual(['/payments'])
      expect(sentRequests()[0]).toMatchObject({
        method: 'POST',
        headers: { authorization: 'Bearer test-access-token', 'idempotency-key': PAYMENT_KEY },
      })
      expect(sentRequests()[0].body).toEqual({ orderId: 7, provider: 'TOSSPAYMENTS' })
    })

    it('승인 요청은 결제 키와 결제창 금액을 그 결제 번호로 보내고 결제 상태를 돌려준다', async () => {
      const { path, send } = REQUESTS['승인 요청']
      answerWith(path, succeed({ ...SUCCEEDED, extra: '모르는 값' }))

      await expect(send()).resolves.toEqual(SUCCEEDED)
      expect(sentPaths()).toEqual([path])
      const [request] = sentRequests()
      expect(request).toMatchObject({ method: 'POST', headers: { authorization: 'Bearer test-access-token' } })
      expect(request.body).toEqual(APPROVE_BODY)
      expect(Object.keys(request.headers)).not.toContain('idempotency-key')
    })

    it('결제 상태 조회는 본문 없이 결제 번호로 보내고 결제 대기도 그대로 돌려준다', async () => {
      const { path, send } = REQUESTS['결제 상태 조회']
      answerWith(path, succeed({ ...READY, extra: '모르는 값' }))

      await expect(send()).resolves.toEqual(READY)
      expect(sentPaths()).toEqual([path])
      expect(sentRequests()[0]).toMatchObject({ method: 'GET', headers: { authorization: 'Bearer test-access-token' } })
      expect(sentRequests()[0].body).toBeUndefined()
    })

    it('주소에서 읽은 결제 번호는 다른 경로가 되지 않게 바꿔 싣는다', async () => {
      const paymentNumber = 'pay/1?a=b#c'
      const encoded = '/payments/pay%2F1%3Fa%3Db%23c'
      answerWith(encoded, succeed({ paymentNumber, status: 'PENDING' }))
      answerWith(`${encoded}/approve`, succeed({ paymentNumber, status: 'PENDING' }))

      await getPayment(BUYER_ID, paymentNumber)
      await approvePayment(BUYER_ID, paymentNumber, APPROVE_BODY)

      expect(sentPaths()).toEqual([encoded, `${encoded}/approve`])
    })
  })

  describe('로그인이 필요하다는 응답', () => {
    it.each(RESENT_REQUESTS)('%s은 재발급 뒤 같은 내용으로 한 번만 다시 나간다', async (name) => {
      const { path, data, send } = REQUESTS[name]
      answerWith(path, UNAUTHORIZED, succeed(data))
      answerWith(REISSUE, REISSUED)

      await expect(send()).resolves.toEqual(data)
      expect(sentPaths()).toEqual([path, REISSUE, path])
      const [first, , second] = sentRequests()
      expect(second).toEqual({
        ...first,
        headers: { ...first.headers, authorization: 'Bearer reissued-access-token' },
      })
    })

    it.each(RESENT_REQUESTS)('%s은 다시 보낸 것도 거부되면 더 보내지 않고 로그인을 확인하지 못한 것으로 끝난다', async (name) => {
      const { path } = REQUESTS[name]
      answerWith(REISSUE, REISSUED)

      expect(await errorFrom(name, UNAUTHORIZED, UNAUTHORIZED)).toMatchObject({
        name: 'LoginError',
        reason: 'unavailable',
      })
      expect(sentPaths()).toEqual([path, REISSUE, path])
    })

    it('승인 요청은 재발급이 돼도 다시 나가지 않고 처리되지 않음으로 나뉜다', async () => {
      answerWith(REISSUE, REISSUED)
      const error = await errorFrom('승인 요청', UNAUTHORIZED)

      expect(error).toMatchObject({ name: 'LoginError' })
      expect(classifyApprovalError(error)).toEqual({ kind: 'notProcessed' })
      expect(sentPaths()).toEqual([REQUESTS['승인 요청'].path, REISSUE])
    })

    it.each(REQUEST_NAMES)('%s은 재발급이 거부되면 로그인이 끝났다는 오류를 그대로 던진다', async (name) => {
      vi.useFakeTimers()
      const rejected = fail(401, 'REFRESH_TOKEN_REJECTED')
      answerWith(REISSUE, rejected, rejected, rejected)
      const error = errorFrom(name, UNAUTHORIZED)
      await vi.advanceTimersByTimeAsync(10_000)

      expect(await error).toMatchObject({ name: 'LoginError', reason: 'ended' })
      expect(sentPaths()).toEqual([REQUESTS[name].path, REISSUE, REISSUE, REISSUE])
    })
  })

  describe('회원이 바뀌거나 화면이 사라짐', () => {
    it.each(REQUEST_NAMES)('%s은 보내기 전에 다른 회원으로 바뀌었으면 나가지 않는다', async (name) => {
      signIn(OTHER)

      expect(await errorOf(REQUESTS[name].send())).toMatchObject({ name: 'LoginError', reason: 'changed' })
      expect(sentRequests()).toHaveLength(0)
    })

    it.each(REQUEST_NAMES)('%s은 첫 전송 전의 재발급을 기다리는 동안 다른 회원으로 바뀌면 나가지 않는다', async (name) => {
      expireAccessToken()
      handleWith(REISSUE, async () => {
        signIn(OTHER)
        return REISSUED
      })

      expect(await errorOf(REQUESTS[name].send())).toMatchObject({ name: 'LoginError', reason: 'changed' })
      expect(sentPaths()).toEqual([REISSUE])
    })

    it.each(RESENT_REQUESTS)('%s은 거부된 뒤의 재발급을 기다리는 동안 다른 회원으로 바뀌면 다시 나가지 않는다', async (name) => {
      handleWith(REISSUE, async () => {
        signIn(OTHER)
        return REISSUED
      })

      expect(await errorFrom(name, UNAUTHORIZED)).toMatchObject({ name: 'LoginError', reason: 'changed' })
      expect(sentPaths()).toEqual([REQUESTS[name].path, REISSUE])
    })

    /** 재발급의 답이 오는 동안 화면이 사라진다. */
    const leaveDuringReissue = () => {
      let isOpen = true
      handleWith(REISSUE, async () => {
        isOpen = false
        return REISSUED
      })
      return () => isOpen
    }

    it('결제 시작은 첫 전송 전의 재발급을 기다리는 동안 화면이 사라지면 나가지 않는다', async () => {
      expireAccessToken()
      const isWanted = leaveDuringReissue()

      expect(await errorOf(sendStart({ isWanted }))).toMatchObject({ name: 'RequestAbandonedError' })
      expect(sentPaths()).toEqual([REISSUE])
    })

    it('결제 시작은 거부된 뒤의 재발급을 기다리는 동안 화면이 사라지면 다시 나가지 않는다', async () => {
      answerWith('/payments', UNAUTHORIZED)
      const isWanted = leaveDuringReissue()

      expect(await errorOf(sendStart({ isWanted }))).toMatchObject({ name: 'RequestAbandonedError' })
      expect(sentPaths()).toEqual(['/payments', REISSUE])
    })
  })

  describe('응답을 받지 못함', () => {
    it.each(REQUEST_NAMES)('%s은 10초 동안 응답이 없으면 응답을 받지 못한 것으로 끝난다', async (name) => {
      vi.useFakeTimers()
      const settled = vi.fn()
      const error = errorFrom(name, NO_ANSWER)
      void error.then(settled)

      await vi.advanceTimersByTimeAsync(9_999)
      expect(settled).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      expect(await error).toMatchObject({ name: 'NoResponseError' })
      expect(sentRequests()).toHaveLength(1)
    })

    it.each([
      ['본문이 없는 503', { status: 503 }],
      ['본문이 HTML인 502', { status: 502, body: '<!doctype html>' }],
      ['code가 없는 500', { status: 500, body: { message: '실패' } }],
    ] satisfies [string, Answer][])('%s을 받으면 세 요청 모두 응답을 받지 못한 것이다', async (_, answer) => {
      for (const name of REQUEST_NAMES) {
        expect(await errorFrom(name, answer)).toMatchObject({ name: 'NoResponseError' })
      }
    })
  })

  describe('code가 있는 오류 응답', () => {
    it.each([
      ['결제 시작', 409, 'ORDER_ALREADY_PAID', classifyStartError, { kind: 'rejected', code: 'ORDER_ALREADY_PAID' }],
      ['결제 시작', 500, 'INTERNAL_ERROR', classifyStartError, { kind: 'retryable' }],
      ['승인 요청', 503, 'PAYMENT_PG_UNAVAILABLE', classifyApprovalError, { kind: 'pgUnavailable' }],
      ['승인 요청', 409, 'ORDER_NOT_PAYABLE', classifyApprovalError, { kind: 'rejected', code: 'ORDER_NOT_PAYABLE' }],
      ['승인 요청', 500, 'INTERNAL_ERROR', classifyApprovalError, { kind: 'unknown' }],
      ['결제 상태 조회', 404, 'PAYMENT_NOT_FOUND', classifyPaymentQueryError, { kind: 'rejected', code: 'PAYMENT_NOT_FOUND' }],
      ['결제 상태 조회', 500, 'INTERNAL_ERROR', classifyPaymentQueryError, { kind: 'failed' }],
    ] as const)('%s이 %i %s를 받으면 그 code의 오류를 던지고 정한 대로 나눈다', async (name, status, code, classify, failure) => {
      const error = await errorFrom(name, fail(status, code))

      expect(error).toBeInstanceOf(PaymentError)
      expect(error).toMatchObject({ code })
      expect(classify(error)).toEqual(failure)
      expect(sentRequests()).toHaveLength(1)
    })
  })

  describe('응답 검사', () => {
    it.each(REQUEST_NAMES)('%s은 200, code SUCCESS, data가 모두 맞을 때만 받아들인다', async (name) => {
      const { data } = REQUESTS[name]
      const answers: Answer[] = [
        succeed(data, 201),
        { status: 200, body: { code: 'OK', message: '성공', data } },
        { status: 200, body: { data } },
        { status: 200, body: { code: 'SUCCESS', message: '성공' } },
        { status: 200, body: '<!doctype html>' },
        { status: 200 },
        succeed(null),
        succeed([data]),
      ]
      for (const answer of answers) {
        expect(await errorFrom(name, answer)).toMatchObject({ name: 'MalformedResponseError' })
      }
    })

    it.each([
      ['결제 시작', '계약에 없는 상태', { ...STARTED, status: 'CANCELED' }],
      ['결제 시작', '빈 결제 번호', { ...STARTED, paymentNumber: '' }],
      ['결제 시작', '0인 결제 금액', { ...STARTED, amount: 0 }],
      ['결제 시작', '정수가 아닌 결제 금액', { ...STARTED, amount: 1.5 }],
      ['결제 시작', '문자열인 결제 금액', { ...STARTED, amount: '45000' }],
      ['결제 시작', '돌려줄 금액이 없는 REJECTED', { ...STARTED, status: 'REJECTED' }],
      ['승인 요청', '계약에 없는 상태', { ...SUCCEEDED, status: 'DONE' }],
      ['승인 요청', '요청한 것과 다른 결제 번호', { ...SUCCEEDED, paymentNumber: 'pay_other1' }],
      ['승인 요청', '돌려줄 금액이 없는 REJECTED', { ...SUCCEEDED, status: 'REJECTED' }],
      ['승인 요청', '결제 대기', READY],
      ['결제 상태 조회', '계약에 없는 상태', { ...READY, status: 'DONE' }],
      ['결제 상태 조회', '요청한 것과 다른 결제 번호', { ...READY, paymentNumber: 'pay_other1' }],
      ['결제 상태 조회', '돌려줄 금액이 없는 REJECTED', { ...READY, status: 'REJECTED' }],
    ] as const)('%s의 응답이 %s이면 받아들이지 않는다', async (name, _, data) => {
      expect(await errorFrom(name, succeed(data))).toMatchObject({ name: 'MalformedResponseError' })
    })
  })

  describe('오류에 남는 것', () => {
    it.each([
      ['로그인이 필요하다는 응답', [UNAUTHORIZED, UNAUTHORIZED]],
      ['계약의 거절', [fail(400, 'INVALID_REQUEST', { email: BUYER })]],
      ['계약에 없는 code', [fail(400, 'SOMETHING_NEW', { email: BUYER })]],
      ['code가 없는 오류 응답', [{ status: 502, body: 'secret-body' }]],
      ['모양이 어긋난 성공 응답', [succeed({ paymentNumber: 'secret-number', status: 'secret-status' })]],
    ] satisfies [string, Answer[]][])('%s의 오류에 결제 키·토큰·이메일·받은 값이 없고 원래 오류도 달지 않는다', async (_, answers) => {
      handleWith(REISSUE, async () => REISSUED)
      for (const name of REQUEST_NAMES) {
        const error = await errorFrom(name, ...answers)

        expect(ownValues(error)).not.toMatch(/access-token|Bearer|buyer@example\.com|secret/)
        expect(error.cause).toBeUndefined()
      }
    })

    it.each(REQUEST_NAMES)('%s이 받은 code는 메시지와 stack에 없다', async (name) => {
      for (const code of ['INTERNAL_ERROR', 'SOMETHING_NEW']) {
        const error = await errorFrom(name, fail(400, code))

        expect(error).toMatchObject({ code })
        expect(error.message).not.toContain(code)
        expect(error.stack).not.toContain(code)
      }
    })
  })
})
