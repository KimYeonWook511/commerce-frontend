import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { loginAnswer, memberIdOf, signIn, signOut } from '../../test/member'
import { LoginError } from '../client'
import { MalformedResponseError, NoResponseError, RequestAbandonedError } from '../errors'
import {
  AdminProductError,
  classifyAdminProductChangeError,
  classifyAdminProductQueryError,
  createAdminProduct,
  deleteAdminProduct,
  getAdminProduct,
  getAdminProducts,
  updateAdminProduct,
  type AdminProductInput,
} from './products'

const ADMIN = 'admin@example.com'
const ADMIN_ID = memberIdOf(ADMIN)
const REISSUE = '/auth/reissue'

const PRODUCT = {
  productId: 3,
  name: '오버핏 코튼 티셔츠',
  price: 29000,
  imageUrl: 'https://example.com/3.jpg',
  soldOut: false,
  description: '첫 줄\n  둘째 줄',
  status: 'ON_SALE',
}
const PAGE = {
  totalCount: 45,
  totalPages: 3,
  products: [
    PRODUCT,
    { ...PRODUCT, productId: 2, status: 'SOLD_OUT', soldOut: true },
    { ...PRODUCT, productId: 1, status: 'STOPPED', imageUrl: null, description: null },
  ],
}
const INPUT: AdminProductInput = { name: '오버핏 코튼 티셔츠', price: 29000, status: 'ON_SALE' }
const FULL_INPUT: AdminProductInput = { ...INPUT, description: '첫 줄', imageUrl: 'https://example.com/3.jpg' }

const LIST_PATH = '/admin/products'
const PRODUCT_PATH = `/admin/products/${PRODUCT.productId}`

interface SendOptions {
  isWanted?: () => boolean
}

const REQUESTS = {
  목록: {
    method: 'GET',
    path: LIST_PATH,
    status: 200,
    data: PAGE,
    result: PAGE,
    send: (): Promise<unknown> => getAdminProducts(ADMIN_ID, {}),
    classify: (error: unknown) => classifyAdminProductQueryError('list', error),
  },
  상세: {
    method: 'GET',
    path: PRODUCT_PATH,
    status: 200,
    data: PRODUCT,
    result: PRODUCT,
    send: (): Promise<unknown> => getAdminProduct(ADMIN_ID, PRODUCT.productId),
    classify: (error: unknown) => classifyAdminProductQueryError('detail', error),
  },
  등록: {
    method: 'POST',
    path: LIST_PATH,
    status: 201,
    data: PRODUCT,
    result: PRODUCT,
    send: (options?: SendOptions): Promise<unknown> => createAdminProduct(ADMIN_ID, FULL_INPUT, options),
    classify: (error: unknown) => classifyAdminProductChangeError('create', error),
  },
  수정: {
    method: 'PUT',
    path: PRODUCT_PATH,
    status: 200,
    data: PRODUCT,
    result: PRODUCT,
    send: (options?: SendOptions): Promise<unknown> =>
      updateAdminProduct(ADMIN_ID, PRODUCT.productId, FULL_INPUT, options),
    classify: (error: unknown) => classifyAdminProductChangeError('update', error),
  },
  삭제: {
    method: 'DELETE',
    path: PRODUCT_PATH,
    status: 200,
    data: null,
    result: undefined,
    send: (options?: SendOptions): Promise<unknown> => deleteAdminProduct(ADMIN_ID, PRODUCT.productId, options),
    classify: (error: unknown) => classifyAdminProductChangeError('delete', error),
  },
} as const
type RequestName = keyof typeof REQUESTS
const REQUEST_NAMES = Object.keys(REQUESTS) as RequestName[]
const QUERIES = ['목록', '상세'] as const
const CHANGES = ['등록', '수정', '삭제'] as const
/** 응답에 상품 하나가 오는 요청 */
const PRODUCT_REQUESTS = ['상세', '등록', '수정'] as const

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

