import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { loginAnswer, memberIdOf, signIn, signOut } from '../../test/member'
import { LoginError } from '../client'
import { MalformedResponseError, NoResponseError, RequestAbandonedError } from '../errors'
import {
  AdminStockError,
  changeAdminStock,
  classifyAdminStockChangeError,
  classifyAdminStockQueryError,
  getAdminStock,
  getAdminStockHistories,
  type AdminStockChange,
} from './stocks'

const ADMIN = 'admin@example.com'
const ADMIN_ID = memberIdOf(ADMIN)
const REISSUE = '/auth/reissue'
const PRODUCT_ID = 3
const KEY = 'stock-key-1'

const STOCK = { productId: PRODUCT_ID, stockQuantity: 7, soldOut: false }
const CHANGED = { stockQuantity: 15 }

const OPERATOR_LINE = {
  changedAt: '2026-11-18T10:05:00+09:00',
  changeQuantity: 10,
  stockQuantity: 10,
  reason: 'INBOUND',
  memo: '첫 입고',
  operator: { memberId: 12, username: '김운영' },
  orderId: null,
}
const ORDER_LINE = {
  changedAt: '2026-11-18T01:06:00Z',
  changeQuantity: -2,
  stockQuantity: 8,
  reason: 'ORDER_CREATED',
  memo: null,
  operator: null,
  orderId: 101,
}
const PAGE = { totalCount: 45, totalPages: 3, histories: [ORDER_LINE, OPERATOR_LINE] }

const INCREASE: AdminStockChange = { direction: 'increase', reason: 'INBOUND', quantity: 10, memo: '첫 입고' }
const DECREASE: AdminStockChange = { direction: 'decrease', reason: 'DISPOSAL', quantity: 4, memo: '파손' }

const STOCK_PATH = `/admin/products/${PRODUCT_ID}/stock`

interface SendOptions {
  isWanted?: () => boolean
}

