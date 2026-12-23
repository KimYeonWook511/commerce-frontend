import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_ANSWER, answerWith, sentRequests, type Answer } from '../test/authServer'
import { signIn, signOut } from '../test/member'
import { ProductQueryError, getProduct, getProducts, type ProductConditions } from './products'

const SUMMARY = {
  productId: 3,
  name: '오버핏 코튼 티셔츠',
  price: 29000,
  imageUrl: 'https://example.com/3.jpg',
  soldOut: false,
}
const PAGE = { totalCount: 45, totalPages: 3, products: [SUMMARY, { ...SUMMARY, productId: 2, imageUrl: null, soldOut: true }] }
const DETAIL = { ...SUMMARY, description: '첫 줄\n  둘째 줄', stockQuantity: 5 }

const LIST_PATH = '/products'
const DETAIL_PATH = `/products/${DETAIL.productId}`

const succeed = (data: unknown): Answer => ({ status: 200, body: { code: 'SUCCESS', message: '성공', data } })
const fail = (status: number, code: unknown, data: unknown = null): Answer => ({
  status,
  body: { code, message: '실패', data },
})

const REQUESTS = {
  목록: { path: LIST_PATH, data: PAGE, send: () => getProducts({}) },
  상세: { path: DETAIL_PATH, data: DETAIL, send: () => getProduct(DETAIL.productId) },
}
type RequestName = keyof typeof REQUESTS
const REQUEST_NAMES = Object.keys(REQUESTS) as RequestName[]

const errorOf = async (request: Promise<unknown>): Promise<ProductQueryError> => {
  const error = await request.then(
    () => null,
    (reason: unknown) => reason,
  )
  if (!(error instanceof ProductQueryError)) throw new Error('ProductQueryError로 끝나지 않았습니다')
  return error
}

/** 정한 답을 받은 요청의 오류 */
const errorFrom = (name: RequestName, answer: Answer) => {
  answerWith(REQUESTS[name].path, answer)
  return errorOf(REQUESTS[name].send())
}

const failureFrom = async (name: RequestName, answer: Answer) => (await errorFrom(name, answer)).failure

/** 조건을 실어 보낸 목록 요청의 query string */
const sentQuery = async (conditions: ProductConditions) => {
  answerWith(LIST_PATH, succeed(PAGE))
  await getProducts(conditions)
  return new URL(sentRequests()[0].url, 'http://localhost').search
}

describe('보내는 요청', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    signOut()
  })

  it.each(REQUEST_NAMES)('%s은 로그인한 채로도 토큰과 쿠키 없이 GET으로 보낸다', async (name) => {
    signIn('buyer@example.com')
    const { path, data, send } = REQUESTS[name]
    answerWith(path, succeed(data))
    await send()

    expect(sentRequests()).toHaveLength(1)
    const [request] = sentRequests()
    expect(request).toMatchObject({
      method: 'GET',
      url: `${import.meta.env.VITE_API_BASE_URL ?? ''}${path}`,
      withCredentials: false,
    })
    expect(Object.keys(request.headers)).not.toContain('authorization')
  })

  it('없는 조건은 싣지 않고, 있는 조건만 받은 문자열 그대로 싣는다', async () => {
    expect(await sentQuery({ sort: 'PRICE_ASC', page: '2' })).toBe('?sort=PRICE_ASC&page=2')
  })

  it('계약에 맞지 않는 정렬과 페이지도 그대로 보내고, 상품 개수는 보내지 않는다', async () => {
    const query = new URLSearchParams(await sentQuery({ keyword: '셔츠', sort: 'popular', page: '1.5' }))

    expect([...query]).toEqual([
      ['keyword', '셔츠'],
      ['sort', 'popular'],
      ['page', '1.5'],
    ])
  })

  it.each([' 셔츠 ', '%', '_', '100% 면&린넨+울_#1=?', '가'.repeat(51)])(
    '검색어 "%s"를 다듬지 않고 인코딩해 보낸다',
    async (keyword) => {
      const query = new URLSearchParams(await sentQuery({ keyword }))

      expect([...query]).toEqual([['keyword', keyword]])
    },
  )
})