const lineOf = (name: RequestName) => `${REQUESTS[name].method} ${REQUESTS[name].path}`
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
  it.each(REQUEST_NAMES)('%s은 정한 메서드와 주소로 화면이 보고 있는 회원의 토큰을 실어 한 번 보낸다', async (name) => {
    const { status, data, result, send } = REQUESTS[name]
    answerTo(name, succeed(data, status))

    await expect(send()).resolves.toEqual(result)
    expect(sentPaths()).toEqual([lineOf(name)])
    expect(sentRequests()[0].headers).toMatchObject({ authorization: 'Bearer test-access-token' })
  })

  it.each(['목록', '상세', '삭제'] as const)('%s은 본문을 싣지 않는다', async (name) => {
    answerTo(name, succeed(REQUESTS[name].data))
    await REQUESTS[name].send()

    expect(sentRequests()[0].body).toBeUndefined()
  })

  it.each([
    ['조건이 없으면 아무것도', {}, []],
    ['있는 조건만', { sort: 'PRICE_ASC', page: '2' }, [['sort', 'PRICE_ASC'], ['page', '2']]],
    [
      '계약에 맞지 않는 조건도 그대로',
      { keyword: ' 100% 면&린넨+울_#1=? ', sort: 'popular', page: '1.5' },
      [['keyword', ' 100% 면&린넨+울_#1=? '], ['sort', 'popular'], ['page', '1.5']],
    ],
  ])('목록은 %s 싣고, 한 페이지의 상품 개수는 보내지 않는다', async (_, conditions, expected) => {
    answerTo('목록', succeed(PAGE))
    await getAdminProducts(ADMIN_ID, conditions)

    const { searchParams } = new URL(sentRequests()[0].url, 'http://localhost')
    expect([...searchParams]).toEqual(expected)
  })

  it.each([
    ['필수 값만', INPUT],
    ['설명을 더한 값만', { ...INPUT, description: '설명' }],
    ['사진 주소를 더한 값만', { ...INPUT, imageUrl: 'https://example.com/a.jpg' }],
    ['다섯 값을', FULL_INPUT],
  ])('등록과 수정은 받은 %s 싣는다', async (_, input) => {
    answerTo('등록', succeed(PRODUCT, 201))
    await createAdminProduct(ADMIN_ID, input)
    answerTo('수정', succeed(PRODUCT))
    await updateAdminProduct(ADMIN_ID, PRODUCT.productId, input)

    expect(sentRequests().map(({ body }) => body)).toEqual([input, input])
  })

  it.each(CHANGES)('%s은 보낼 때가 지났으면 처음부터 나가지 않는다', async (name) => {
    expect(await errorOf(REQUESTS[name].send({ isWanted: () => false }))).toBeInstanceOf(RequestAbandonedError)
    expect(sentRequests()).toHaveLength(0)
  })

  it.each(CHANGES)('%s은 로그인을 이어 가는 동안 보낼 때가 지나면 다시 나가지 않는다', async (name) => {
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
  it.each(REQUEST_NAMES)('%s은 로그인을 이어 간 뒤 같은 내용으로 한 번만 다시 보낸다', async (name) => {
    const { status, data, result, send } = REQUESTS[name]
    answerTo(name, UNAUTHORIZED, succeed(data, status))
    answerWith(REISSUE, reissued())

    await expect(send()).resolves.toEqual(result)
    expect(sentPaths()).toEqual([lineOf(name), REISSUE_LINE, lineOf(name)])
    const [first, , second] = sentRequests()
    expect(second).toEqual({ ...first, headers: { ...first.headers, authorization: 'Bearer reissued-access-token' } })
  })

  it.each(REQUEST_NAMES)('%s은 다시 보낸 것도 거부되면 더 보내지 않는다', async (name) => {
    answerWith(REISSUE, reissued())

    expect(await errorFrom(name, UNAUTHORIZED, UNAUTHORIZED)).toMatchObject({ name: 'LoginError', reason: 'unavailable' })
    expect(sentPaths()).toEqual([lineOf(name), REISSUE_LINE, lineOf(name)])
  })
})