const REQUESTS = {
  재고: {
    method: 'GET',
    path: STOCK_PATH,
    query: '',
    data: STOCK,
    send: (): Promise<unknown> => getAdminStock(ADMIN_ID, PRODUCT_ID),
    classify: (error: unknown) => classifyAdminStockQueryError(error),
  },
  이력: {
    method: 'GET',
    path: `${STOCK_PATH}/histories`,
    query: '?page=2',
    data: PAGE,
    send: (): Promise<unknown> => getAdminStockHistories(ADMIN_ID, PRODUCT_ID, 2),
    classify: (error: unknown) => classifyAdminStockQueryError(error),
  },
  늘리기: {
    method: 'POST',
    path: `${STOCK_PATH}/increase`,
    query: '',
    data: CHANGED,
    send: (options?: SendOptions): Promise<unknown> => changeAdminStock(ADMIN_ID, PRODUCT_ID, INCREASE, KEY, options),
    classify: (error: unknown) => classifyAdminStockChangeError('increase', error),
  },
  줄이기: {
    method: 'POST',
    path: `${STOCK_PATH}/decrease`,
    query: '',
    data: CHANGED,
    send: (options?: SendOptions): Promise<unknown> => changeAdminStock(ADMIN_ID, PRODUCT_ID, DECREASE, KEY, options),
    classify: (error: unknown) => classifyAdminStockChangeError('decrease', error),
  },
} as const
type RequestName = keyof typeof REQUESTS
const REQUEST_NAMES = Object.keys(REQUESTS) as RequestName[]
const QUERIES = ['재고', '이력'] as const
const CHANGES = ['늘리기', '줄이기'] as const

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
  it.each(REQUEST_NAMES)('%s 요청은 정한 메서드와 주소로 화면이 보고 있는 회원의 토큰을 실어 한 번 보낸다', async (name) => {
    answerTo(name, succeed(REQUESTS[name].data))

    await expect(REQUESTS[name].send()).resolves.toEqual(REQUESTS[name].data)
    expect(sentPaths()).toEqual([lineOf(name)])
    expect(sentRequests()[0].headers).toMatchObject({ authorization: 'Bearer test-access-token' })
  })

  it.each(QUERIES)('%s 조회는 본문과 재고 멱등 키를 싣지 않는다', async (name) => {
    answerTo(name, succeed(REQUESTS[name].data))
    await REQUESTS[name].send()

    expect(sentRequests()[0].body).toBeUndefined()
    expect(sentRequests()[0].headers).not.toHaveProperty('idempotency-key')
  })

  it('이력은 페이지 번호만 싣고, 한 페이지의 개수는 보내지 않는다', async () => {
    answerTo('이력', succeed(PAGE))
    await getAdminStockHistories(ADMIN_ID, PRODUCT_ID, 3)

    const { searchParams } = new URL(sentRequests()[0].url, 'http://localhost')
    expect([...searchParams]).toEqual([['page', '3']])
  })

  it.each([
    ['늘리기', INCREASE, { reason: 'INBOUND', quantity: 10, memo: '첫 입고' }],
    ['줄이기', DECREASE, { reason: 'DISPOSAL', quantity: 4, memo: '파손' }],
  ] as const)('%s는 사유, 변경 수량, 메모를 본문에, 재고 멱등 키를 헤더에 싣는다', async (name, change, body) => {
    answerTo(name, succeed(CHANGED))
    await changeAdminStock(ADMIN_ID, PRODUCT_ID, change, KEY)

    expect(sentRequests()[0].body).toEqual(body)
    expect(sentRequests()[0].headers).toMatchObject({ 'idempotency-key': KEY })
  })

  it.each([
    ['늘리기', { direction: 'increase', reason: 'ADJUSTMENT', quantity: 1 }],
    ['줄이기', { direction: 'decrease', reason: 'ADJUSTMENT', quantity: 1 }],
  ] as const)('%s는 메모가 없으면 본문에 싣지 않는다', async (name, change) => {
    answerTo(name, succeed(CHANGED))
    await changeAdminStock(ADMIN_ID, PRODUCT_ID, change, KEY)

    expect(Object.keys(sentRequests()[0].body as object)).toEqual(['reason', 'quantity'])
  })

  it('늘리기에 폐기를, 줄이기에 입고를, 어느 쪽에도 주문 사유를 줄 수 없다', () => {
    const changes: AdminStockChange[] = [
      // @ts-expect-error 늘리기에는 폐기를 쓸 수 없다.
      { direction: 'increase', reason: 'DISPOSAL', quantity: 1 },
      // @ts-expect-error 줄이기에는 입고를 쓸 수 없다.
      { direction: 'decrease', reason: 'INBOUND', quantity: 1 },
      // @ts-expect-error 주문 사유는 서버만 남긴다.
      { direction: 'increase', reason: 'ORDER_CANCELED', quantity: 1 },
      // @ts-expect-error 주문 사유는 서버만 남긴다.
      { direction: 'decrease', reason: 'ORDER_CREATED', quantity: 1 },
    ]
    expect(changes).toHaveLength(4)
  })

  it.each(CHANGES)('%s는 보낼 때가 지났으면 처음부터 나가지 않는다', async (name) => {
    expect(await errorOf(REQUESTS[name].send({ isWanted: () => false }))).toBeInstanceOf(RequestAbandonedError)
    expect(sentRequests()).toHaveLength(0)
  })

  it.each(CHANGES)('%s는 로그인을 이어 가는 동안 보낼 때가 지나면 다시 나가지 않는다', async (name) => {
    let isWanted = true
    answerTo(name, UNAUTHORIZED)
    handleWith(REISSUE, async () => {
      isWanted = false
      return reissued()
    })

    expect(await errorOf(REQUESTS[name].send({ isWanted: () => isWanted }))).toBeInstanceOf(RequestAbandonedError)
    expect(sentPaths()).toEqual([lineOf(name), REISSUE_LINE])
  })
})

describe('로그인이 필요하다는 응답', () => {
  it.each(REQUEST_NAMES)('%s 요청은 로그인을 이어 간 뒤 같은 내용과 같은 헤더로 한 번만 다시 보낸다', async (name) => {
    answerTo(name, UNAUTHORIZED, succeed(REQUESTS[name].data))
    answerWith(REISSUE, reissued())

    await expect(REQUESTS[name].send()).resolves.toEqual(REQUESTS[name].data)
    expect(sentPaths()).toEqual([lineOf(name), REISSUE_LINE, lineOf(name)])
    const [first, , second] = sentRequests()
    expect(second).toEqual({ ...first, headers: { ...first.headers, authorization: 'Bearer reissued-access-token' } })
  })

  it.each(CHANGES)('%s는 다시 보낼 때도 같은 재고 멱등 키를 싣는다', async (name) => {
    answerTo(name, UNAUTHORIZED, succeed(CHANGED))
    answerWith(REISSUE, reissued())
    await REQUESTS[name].send()

    const [first, , second] = sentRequests()
    expect([first, second].map(({ headers }) => headers['idempotency-key'])).toEqual([KEY, KEY])
  })

  it.each(REQUEST_NAMES)('%s 요청은 다시 보낸 것도 거부되면 더 보내지 않는다', async (name) => {
    answerWith(REISSUE, reissued())

    expect(await errorFrom(name, UNAUTHORIZED, UNAUTHORIZED)).toMatchObject({ name: 'LoginError', reason: 'unavailable' })
    expect(sentPaths()).toEqual([lineOf(name), REISSUE_LINE, lineOf(name)])
  })
})