describe('성공 응답', () => {
  it('목록은 전체 상품 수, 페이지 수, 상품마다 계약의 항목만 받은 순서대로 돌려준다', async () => {
    const products = PAGE.products.map((product) => ({ ...product, extra: '모르는 값' }))
    answerWith(LIST_PATH, succeed({ ...PAGE, products, extra: '모르는 값' }))

    await expect(getProducts({})).resolves.toEqual(PAGE)
  })

  it('상품이 없는 목록도 받아들인다', async () => {
    const empty = { totalCount: 0, totalPages: 0, products: [] }
    answerWith(LIST_PATH, succeed(empty))

    await expect(getProducts({})).resolves.toEqual(empty)
  })

  it('상세는 계약의 항목만 돌려준다', async () => {
    answerWith(DETAIL_PATH, succeed({ ...DETAIL, extra: '모르는 값' }))

    await expect(getProduct(DETAIL.productId)).resolves.toEqual(DETAIL)
  })

  it('설명과 사진이 없는 상세도 받아들인다', async () => {
    const detail = { ...DETAIL, description: null, imageUrl: null }
    answerWith(DETAIL_PATH, succeed(detail))

    await expect(getProduct(DETAIL.productId)).resolves.toEqual(detail)
  })

  it.each([
    ['51자인 이름', { name: '가'.repeat(51) }],
    ['상한을 넘는 가격', { price: 10_000_001 }],
    ['https가 아닌 사진 주소', { imageUrl: 'http://example.com/3.jpg' }],
  ])('%s은 목록과 상세 모두 받은 대로 돌려준다', async (_, change) => {
    const page = { ...PAGE, products: [{ ...SUMMARY, ...change }] }
    answerWith(LIST_PATH, succeed(page))
    await expect(getProducts({})).resolves.toEqual(page)

    const detail = { ...DETAIL, ...change }
    answerWith(DETAIL_PATH, succeed(detail))
    await expect(getProduct(DETAIL.productId)).resolves.toEqual(detail)
  })

  it.each([
    { stockQuantity: 0, soldOut: false },
    { stockQuantity: 5, soldOut: true },
  ])('재고 수량과 품절 여부가 서로 맞지 않아도 받은 대로 돌려준다: %o', async (change) => {
    const detail = { ...DETAIL, ...change }
    answerWith(DETAIL_PATH, succeed(detail))

    await expect(getProduct(DETAIL.productId)).resolves.toEqual(detail)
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
    ['가격이 문자열이다', { price: '29000' }],
    ['사진 주소가 없다', { imageUrl: undefined }],
    ['사진 주소가 문자열이 아니다', { imageUrl: 3 }],
    ['품절 여부가 없다', { soldOut: undefined }],
    ['품절 여부가 문자열이다', { soldOut: 'false' }],
  ])('%s면 목록과 상세 모두 받아들이지 않는다', async (_, change) => {
    const products = [SUMMARY, { ...SUMMARY, ...change }]
    expect(await failureFrom('목록', succeed({ ...PAGE, products }))).toEqual({ kind: 'other' })
    expect(await failureFrom('상세', succeed({ ...DETAIL, ...change }))).toEqual({ kind: 'other' })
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
    expect(await failureFrom('목록', succeed({ ...PAGE, ...change }))).toEqual({ kind: 'other' })
  })

  it.each([
    ['요청한 번호와 다른 상품이다', { productId: DETAIL.productId + 1 }],
    ['설명이 없다', { description: undefined }],
    ['설명이 문자열이 아니다', { description: 3 }],
    ['재고 수량이 음수다', { stockQuantity: -1 }],
    ['재고 수량이 정수가 아니다', { stockQuantity: 1.5 }],
    ['재고 수량이 없다', { stockQuantity: undefined }],
  ])('%s면 상세를 받아들이지 않는다', async (_, change) => {
    expect(await failureFrom('상세', succeed({ ...DETAIL, ...change }))).toEqual({ kind: 'other' })
  })

  it.each(REQUEST_NAMES)('%s은 상태 200, code SUCCESS, data가 모두 맞을 때만 받아들인다', async (name) => {
    const { data } = REQUESTS[name]
    const answers: Answer[] = [
      succeed(null),
      { status: 201, body: { code: 'SUCCESS', message: '성공', data } },
      { status: 200, body: { code: 'OK', message: '성공', data } },
      { status: 200, body: { data } },
      { status: 200, body: '<!doctype html>' },
      { status: 200 },
    ]
    for (const answer of answers) {
      expect(await failureFrom(name, answer)).toEqual({ kind: 'other' })
    }
  })
})