describe('성공 응답', () => {
  it('목록은 판매 상태 셋의 상품을 계약의 항목만 받은 순서대로 돌려준다', async () => {
    const products = PAGE.products.map((product) => ({ ...product, extra: '모르는 값' }))
    answerTo('목록', succeed({ ...PAGE, products, extra: '모르는 값' }))

    await expect(getAdminProducts(ADMIN_ID, {})).resolves.toEqual(PAGE)
  })

  it('상품이 없는 목록도 받아들인다', async () => {
    const empty = { totalCount: 0, totalPages: 0, products: [] }
    answerTo('목록', succeed(empty))

    await expect(getAdminProducts(ADMIN_ID, {})).resolves.toEqual(empty)
  })

  it.each(PRODUCT_REQUESTS)('%s은 계약의 항목만 돌려준다', async (name) => {
    const { status, send } = REQUESTS[name]
    answerTo(name, succeed({ ...PRODUCT, extra: '모르는 값' }, status))

    await expect(send()).resolves.toEqual(PRODUCT)
  })

  it.each(PRODUCT_REQUESTS)('%s은 설명과 사진이 없는 상품도 받아들인다', async (name) => {
    const { status, send } = REQUESTS[name]
    const product = { ...PRODUCT, description: null, imageUrl: null }
    answerTo(name, succeed(product, status))

    await expect(send()).resolves.toEqual(product)
  })

  it.each(['등록', '수정'] as const)('%s은 보낸 값과 다른 값의 상품도 받은 대로 돌려준다', async (name) => {
    const { status, send } = REQUESTS[name]
    const product = { ...PRODUCT, name: '다듬은 이름', price: 1, status: 'STOPPED', description: null }
    answerTo(name, succeed(product, status))

    await expect(send()).resolves.toEqual(product)
  })

  it.each([
    ['객체', { productId: 'x' }],
    ['빠진 값', undefined],
  ])('삭제는 data가 %s이어도 받아들인다', async (_, data) => {
    answerTo('삭제', succeed(data))

    await expect(deleteAdminProduct(ADMIN_ID, PRODUCT.productId)).resolves.toBeUndefined()
  })
})

describe('응답 검사', () => {
  it.each([
    ['상품 번호가 0이다', { productId: 0 }],
    ['상품 번호가 문자열이다', { productId: '3' }],
    ['이름이 없다', { name: undefined }],
    ['이름이 빈 문자열이다', { name: '' }],
    ['가격이 0이다', { price: 0 }],
    ['가격이 정수가 아니다', { price: 1.5 }],
    ['사진 주소가 없다', { imageUrl: undefined }],
    ['사진 주소가 문자열이 아니다', { imageUrl: 3 }],
    ['품절 여부가 없다', { soldOut: undefined }],
    ['품절 여부가 문자열이다', { soldOut: 'false' }],
    ['설명이 없다', { description: undefined }],
    ['설명이 문자열이 아니다', { description: 3 }],
    ['판매 상태가 없다', { status: undefined }],
    ['판매 상태가 모르는 값이다', { status: 'HIDDEN' }],
    ['판매 상태가 null이다', { status: null }],
  ])('%s면 목록·상세·등록·수정 모두 받아들이지 않는다', async (_, change) => {
    const products = [PRODUCT, { ...PRODUCT, ...change }]
    expect(await errorFrom('목록', succeed({ ...PAGE, products }))).toBeInstanceOf(MalformedResponseError)
    for (const name of PRODUCT_REQUESTS) {
      const answer = succeed({ ...PRODUCT, ...change }, REQUESTS[name].status)
      expect(await errorFrom(name, answer)).toBeInstanceOf(MalformedResponseError)
    }
  })

  it.each([
    ['전체 상품 수가 음수다', { totalCount: -1 }],
    ['전체 상품 수가 없다', { totalCount: undefined }],
    ['페이지 수가 정수가 아니다', { totalPages: 1.5 }],
    ['페이지 수가 문자열이다', { totalPages: '3' }],
    ['상품이 배열이 아니다', { products: {} }],
    ['상품이 없다', { products: undefined }],
    ['상품 자리에 null이 있다', { products: [null] }],
  ])('%s면 목록을 받아들이지 않는다', async (_, change) => {
    expect(await errorFrom('목록', succeed({ ...PAGE, ...change }))).toBeInstanceOf(MalformedResponseError)
  })

  it.each(['상세', '수정'] as const)('%s은 요청한 번호와 다른 상품을 받아들이지 않는다', async (name) => {
    const answer = succeed({ ...PRODUCT, productId: PRODUCT.productId + 1 })

    expect(await errorFrom(name, answer)).toBeInstanceOf(MalformedResponseError)
  })

  it.each(REQUEST_NAMES)('%s은 정한 상태와 code SUCCESS가 모두 맞을 때만 받아들인다', async (name) => {
    const { status, data } = REQUESTS[name]
    const answers: Answer[] = [
      succeed(data, status === 201 ? 200 : 201),
      { status, body: { code: 'OK', message: '성공', data } },
      { status, body: { data } },
      { status, body: '<!doctype html>' },
      { status },
    ]
    for (const answer of answers) {
      expect(await errorFrom(name, answer)).toBeInstanceOf(MalformedResponseError)
    }
  })

  it.each(['목록', ...PRODUCT_REQUESTS] as const)('%s은 data가 null이면 받아들이지 않는다', async (name) => {
    expect(await errorFrom(name, succeed(null, REQUESTS[name].status))).toBeInstanceOf(MalformedResponseError)
  })
})