describe('성공 응답', () => {
  it.each([
    ['재고가 있는', STOCK],
    ['재고가 0이고 품절로 보이는', { ...STOCK, stockQuantity: 0, soldOut: true }],
  ])('%s 상품의 재고를 계약의 항목만 돌려준다', async (_, stock) => {
    answerTo('재고', succeed({ ...stock, extra: '모르는 값' }))

    await expect(getAdminStock(ADMIN_ID, PRODUCT_ID)).resolves.toEqual(stock)
  })

  it('이력은 운영자 사유와 주문 사유의 줄을 계약의 항목만 받은 순서대로 돌려준다', async () => {
    const histories = [
      { ...ORDER_LINE, reason: 'ORDER_CANCELED', changeQuantity: 1 },
      { ...ORDER_LINE, reason: 'ORDER_ABANDONED', changeQuantity: 3 },
      { ...ORDER_LINE, reason: 'ORDER_EXPIRED', changeQuantity: 2 },
      ORDER_LINE,
      { ...OPERATOR_LINE, reason: 'ADJUSTMENT', memo: null },
      { ...OPERATOR_LINE, reason: 'DISPOSAL', changeQuantity: -4 },
      OPERATOR_LINE,
    ]
    const received = histories.map((line) => ({
      ...line,
      operator: line.operator && { ...line.operator, email: '모르는 값' },
      extra: '모르는 값',
    }))
    answerTo('이력', succeed({ ...PAGE, histories: received, extra: '모르는 값' }))

    await expect(getAdminStockHistories(ADMIN_ID, PRODUCT_ID, 1)).resolves.toEqual({ ...PAGE, histories })
  })

  it('이력이 없는 목록도 받아들인다', async () => {
    const empty = { totalCount: 0, totalPages: 0, histories: [] }
    answerTo('이력', succeed(empty))

    await expect(getAdminStockHistories(ADMIN_ID, PRODUCT_ID, 1)).resolves.toEqual(empty)
  })

  it.each(CHANGES)('%s는 보낸 수량과 맞지 않아 보이는 재고 수량도 받은 대로 돌려준다', async (name) => {
    for (const stockQuantity of [0, 1_000_005]) {
      answerTo(name, succeed({ stockQuantity, extra: '모르는 값' }))
      await expect(REQUESTS[name].send()).resolves.toEqual({ stockQuantity })
    }
  })
})