describe('실패 분류', () => {
  it.each(REQUEST_NAMES)('%s은 10초 동안 응답이 없으면 failed로 끝난다', async (name) => {
    vi.useFakeTimers()
    try {
      const settled = vi.fn()
      const failure = failureFrom(name, NO_ANSWER)
      void failure.then(settled)

      await vi.advanceTimersByTimeAsync(9_999)
      expect(settled).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      expect(await failure).toEqual({ kind: 'failed' })
      expect(sentRequests()).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['INTERNAL_ERROR', fail(500, 'INTERNAL_ERROR')],
    ['본문이 없는 503', { status: 503 }],
    ['본문이 없는 404', { status: 404 }],
    ['본문이 없는 401', { status: 401 }],
    ['본문이 HTML인 404', { status: 404, body: '<!doctype html>' }],
    ['code가 빈 문자열인 400', fail(400, '')],
    ['code가 문자열이 아닌 400', fail(400, 400)],
  ] satisfies [string, Answer][])('%s을 받으면 목록과 상세 모두 failed다', async (_, answer) => {
    for (const name of REQUEST_NAMES) {
      expect(await failureFrom(name, answer)).toEqual({ kind: 'failed' })
    }
  })

  it('상세가 PRODUCT_NOT_FOUND를 받으면 상태 코드와 상관없이 notFound다', async () => {
    expect(await failureFrom('상세', fail(404, 'PRODUCT_NOT_FOUND'))).toEqual({ kind: 'notFound' })
    expect(await failureFrom('상세', fail(400, 'PRODUCT_NOT_FOUND'))).toEqual({ kind: 'notFound' })
  })

  it.each([
    ['검색어의 이유가 있으면 그 이유를', { keyword: '검색어는 50자까지입니다', page: '1 이상' }, '검색어는 50자까지입니다'],
    ['검색어의 이유가 문자열이 아니면 정해 둔 이유를', { keyword: 3 }, '검색어가 너무 깁니다.'],
    ['검색어의 이유가 null이면 정해 둔 이유를', { keyword: null }, '검색어가 너무 깁니다.'],
    ['다른 값의 이유만 있으면 null을', { page: '1 이상' }, null],
    ['이유가 하나도 없으면 null을', null, null],
  ])('목록이 INVALID_REQUEST를 받으면 invalid이고, %s 담는다', async (_, data, keywordReason) => {
    expect(await failureFrom('목록', fail(400, 'INVALID_REQUEST', data))).toEqual({ kind: 'invalid', keywordReason })
  })

  it.each([
    ['목록', 404, 'PRODUCT_NOT_FOUND'],
    ['목록', 401, 'UNAUTHORIZED'],
    ['목록', 418, 'SOMETHING_NEW'],
    ['상세', 400, 'INVALID_REQUEST'],
    ['상세', 401, 'UNAUTHORIZED'],
    ['상세', 500, 'SOMETHING_NEW'],
  ] as const)('%s이 계약에 없는 %i %s를 받으면 other다', async (name, status, code) => {
    expect(await failureFrom(name, fail(status, code))).toEqual({ kind: 'other' })
  })

  it.each([
    ['계약에 없는 code', fail(400, 'secret-code', { keyword: 'secret-data' })],
    ['검사를 통과하지 못한 성공 응답', succeed({ ...DETAIL, name: 'secret-name', price: 'secret-price' })],
  ])('%s의 오류에 받은 값이 없고 원래 오류도 달지 않는다', async (_, answer) => {
    const error = await errorFrom('상세', answer)

    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('secret')
    expect(error.cause).toBeUndefined()
  })
})