describe('조회 실패의 분류', () => {
  it.each(QUERIES)('%s은 10초 동안 응답이 없으면 failed다', async (name) => {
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
  ] satisfies [string, Answer | Handler][])('%s을 받으면 목록과 상세 모두 failed다', async (_, answer) => {
    for (const name of QUERIES) expect(await failureFrom(name, answer)).toEqual({ kind: 'failed' })
  })

  it.each(['ended', 'changed', 'unavailable'] as const)('로그인이 이어지지 않으면(%s) failed다', (reason) => {
    for (const name of QUERIES) expect(REQUESTS[name].classify(new LoginError(reason))).toEqual({ kind: 'failed' })
  })

  it('상세가 PRODUCT_NOT_FOUND를 받으면 상태 코드와 상관없이 notFound다', async () => {
    expect(await failureFrom('상세', fail(404, 'PRODUCT_NOT_FOUND'))).toEqual({ kind: 'notFound' })
    expect(await failureFrom('상세', fail(400, 'PRODUCT_NOT_FOUND'))).toEqual({ kind: 'notFound' })
  })

  it.each(QUERIES)('%s이 FORBIDDEN을 받으면 forbidden이다', async (name) => {
    expect(await failureFrom(name, fail(403, 'FORBIDDEN'))).toEqual({ kind: 'forbidden' })
  })

  it.each([
    ['검색어의 이유가 있으면 그 이유를', { keyword: '검색어는 50자까지입니다', page: '1 이상' }, '검색어는 50자까지입니다'],
    ['검색어의 이유가 문자열이 아니면 정해 둔 이유를', { keyword: 3 }, '검색어가 너무 깁니다.'],
    ['다른 값의 이유만 있으면 null을', { page: '1 이상' }, null],
    ['이유가 하나도 없으면 null을', null, null],
  ])('목록이 INVALID_REQUEST를 받으면 invalid이고, %s 담는다', async (_, data, keywordReason) => {
    expect(await failureFrom('목록', fail(400, 'INVALID_REQUEST', data))).toEqual({ kind: 'invalid', keywordReason })
  })

  it.each([
    ['목록', 404, 'PRODUCT_NOT_FOUND'],
    ['목록', 400, 'SOMETHING_NEW'],
    ['상세', 400, 'INVALID_REQUEST'],
    ['상세', 404, 'SOMETHING_NEW'],
  ] as const)('%s이 그 요청의 계약에 없는 %i %s를 받으면 other다', async (name, status, code) => {
    expect(await failureFrom(name, fail(status, code))).toEqual({ kind: 'other' })
  })

  it.each(QUERIES)('%s이 검사를 통과하지 못한 성공 응답을 받으면 other다', async (name) => {
    expect(await failureFrom(name, succeed({ ...REQUESTS[name].data, products: null, status: null }))).toEqual({
      kind: 'other',
    })
  })
})