describe('응답 검사', () => {
  it.each([
    ['상품 번호가 요청한 것과 다르다', { productId: PRODUCT_ID + 1 }],
    ['상품 번호가 문자열이다', { productId: String(PRODUCT_ID) }],
    ['상품 번호가 없다', { productId: undefined }],
    ['재고 수량이 음수다', { stockQuantity: -1 }],
    ['재고 수량이 정수가 아니다', { stockQuantity: 1.5 }],
    ['재고 수량이 문자열이다', { stockQuantity: '7' }],
    ['재고 수량이 없다', { stockQuantity: undefined }],
    ['품절로 보이는지가 없다', { soldOut: undefined }],
    ['품절로 보이는지가 문자열이다', { soldOut: 'false' }],
  ])('%s면 재고를 받아들이지 않는다', async (_, change) => {
    expect(await errorFrom('재고', succeed({ ...STOCK, ...change }))).toBeInstanceOf(MalformedResponseError)
  })

  it.each([
    ['전체 이력 수가 음수다', { totalCount: -1 }],
    ['전체 이력 수가 없다', { totalCount: undefined }],
    ['페이지 수가 정수가 아니다', { totalPages: 1.5 }],
    ['페이지 수가 문자열이다', { totalPages: '3' }],
    ['이력이 배열이 아니다', { histories: {} }],
    ['이력이 없다', { histories: undefined }],
    ['이력 자리에 null이 있다', { histories: [null] }],
  ])('%s면 이력을 받아들이지 않는다', async (_, change) => {
    expect(await errorFrom('이력', succeed({ ...PAGE, ...change }))).toBeInstanceOf(MalformedResponseError)
  })

  it.each([
    ['바뀐 때가 없다', { changedAt: undefined }],
    ['바뀐 때가 숫자다', { changedAt: 1_763_427_900_000 }],
    ['바뀐 때를 시각으로 읽을 수 없다', { changedAt: '어제' }],
    ['바뀐 수량이 0이다', { changeQuantity: 0 }],
    ['바뀐 수량이 정수가 아니다', { changeQuantity: 1.5 }],
    ['바뀐 수량이 문자열이다', { changeQuantity: '10' }],
    ['바뀐 뒤 재고 수량이 음수다', { stockQuantity: -1 }],
    ['바뀐 뒤 재고 수량이 없다', { stockQuantity: undefined }],
    ['사유가 모르는 값이다', { reason: 'GIFT' }],
    ['사유가 없다', { reason: undefined }],
    ['메모가 없다', { memo: undefined }],
    ['메모가 문자열이 아니다', { memo: 3 }],
    ['바꾼 운영자가 빠졌다', { operator: undefined }],
    ['바꾼 운영자가 문자열이다', { operator: '김운영' }],
    ['바꾼 운영자의 회원 번호가 0이다', { operator: { memberId: 0, username: '김운영' } }],
    ['바꾼 운영자의 회원 번호가 문자열이다', { operator: { memberId: '12', username: '김운영' } }],
    ['바꾼 운영자의 이름이 없다', { operator: { memberId: 12 } }],
    ['주문 번호가 빠졌다', { orderId: undefined }],
    ['주문 번호가 0이다', { orderId: 0 }],
    ['주문 번호가 문자열이다', { orderId: '101' }],
  ])('%s면 운영자 사유의 줄이든 주문 사유의 줄이든 이력을 받아들이지 않는다', async (_, change) => {
    for (const line of [OPERATOR_LINE, ORDER_LINE]) {
      const answer = succeed({ ...PAGE, histories: [OPERATOR_LINE, { ...line, ...change }] })
      expect(await errorFrom('이력', answer)).toBeInstanceOf(MalformedResponseError)
    }
  })

  it.each(['INBOUND', 'DISPOSAL', 'ADJUSTMENT'])('운영자 사유 %s의 줄에 운영자가 없으면 받아들이지 않는다', async (reason) => {
    const line = { ...OPERATOR_LINE, reason, operator: null, orderId: 101 }

    expect(await errorFrom('이력', succeed({ ...PAGE, histories: [line] }))).toBeInstanceOf(MalformedResponseError)
  })

  it.each(['ORDER_CREATED', 'ORDER_EXPIRED', 'ORDER_ABANDONED', 'ORDER_CANCELED'])(
    '주문 사유 %s의 줄에 주문 번호가 없으면 받아들이지 않는다',
    async (reason) => {
      const line = { ...ORDER_LINE, reason, operator: OPERATOR_LINE.operator, orderId: null }

      expect(await errorFrom('이력', succeed({ ...PAGE, histories: [line] }))).toBeInstanceOf(MalformedResponseError)
    },
  )

  it.each([
    ['음수', -1],
    ['정수가 아닌 수', 1.5],
    ['문자열', '15'],
    ['빠진 값', undefined],
  ])('늘리기와 줄이기는 재고 수량이 %s이면 받아들이지 않는다', async (_, stockQuantity) => {
    for (const name of CHANGES) {
      expect(await errorFrom(name, succeed({ stockQuantity }))).toBeInstanceOf(MalformedResponseError)
    }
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

describe('조회 실패의 분류', () => {
  it.each(QUERIES)('%s 조회는 10초 동안 응답이 없으면 failed다', async (name) => {
    vi.useFakeTimers()
    const settled = vi.fn()
    const failure = failureFrom(name, NO_ANSWER)
    void failure.then(settled)

    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(await failure).toEqual({ kind: 'failed' })
    expect(sentRequests()).toHaveLength(1)
  })

  it.each([
    ['INTERNAL_ERROR', fail(500, 'INTERNAL_ERROR')],
    ['끊긴 연결', disconnect],
    ['본문이 없는 404', { status: 404 }],
    ['본문이 HTML인 404', { status: 404, body: '<!doctype html>' }],
    ['code가 없는 403', { status: 403, body: { message: '실패' } }],
  ] satisfies [string, Answer | Handler][])('%s을 받으면 재고와 이력 모두 failed다', async (_, answer) => {
    for (const name of QUERIES) expect(await failureFrom(name, answer)).toEqual({ kind: 'failed' })
  })

  it.each(['ended', 'changed', 'unavailable'] as const)('로그인이 이어지지 않으면(%s) failed다', (reason) => {
    expect(classifyAdminStockQueryError(new LoginError(reason))).toEqual({ kind: 'failed' })
  })

  it.each(QUERIES)('%s 조회가 PRODUCT_NOT_FOUND를 받으면 상태 코드와 상관없이 notFound다', async (name) => {
    expect(await failureFrom(name, fail(404, 'PRODUCT_NOT_FOUND'))).toEqual({ kind: 'notFound' })
    expect(await failureFrom(name, fail(400, 'PRODUCT_NOT_FOUND'))).toEqual({ kind: 'notFound' })
  })

  it.each(QUERIES)('%s 조회가 FORBIDDEN을 받으면 forbidden이다', async (name) => {
    expect(await failureFrom(name, fail(403, 'FORBIDDEN'))).toEqual({ kind: 'forbidden' })
  })

  it.each([
    [400, 'INVALID_REQUEST'],
    [409, 'STOCK_NOT_ENOUGH'],
    [404, 'SOMETHING_NEW'],
  ])('그 밖의 %i %s를 받으면 재고와 이력 모두 other다', async (status, code) => {
    for (const name of QUERIES) expect(await failureFrom(name, fail(status, code))).toEqual({ kind: 'other' })
  })

  it.each(QUERIES)('%s 조회가 검사를 통과하지 못한 성공 응답을 받으면 other다', async (name) => {
    expect(await failureFrom(name, succeed({}))).toEqual({ kind: 'other' })
  })
})

describe('늘리기·줄이기 실패의 분류', () => {
  const UNKNOWN = { kind: 'unknown', outsideContract: false }
  const OUTSIDE_CONTRACT = { kind: 'unknown', outsideContract: true }

  it.each(CHANGES)('%s는 10초 동안 응답이 없으면 결과를 모르고 다시 보내지 않는다', async (name) => {
    vi.useFakeTimers()
    const settled = vi.fn()
    const failure = failureFrom(name, NO_ANSWER)
    void failure.then(settled)

    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(await failure).toEqual(UNKNOWN)
    await vi.runAllTimersAsync()
    expect(sentRequests()).toHaveLength(1)
  })

  it.each([
    ['INTERNAL_ERROR', fail(500, 'INTERNAL_ERROR')],
    ['끊긴 연결', disconnect],
    ['본문이 HTML인 404', { status: 404, body: '<!doctype html>' }],
  ] satisfies [string, Answer | Handler][])('%s을 받으면 둘 모두 결과를 모르고 다시 보내지 않는다', async (_, answer) => {
    for (const name of CHANGES) expect(await failureFrom(name, answer)).toEqual(UNKNOWN)
    expect(sentPaths()).toEqual(CHANGES.map(lineOf))
  })

  it.each(CHANGES)('%s는 로그인이 끝났으면 loginEnded, 그 밖의 로그인 문제와 보내지 않은 것이면 결과를 모른다', (name) => {
    const { classify } = REQUESTS[name]
    expect(classify(new LoginError('ended'))).toEqual({ kind: 'loginEnded' })
    expect(classify(new LoginError('changed'))).toEqual(UNKNOWN)
    expect(classify(new LoginError('unavailable'))).toEqual(UNKNOWN)
    expect(classify(new RequestAbandonedError())).toEqual(UNKNOWN)
    expect(classify(new NoResponseError())).toEqual(UNKNOWN)
  })

  it.each([
    ['변경 수량과 메모의 이유를', { quantity: '1 이상', memo: '100자까지' }, { quantity: '1 이상', memo: '100자까지' }],
    ['변경 수량의 이유만', { quantity: '1 이상' }, { quantity: '1 이상' }],
    ['문자열인 이유만', { quantity: 3, memo: '100자까지' }, { memo: '100자까지' }],
    ['사유와 재고 멱등 키의 이유를 빼고', { reason: '사유', 'Idempotency-Key': '필수', memo: '100자까지' }, { memo: '100자까지' }],
    ['사유만 틀렸으면 이유 없이', { reason: '사유' }, {}],
    ['data가 null이면 이유 없이', null, {}],
    ['data가 문자열이면 이유 없이', '이유', {}],
    ['data가 배열이면 이유 없이', ['이유'], {}],
  ])('INVALID_REQUEST를 받으면 rejected이고, %s 담는다', async (_, data, reasons) => {
    for (const name of CHANGES) {
      expect(await failureFrom(name, fail(400, 'INVALID_REQUEST', data))).toEqual({ kind: 'rejected', reasons })
    }
  })

  it('줄이기가 STOCK_NOT_ENOUGH를 받으면 notEnough다', async () => {
    expect(await failureFrom('줄이기', fail(409, 'STOCK_NOT_ENOUGH'))).toEqual({ kind: 'notEnough' })
  })

  it('늘리기가 STOCK_LIMIT_EXCEEDED를 받으면 limitExceeded다', async () => {
    expect(await failureFrom('늘리기', fail(409, 'STOCK_LIMIT_EXCEEDED'))).toEqual({ kind: 'limitExceeded' })
  })

  it.each([
    ['STOCK_IDEMPOTENCY_KEY_CONFLICT', 409, 'keyConflict'],
    ['PRODUCT_NOT_FOUND', 404, 'notFound'],
    ['FORBIDDEN', 403, 'forbidden'],
  ])('늘리기와 줄이기가 %s를 받으면 상태 코드와 상관없이 정한 분류가 된다', async (code, status, kind) => {
    for (const name of CHANGES) {
      expect(await failureFrom(name, fail(status, code))).toEqual({ kind })
      expect(await failureFrom(name, fail(400, code))).toEqual({ kind })
    }
  })

  it.each([
    ['늘리기', 409, 'STOCK_NOT_ENOUGH'],
    ['줄이기', 409, 'STOCK_LIMIT_EXCEEDED'],
    ['늘리기', 400, 'SOMETHING_NEW'],
    ['줄이기', 400, 'SOMETHING_NEW'],
  ] as const)('%s가 그 요청의 계약에 없는 %i %s를 받으면 계약 밖의 응답이고 결과를 모른다', async (name, status, code) => {
    expect(await failureFrom(name, fail(status, code))).toEqual(OUTSIDE_CONTRACT)
  })

  it.each(CHANGES)('%s가 검사를 통과하지 못한 성공 응답을 받으면 계약 밖의 응답이고 결과를 모른다', async (name) => {
    expect(await failureFrom(name, { status: 200, body: { code: 'OK' } })).toEqual(OUTSIDE_CONTRACT)
    expect(await failureFrom(name, succeed({ stockQuantity: -1 }))).toEqual(OUTSIDE_CONTRACT)
  })
})

describe('오류에 남는 것', () => {
  const DATA = { quantity: 'secret-reason', memo: 'secret-reason' }

  it('거절의 오류는 code를 담고, data는 INVALID_REQUEST일 때만 담는다', async () => {
    const invalid = await errorFrom('늘리기', fail(400, 'INVALID_REQUEST', DATA))
    expect(invalid).toBeInstanceOf(AdminStockError)
    expect(invalid).toMatchObject({ code: 'INVALID_REQUEST', data: DATA })

    const forbidden = await errorFrom('늘리기', fail(403, 'FORBIDDEN', DATA))
    expect((forbidden as AdminStockError).code).toBe('FORBIDDEN')
    expect((forbidden as AdminStockError).data).toBeUndefined()
  })

  it.each([
    ['로그인이 필요하다는 응답', [UNAUTHORIZED, UNAUTHORIZED]],
    ['입력이 거부된 응답', [fail(400, 'INVALID_REQUEST', DATA)]],
    ['서버 오류', [fail(500, 'INTERNAL_ERROR', DATA)]],
    ['계약에 없는 code', [fail(400, 'secret-code', DATA)]],
    ['code가 없는 오류 응답', [{ status: 502, body: 'secret-body' }]],
    ['모양이 어긋난 성공 응답', [succeed({ productId: 'secret-id', stockQuantity: 'secret-quantity' })]],
  ] satisfies [string, Answer[]][])(
    '%s의 오류를 console에 펼쳐도 토큰과 받은 값이 없고 원래 오류도 달지 않는다',
    async (_, answers) => {
      for (const name of REQUEST_NAMES) {
        answerWith(REISSUE, reissued())
        const error = await errorFrom(name, ...answers)

        const ownValues = Object.getOwnPropertyNames(error).map((key) => Reflect.get(error, key) as unknown)
        expect(JSON.stringify(ownValues)).not.toMatch(/access-token|Bearer|admin@example\.com|secret|stock-key/)
        expect(`${error.message}\n${error.stack}`).not.toMatch(/UNAUTHORIZED|INVALID_REQUEST|INTERNAL_ERROR/)
        expect(error.cause).toBeUndefined()
      }
    },
  )
})