describe('등록·수정·삭제 실패의 분류', () => {
  const UNKNOWN = { kind: 'unknown', outsideContract: false }
  const OUTSIDE_CONTRACT = { kind: 'unknown', outsideContract: true }

  it.each(CHANGES)('%s은 10초 동안 응답이 없으면 결과를 모르고 다시 보내지 않는다', async (name) => {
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
  ] satisfies [string, Answer | Handler][])('%s을 받으면 셋 모두 결과를 모르고 다시 보내지 않는다', async (_, answer) => {
    for (const name of CHANGES) expect(await failureFrom(name, answer)).toEqual(UNKNOWN)
    expect(sentPaths()).toEqual(CHANGES.map(lineOf))
  })

  it.each(CHANGES)('%s은 로그인이 끝났으면 loginEnded, 그 밖의 로그인 문제와 보내지 않은 것이면 결과를 모른다', (name) => {
    const { classify } = REQUESTS[name]
    expect(classify(new LoginError('ended'))).toEqual({ kind: 'loginEnded' })
    expect(classify(new LoginError('changed'))).toEqual(UNKNOWN)
    expect(classify(new LoginError('unavailable'))).toEqual(UNKNOWN)
    expect(classify(new RequestAbandonedError())).toEqual(UNKNOWN)
    expect(classify(new NoResponseError())).toEqual(UNKNOWN)
  })

  it.each(['등록', '수정'] as const)(
    '%s이 INVALID_REQUEST를 받으면 rejected이고, 폼의 칸 가운데 이유가 문자열인 것만 담는다',
    async (name) => {
      const reasons = {
        name: '이름은 50자까지입니다',
        price: '1원 이상입니다',
        status: '판매 상태를 확인해 주세요',
        description: '설명은 2,000자까지입니다',
        imageUrl: 'https://로 시작해야 합니다',
      }
      expect(await failureFrom(name, fail(400, 'INVALID_REQUEST', { ...reasons, stockQuantity: '모르는 칸' }))).toEqual({
        kind: 'rejected',
        reasons,
      })
      expect(await failureFrom(name, fail(400, 'INVALID_REQUEST', { name: 3, price: null, status: '이유' }))).toEqual({
        kind: 'rejected',
        reasons: { status: '이유' },
      })
    },
  )

  it.each([
    ['null', null],
    ['문자열', '이유'],
    ['배열', ['이유']],
    ['모르는 칸만 든 객체', { stockQuantity: '이유' }],
  ])('등록과 수정이 받은 INVALID_REQUEST의 data가 %s이면 이유 없이 rejected다', async (_, data) => {
    for (const name of ['등록', '수정'] as const) {
      expect(await failureFrom(name, fail(400, 'INVALID_REQUEST', data))).toEqual({ kind: 'rejected', reasons: {} })
    }
  })

  it.each(['수정', '삭제'] as const)('%s이 PRODUCT_NOT_FOUND를 받으면 notFound다', async (name) => {
    expect(await failureFrom(name, fail(404, 'PRODUCT_NOT_FOUND'))).toEqual({ kind: 'notFound' })
  })

  it.each(CHANGES)('%s이 FORBIDDEN을 받으면 forbidden이다', async (name) => {
    expect(await failureFrom(name, fail(403, 'FORBIDDEN'))).toEqual({ kind: 'forbidden' })
  })

  it.each([
    ['등록', 404, 'PRODUCT_NOT_FOUND'],
    ['등록', 400, 'SOMETHING_NEW'],
    ['수정', 400, 'SOMETHING_NEW'],
    ['삭제', 400, 'INVALID_REQUEST'],
    ['삭제', 400, 'SOMETHING_NEW'],
  ] as const)('%s이 그 요청의 계약에 없는 %i %s를 받으면 계약 밖의 응답이고 결과를 모른다', async (name, status, code) => {
    expect(await failureFrom(name, fail(status, code))).toEqual(OUTSIDE_CONTRACT)
  })

  it.each(CHANGES)('%s이 검사를 통과하지 못한 성공 응답을 받으면 계약 밖의 응답이고 결과를 모른다', async (name) => {
    expect(await failureFrom(name, { status: REQUESTS[name].status, body: { code: 'OK' } })).toEqual(OUTSIDE_CONTRACT)
  })
})

describe('오류에 남는 것', () => {
  const DATA = { keyword: 'secret-reason', name: 'secret-reason' }

  it('거절의 오류는 code를 담고, data는 INVALID_REQUEST일 때만 담는다', async () => {
    const invalid = await errorFrom('등록', fail(400, 'INVALID_REQUEST', DATA))
    expect(invalid).toBeInstanceOf(AdminProductError)
    expect(invalid).toMatchObject({ code: 'INVALID_REQUEST', data: DATA })

    const forbidden = await errorFrom('등록', fail(403, 'FORBIDDEN', DATA))
    expect((forbidden as AdminProductError).code).toBe('FORBIDDEN')
    expect((forbidden as AdminProductError).data).toBeUndefined()
  })

  it.each([
    ['로그인이 필요하다는 응답', [UNAUTHORIZED, UNAUTHORIZED]],
    ['입력이 거부된 응답', [fail(400, 'INVALID_REQUEST', DATA)]],
    ['서버 오류', [fail(500, 'INTERNAL_ERROR', DATA)]],
    ['계약에 없는 code', [fail(400, 'secret-code', DATA)]],
    ['code가 없는 오류 응답', [{ status: 502, body: 'secret-body' }]],
    ['모양이 어긋난 성공 응답', [{ status: 200, body: { code: 'secret-code', data: { name: 'secret-name' } } }]],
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
