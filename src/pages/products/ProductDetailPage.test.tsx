import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager } from '@tanstack/react-query'
import { type RouteObject } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Header from '../../components/layout/Header'
import { addMockProduct, changeMockProduct, findMockProduct, resetMockProducts } from '../../mocks/products'
import { advance, fill, goBack, openApp, press as pressElement, refresh, screenOf, type App } from '../../test/app'
import {
  NO_ANSWER,
  answerWith,
  disconnect,
  handleWith,
  sentRequests,
  type Answer,
  type Handler,
  type Path,
} from '../../test/authServer'
import {
  ADD_CART_ITEM,
  CHANGE_CART_ITEM_QUANTITY,
  GET_CART,
  addedCartItemAnswer,
  cartErrorAnswer,
  cartLinesOf,
  fillCart,
  holdNext as holdNextRequest,
  runCartServer,
  sentAdditions,
} from '../../test/cart'
import { answerAsMember, loginAnswer, memberIdOf, signIn, signOut } from '../../test/member'
import { createRequests } from '../../test/orders'
import {
  PRODUCT_NOT_FOUND,
  answerMockProducts,
  answerProductList,
  detailOf,
  productDetailAnswer,
} from '../../test/products'
import { renderWithProviders } from '../../test/render'
import CartPage from '../cart/CartPage'
import ErrorPage from '../ErrorPage'
import ProductDetailPage from './ProductDetailPage'

vi.mock('sonner', () => ({ toast: { warning: vi.fn(), error: vi.fn() } }))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const DETAIL = '/products/1'
const NOT_FOUND = '상품을 찾을 수 없습니다.'
const FAILED = '상품을 불러오지 못했습니다.'
/** 처음 부른 뒤 3번 다시 부를 때까지 */
const UNTIL_GIVEN_UP = 9_000

const fail = (status: number, code: string): Answer => ({ status, body: { code, message: '실패', data: null } })
const SERVER_ERROR = fail(500, 'INTERNAL_ERROR')
const OUTSIDE_CONTRACT = productDetailAnswer({ ...detailOf(1), price: 0 })

const detailRequests = () => sentRequests().filter(({ url }) => /\/products\/[^/]+$/.test(url))
const isLoading = () => screen.queryByRole('status', { name: '불러오는 중' }) !== null
const listLink = () => screen.getByRole('link', { name: '← 목록으로' })
const buttonOf = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })

/** 다음 상세 조회의 답을 붙잡는다. 놓을 때 답을 정한다. */
const holdDetail = () => {
  let release!: (answer: Answer) => void
  handleWith(DETAIL, () => new Promise((resolve) => (release = resolve)))
  return async (answer: Answer) => {
    release(answer)
    await advance(0)
  }
}

const returnToTab = async () => {
  act(() => {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
  })
  await advance(0)
}

const renderPage = (productId: string) =>
  renderWithProviders(<ProductDetailPage />, {
    route: `/products/${productId}`,
    path: '/products/:productId',
    routes: [
      { path: '/order-sheet', element: <p>주문서 화면</p> },
      { path: '/login', element: <p>로그인 화면</p> },
    ],
  })

const click = (name: string, times = 1) =>
  act(() => {
    for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole('button', { name }))
  })

const quantity = () => screen.getByRole('button', { name: '수량 늘리기' }).previousElementSibling?.textContent

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  vi.mocked(toast.warning).mockReset()
  resetMockProducts()
  runCartServer()
  signIn('buyer@example.com')
  answerAsMember()
  answerProductList()
  answerMockProducts(1, 2)
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ProductDetailPage', () => {
  it('없는 상품이면 다시 부르지 않고 찾을 수 없다는 안내와 목록 링크를 보인다', async () => {
    handleWith('/products/999', async () => PRODUCT_NOT_FOUND)
    renderPage('999')

    await advance(10_000)

    expect(detailRequests()).toHaveLength(1)
    expect(screen.getByText(NOT_FOUND)).toBeTruthy()
    expect(listLink().getAttribute('href')).toBe('/')
    expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()
  })

  it.each(['abc', '0', '1e2', '-1', '1.5'])('주소의 상품 번호가 %s이면 묻지 않고 찾을 수 없다고 보인다', async (productId) => {
    renderPage(productId)

    await advance(10_000)

    expect(detailRequests()).toHaveLength(0)
    expect(screen.getByText(NOT_FOUND)).toBeTruthy()
    expect(listLink().getAttribute('href')).toBe('/')
    expect(isLoading()).toBe(false)
  })

  it.each<[string, Answer, boolean]>([
    ['서버 오류를 받으면', SERVER_ERROR, true],
    ['오프라인에서 실패하면', SERVER_ERROR, false],
    ['본문 없는 404를 받으면', { status: 404 }, true],
    ['본문 없는 429를 받으면', { status: 429 }, true],
  ])('%s 3초 간격으로 3번 다시 부른 뒤 알리고, 다시 불러오기를 누르면 불러오는 중부터 새로 조회한다', async (_, answer, isOnline) => {
    onlineManager.setOnline(isOnline)
    handleWith(DETAIL, async () => answer)
    renderPage('1')

    await advance(0)
    expect(detailRequests()).toHaveLength(1)
    await advance(2_999)
    expect(detailRequests()).toHaveLength(1)
    await advance(1)
    expect(detailRequests()).toHaveLength(2)
    await advance(5_999)
    expect(isLoading()).toBe(true)
    expect(screen.queryByText(FAILED)).toBeNull()

    await advance(1)
    expect(detailRequests()).toHaveLength(4)
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(listLink().getAttribute('href')).toBe('/')
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()
    await advance(60_000)
    expect(detailRequests()).toHaveLength(4)

    const release = holdDetail()
    await click('다시 불러오기')
    await advance(0)
    expect(detailRequests()).toHaveLength(5)
    expect(isLoading()).toBe(true)
    expect(screen.queryByText(FAILED)).toBeNull()

    await release(productDetailAnswer(detailOf(1)))
    expect(screen.getByRole('heading', { name: '상품 1' })).toBeTruthy()
  })

  it.each<[string, Answer, string, number]>([
    ['찾을 수 없다는 답을 받으면 찾을 수 없다고', PRODUCT_NOT_FOUND, NOT_FOUND, 2],
    ['끝내 실패하면 불러오지 못했다고', SERVER_ERROR, FAILED, 5],
  ])('탭으로 돌아와 다시 조회하는 동안 보던 상품이 남고, %s 보인다', async (_, answer, message, count) => {
    renderPage('1')
    await advance(0)
    const release = holdDetail()
    await returnToTab()
    expect(detailRequests()).toHaveLength(2)
    expect(isLoading()).toBe(false)
    expect(buttonOf('주문하기').disabled).toBe(false)

    handleWith(DETAIL, async () => answer)
    await release(answer)
    await advance(UNTIL_GIVEN_UP)

    expect(detailRequests()).toHaveLength(count)
    expect(screen.getByText(message)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()
  })

  it('다시 부른 조회가 답을 받으면 상품을 보인다', async () => {
    answerWith(DETAIL, SERVER_ERROR)
    renderPage('1')

    await advance(60_000)

    expect(detailRequests()).toHaveLength(2)
    expect(buttonOf('주문하기').disabled).toBe(false)
  })

  it('주문하기는 주문을 만들지 않고 고른 상품·수량과 주문 경로 DIRECT, 회원 번호를 state에 담아 주문서를 연다', async () => {
    const { router } = renderPage('1')
    await advance(0)
    await click('수량 늘리기', 2)

    await click('주문하기')

    expect(router.state.location.pathname).toBe('/order-sheet')
    expect(router.state.location.state).toEqual({
      items: [{ productId: 1, quantity: 3 }],
      orderSource: 'DIRECT',
      memberId: memberIdOf('buyer@example.com'),
    })
    expect(screen.getByText('주문서 화면')).toBeTruthy()
    expect(createRequests()).toHaveLength(0)
  })

  it('로그인하지 않았으면 주문하기가 로그인 화면으로 간다', async () => {
    signOut()
    const { router } = renderPage('1')
    await advance(0)

    await click('주문하기')

    expect(router.state.location.pathname).toBe('/login')
    expect(router.state.location.state).toEqual({
      returnTo: { pathname: '/products/1', search: '', hash: '', state: null },
    })
    expect(createRequests()).toHaveLength(0)
  })

  it.each([
    ['재고가 99보다 적으면 재고', 50, 50],
    ['재고가 99보다 많으면 99', 150, 99],
    ['재고가 0이어도 품절로 보이지 않으면 1', 0, 1],
  ])('수량은 1에서 %s까지 고른다', async (_, stockQuantity, max) => {
    handleWith(DETAIL, async () => productDetailAnswer(detailOf(1, { stockQuantity })))
    renderPage('1')
    await advance(0)

    await click('수량 줄이기')
    expect(quantity()).toBe('1')

    await click('수량 늘리기', 200)
    expect(quantity()).toBe(String(max))
  })
})

describe('서버가 준 상품', () => {
  const answerDetail = (change: Parameters<typeof detailOf>[1]) =>
    handleWith(DETAIL, async () => productDetailAnswer(detailOf(1, change)))

  it('설명은 줄바꿈과 이어진 공백, 태그까지 적은 글자 그대로 보인다', async () => {
    const description = '첫 줄\n  둘째   줄\n<script>alert(1)</script><b>굵게</b>'
    answerDetail({ description })
    const { container } = await openApp(DETAIL)

    const shown = screen.getByText(/첫 줄/)
    expect(shown.textContent).toBe(description)
    expect(shown.children).toHaveLength(0)
    expect(shown.className).toContain('whitespace-pre-wrap')
    expect(container.querySelector('script')).toBeNull()
  })

  it('설명이 없으면 그 자리를 두지 않는다', async () => {
    answerDetail({ description: null })
    const { container } = await openApp(DETAIL)

    expect(screen.getByRole('heading', { name: '상품 1' })).toBeTruthy()
    expect(container.querySelector('.whitespace-pre-wrap')).toBeNull()
  })

  it('품절로 보이면 재고가 있어도 품절 표시가 있고, 수량·주문하기·담기를 눌러도 아무 일이 없으며, 재고 수량은 보이지 않는다', async () => {
    answerDetail({ soldOut: true, stockQuantity: 37 })
    const app = await openApp(DETAIL)

    const heading = screen.getByRole('heading', { name: '상품 1' })
    expect(within(heading.parentElement!).getByText('품절')).toBeTruthy()
    for (const name of ['수량 줄이기', '수량 늘리기', '주문하기', '품절']) {
      expect(buttonOf(name).disabled).toBe(true)
      await pressElement(buttonOf(name))
    }
    expect(quantity()).toBe('1')
    expect(screenOf(app).pathname).toBe(DETAIL)
    expect(sentAdditions()).toHaveLength(0)
    expect(screen.queryByText(/37/)).toBeNull()
  })

  it('품절로 보이지 않으면 재고가 0이어도 주문하고 담을 수 있다', async () => {
    answerDetail({ soldOut: false, stockQuantity: 0 })
    await openApp(DETAIL)

    expect(screen.queryByText('품절')).toBeNull()
    expect(buttonOf('주문하기').disabled).toBe(false)
    expect(buttonOf('장바구니 담기').disabled).toBe(false)
  })

  it.each([
    ['없어도', null],
    ['불러오지 못해도', 'https://example.com/1.jpg'],
  ])('사진이 %s 빈 사진 표시가 보이고 담고 주문할 수 있다', async (_, imageUrl) => {
    answerDetail({ imageUrl })
    const app = await openApp(DETAIL)
    if (imageUrl) fireEvent.error(screen.getByRole('img', { name: '상품 1' }))

    expect(screen.getByText('사진 없음')).toBeTruthy()
    expect(screen.getByText('1,000원')).toBeTruthy()
    await pressElement(buttonOf('장바구니 담기'))
    expect(sentAdditions()).toHaveLength(1)
    await pressElement(buttonOf('주문하기'))
    expect(screenOf(app).pathname).toBe('/order-sheet')
  })

  it.each<[string, () => Promise<Answer>]>([
    ['늦어도', async () => NO_ANSWER],
    ['실패해도', async () => fail(503, 'LOGIN_UNAVAILABLE')],
  ])('로그인 확인이 %s 토큰과 쿠키 없이 조회해 상품을 보인다', async (_, reissue) => {
    handleWith('/auth/reissue', reissue)
    await openApp(DETAIL)

    expect(buttonOf('주문하기').disabled).toBe(false)
    const [request] = detailRequests()
    expect(request.withCredentials).toBe(false)
    expect(Object.keys(request.headers)).not.toContain('authorization')
  })

  it.each<[string, Answer]>([
    ['값이 어긋난 상품', OUTSIDE_CONTRACT],
    ['다른 번호의 상품', productDetailAnswer(detailOf(2))],
    ['계약에 없는 code', fail(400, 'INVALID_REQUEST')],
  ])('계약 밖의 응답(%s)이면 다시 부르지 않고 오류 화면을 보이며 console에 남긴다', async (_, answer) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(DETAIL, async () => answer)
    await openApp(DETAIL)
    await advance(60_000)

    expect(detailRequests()).toHaveLength(1)
    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' })).toBeTruthy()
    expect(logged.mock.calls[0][0]).toContain('ProductQueryError')
  })
})

describe('돌아갈 목록', () => {
  const LIST_SEARCH = '?keyword=%EC%85%94%EC%B8%A0&sort=PRICE_ASC&page=2'
  const expectList = (app: App) => expect(screenOf(app)).toMatchObject({ pathname: '/', search: LIST_SEARCH })

  const openFromList = async () => {
    const app = await openApp(`/${LIST_SEARCH}`)
    await pressElement(screen.getByRole('link', { name: /상품 1/ }))
    expect(screenOf(app).pathname).toBe(DETAIL)
    return app
  }

  it('목록으로나 뒤로 가기를 누르면 보던 조건의 목록으로 간다', async () => {
    const app = await openFromList()
    await pressElement(listLink())
    expectList(app)

    await goBack(app)
    expect(screenOf(app).pathname).toBe(DETAIL)
    await goBack(app)
    expectList(app)
  })

  it('새로고침하거나 로그인하고 돌아온 뒤에도 보던 조건의 목록으로 간다', async () => {
    signOut()
    const app = await refresh(await openFromList())
    expect(listLink().getAttribute('href')).toBe(`/${LIST_SEARCH}`)

    await pressElement(buttonOf('주문하기'))
    expect(screenOf(app).pathname).toBe('/login')
    answerWith('/auth/login', loginAnswer('buyer@example.com'))
    fireEvent.change(screen.getByLabelText('이메일'), { target: { value: 'buyer@example.com' } })
    fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'password' } })
    await pressElement(buttonOf('로그인'))
    expect(screenOf(app).pathname).toBe(DETAIL)

    await pressElement(listLink())
    expectList(app)
  })

  it.each<[string, Answer]>([
    ['찾을 수 없음', PRODUCT_NOT_FOUND],
    ['불러오지 못함', SERVER_ERROR],
  ])('상품을 보이지 못해도(%s) 보던 조건의 목록으로 간다', async (_, answer) => {
    handleWith(DETAIL, async () => answer)
    const app = await openFromList()
    await advance(UNTIL_GIVEN_UP)

    await pressElement(listLink())
    expectList(app)
  })

  it.each([
    ['없음', null],
    ['조건이 없는 목록', { listSearch: '' }],
    ['문자열이 아님', { listSearch: 1 }],
    ['?로 시작하지 않음', { listSearch: '/example.com' }],
  ])('돌아갈 목록이 %s이면 처음 목록으로 간다', async (_, state) => {
    await openApp({ pathname: DETAIL, state })

    expect(listLink().getAttribute('href')).toBe('/')
  })
})

describe('고른 수량과 다시 조회한 재고', () => {
  it('재고가 고른 수량보다 적어지면 그 수량으로 줄고, 줄인 수량에서 이어 고르며, 재고가 다시 늘어도 돌아가지 않는다', async () => {
    const { router } = renderPage('1')
    await advance(0)
    await click('수량 늘리기', 4)
    expect(quantity()).toBe('5')

    changeMockProduct(1, { stockQuantity: 3 })
    await returnToTab()
    expect(quantity()).toBe('3')
    await click('수량 줄이기')
    expect(quantity()).toBe('2')

    changeMockProduct(1, { stockQuantity: 50 })
    await returnToTab()
    expect(quantity()).toBe('2')

    await click('장바구니 담기')
    await advance(0)
    expect(sentAdditions()).toEqual([{ productId: 1, quantity: 2 }])
    await click('주문하기')
    expect(router.state.location.state.items).toEqual([{ productId: 1, quantity: 2 }])
  })

  it('재고가 0이 되면 1로 줄고 담기가 품절로 바뀐다', async () => {
    renderPage('1')
    await advance(0)
    await click('수량 늘리기', 4)

    changeMockProduct(1, { stockQuantity: 0 })
    await returnToTab()

    expect(quantity()).toBe('1')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '품절' }).disabled).toBe(true)
  })
})

describe('장바구니 담기', () => {
  const BUYER = 'buyer@example.com'
  const SHIRT = '오버핏 코튼 티셔츠'
  const ADDED = '장바구니에 담았습니다.'
  const RANGE = '한 상품은 1개에서 99개까지 담을 수 있습니다.'

  const ROUTES: RouteObject[] = [
    {
      errorElement: <ErrorPage />,
      children: [
        { path: '/products/:productId', element: <ProductDetailPage /> },
        { path: '/cart', element: <CartPage /> },
        { path: '/', element: <Header /> },
        { path: '/login', element: <p>로그인 화면</p> },
      ],
    },
  ]

  async function renderRoutes(route = '/products/1') {
    const rendered = renderWithProviders(<p>쓰지 않는 화면</p>, { route, path: '/unused', routes: ROUTES })
    await advance(0)
    return rendered
  }

  type Rendered = Awaited<ReturnType<typeof renderRoutes>>

  const goTo = async ({ router }: Pick<Rendered, 'router'>, path: string) => {
    await act(async () => {
      await router.navigate(path)
    })
    await advance(0)
  }

  const pathOf = ({ router }: Rendered) => router.state.location.pathname

  /** 다음 요청의 답을 붙잡는다. 놓을 때 답을 주지 않으면 서버가 그때 처리한 답이 온다. */
  const holdNext = (path: Path) => {
    const release = holdNextRequest(path)
    return async (answer?: Answer | Handler) => {
      release(answer)
      await advance(0)
    }
  }

  const addButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /장바구니 담기$|^품절$/ })
  const isSpinning = () => addButton().querySelector('.animate-spin') !== null
  const press = async () => {
    await act(async () => {
      fireEvent.click(addButton())
      await vi.advanceTimersByTimeAsync(0)
    })
  }
  const alertText = () => screen.queryByRole('alert')?.textContent ?? null
  const headerLabel = () => screen.getByRole('link', { name: /^장바구니(,|$)/ }).getAttribute('aria-label')
  const cartLink = () => screen.queryByRole('link', { name: '장바구니 보기' })

  it('담으면 상품 상세에 그대로 있고 담았다는 안내, 장바구니 링크, 바뀐 헤더의 수가 보인다', async () => {
    const rendered = await renderRoutes()
    expect(headerLabel()).toBe('장바구니, 상품 0개')
    await click('수량 늘리기')

    await press()

    expect(sentAdditions()).toEqual([{ productId: 1, quantity: 2 }])
    expect(pathOf(rendered)).toBe('/products/1')
    expect(alertText()).toContain(ADDED)
    expect(cartLink()?.getAttribute('href')).toBe('/cart')
    expect(headerLabel()).toBe('장바구니, 상품 1개')
    expect(addButton().disabled).toBe(false)
  })

  it('응답의 장바구니 상품 수가 0이면 담았다고 보고 헤더에 0을 보였다가 다시 조회한 수로 바꾼다', async () => {
    fillCart(BUYER, [{ productId: 1, quantity: 2 }])
    await renderRoutes()
    answerWith(ADD_CART_ITEM, addedCartItemAnswer({ productId: 1, quantity: 3, itemCount: 0 }))
    const releaseCart = holdNext(GET_CART)

    await press()
    expect(alertText()).toContain(ADDED)
    expect(headerLabel()).toBe('장바구니, 상품 0개')

    await releaseCart()
    expect(headerLabel()).toBe('장바구니, 상품 1개')
  })

  it('답을 기다리는 동안 진행 표시가 보이고, 담았다는 안내가 보인 뒤에도 다시 조회가 끝나기 전에는 막혀 있다', async () => {
    await renderRoutes()
    const releaseAdd = holdNext(ADD_CART_ITEM)

    await press()
    expect(isSpinning()).toBe(true)
    expect(addButton().disabled).toBe(true)
    expect(alertText()).toBeNull()

    const releaseCart = holdNext(GET_CART)
    await releaseAdd()
    expect(alertText()).toContain(ADDED)
    expect(headerLabel()).toBe('장바구니, 상품 1개')
    expect(isSpinning()).toBe(false)
    expect(addButton().disabled).toBe(true)

    await releaseCart()
    expect(addButton().disabled).toBe(false)
    expect(alertText()).toContain(ADDED)
  })

  it('연달아 눌러도 한 번만 나가고 그 결과가 보인다', async () => {
    await renderRoutes()

    await act(async () => {
      const target = addButton()
      fireEvent.click(target)
      fireEvent.click(target)
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(sentAdditions()).toHaveLength(1)
    expect(alertText()).toContain(ADDED)
    expect(cartLinesOf(BUYER)).toEqual([{ productId: 1, quantity: 1 }])
  })

  it('더블클릭의 두 번째 클릭은 첫 담기와 다시 조회가 끝난 뒤에 와도 보내지 않고, 다시 누른 것은 보낸다', async () => {
    await renderRoutes()
    const clickNth = async (detail: number) => {
      fireEvent.click(addButton(), { detail })
      await advance(0)
    }

    await clickNth(1)
    expect(addButton().disabled).toBe(false)
    await clickNth(2)
    await advance(60_000)
    expect(sentAdditions()).toHaveLength(1)
    expect(alertText()).toContain(ADDED)

    await clickNth(1)
    expect(sentAdditions()).toHaveLength(2)
  })

  it('다시 누르면 앞 결과를 지운다', async () => {
    await renderRoutes()
    await press()
    expect(alertText()).toContain(ADDED)
    const release = holdNext(ADD_CART_ITEM)

    await press()
    expect(alertText()).toBeNull()

    await release()
    expect(alertText()).toContain(ADDED)
  })

  it('재고가 5면 5까지, 200이면 99까지 골라 담는다', async () => {
    changeMockProduct(1, { stockQuantity: 5 })
    changeMockProduct(2, { stockQuantity: 200 })
    const rendered = await renderRoutes()
    await click('수량 늘리기', 200)
    await press()
    expect(sentAdditions().at(-1)).toEqual({ productId: 1, quantity: 5 })

    await goTo(rendered, '/')
    await goTo(rendered, '/products/2')
    await click('수량 늘리기', 200)
    await press()
    expect(sentAdditions().at(-1)).toEqual({ productId: 2, quantity: 99 })
  })

  describe('거부', () => {
    it('요청이 잘못됐다는 응답을 받으면 그렇게 보인다', async () => {
      await renderRoutes()
      answerWith(ADD_CART_ITEM, cartErrorAnswer('INVALID_REQUEST'))

      await press()

      expect(alertText()).toBe('요청이 잘못됐습니다.')
    })

    it('화면을 연 뒤 품절되거나 판매가 중지됐으면 이유를 보인다', async () => {
      await renderRoutes()
      changeMockProduct(1, { status: 'SOLD_OUT' })
      answerWith(ADD_CART_ITEM, cartErrorAnswer('CART_PRODUCT_SOLD_OUT'))
      await press()
      expect(alertText()).toBe('품절된 상품이라 담을 수 없습니다.')

      changeMockProduct(1, { status: 'STOPPED' })
      answerWith(ADD_CART_ITEM, cartErrorAnswer('CART_PRODUCT_NOT_FOR_SALE'))
      await press()
      expect(alertText()).toBe('판매하지 않는 상품이라 담을 수 없습니다.')
      expect(cartLink()).toBeNull()
    })

    it('장바구니가 가득 찼으면 그 이유와 장바구니 링크를 보인다', async () => {
      const productIds = Array.from({ length: 20 }, (_, i) => 100 + i)
      for (const productId of productIds) addMockProduct({ ...findMockProduct(1)!, productId })
      fillCart(BUYER, productIds.map((productId) => ({ productId, quantity: 1 })))
      await renderRoutes()
      answerWith(ADD_CART_ITEM, cartErrorAnswer('CART_FULL'))

      await press()

      expect(alertText()).toContain('장바구니가 가득 찼습니다. 서로 다른 상품은 20개까지 담을 수 있습니다.')
      expect(cartLink()?.getAttribute('href')).toBe('/cart')
      expect(headerLabel()).toBe('장바구니, 상품 20개')
    })

    it('수량이 범위 밖이면 범위를 먼저 보이고 다시 조회가 끝나면 지금 장바구니 수량을 더한다', async () => {
      fillCart(BUYER, [{ productId: 1, quantity: 98 }])
      await renderRoutes()
      await click('수량 늘리기')
      answerWith(ADD_CART_ITEM, cartErrorAnswer('CART_QUANTITY_OUT_OF_RANGE'))
      const releaseCart = holdNext(GET_CART)

      await press()
      expect(alertText()).toBe(RANGE)

      fillCart(BUYER, [{ productId: 1, quantity: 99 }])
      await releaseCart()
      expect(alertText()).toBe(`${RANGE} 지금 장바구니에 99개 있습니다.`)
    })

    it('수량이 범위 밖이고 장바구니에 없는 상품이면 0개라고 보인다', async () => {
      await renderRoutes()
      answerWith(ADD_CART_ITEM, cartErrorAnswer('CART_QUANTITY_OUT_OF_RANGE'))

      await press()

      expect(alertText()).toBe(`${RANGE} 지금 장바구니에 0개 있습니다.`)
    })

    it('수량이 범위 밖이고 다시 조회가 실패하면 앞서 받은 장바구니가 있어도 범위만 보인다', async () => {
      fillCart(BUYER, [{ productId: 1, quantity: 99 }])
      await renderRoutes()
      answerWith(ADD_CART_ITEM, cartErrorAnswer('CART_QUANTITY_OUT_OF_RANGE'))
      handleWith(GET_CART, disconnect)

      await press()
      await advance(9_000)

      expect(addButton().disabled).toBe(false)
      expect(alertText()).toBe(RANGE)
    })
  })

  describe('결과를 모름', () => {
    const UNKNOWN = '담았는지 확인하지 못했습니다. 장바구니를 확인해 주세요.'

    it.each<[string, Answer | Handler, number, number]>([
      ['계약에 없는 code를 받으면', cartErrorAnswer('CART_ITEM_NOT_FOUND'), 0, 1],
      ['모양이 어긋난 응답을 받으면', addedCartItemAnswer({ productId: 1 }), 0, 1],
      ['INTERNAL_ERROR를 받으면', cartErrorAnswer('INTERNAL_ERROR'), 0, 0],
      ['10초 안에 응답이 없으면', NO_ANSWER, 10_000, 0],
      ['연결이 끊기면', disconnect, 0, 0],
    ])('%s 장바구니로 옮겨 다시 조회한 장바구니와 toast를 보이고 다시 보내지 않는다', async (_, answer, waitMs, logged) => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      const rendered = await renderRoutes()
      fillCart(BUYER, [{ productId: 1, quantity: 4 }])
      answerWith(ADD_CART_ITEM, answer)

      await press()
      await advance(waitMs)
      expect(pathOf(rendered)).toBe('/cart')
      await advance(60_000)

      expect(pathOf(rendered)).toBe('/cart')
      expect(rendered.router.state.location.state).toBeNull()
      expect(screen.getByText(SHIRT)).toBeTruthy()
      expect(toast.warning).toHaveBeenCalledExactlyOnceWith(UNKNOWN)
      expect(sentAdditions()).toHaveLength(1)
      expect(consoleError).toHaveBeenCalledTimes(logged)
      expect(consoleError.mock.calls.join('\n')).not.toMatch(/access-token|Bearer|@example\.com/)
    })

    it('로그인 필요 응답을 받고 재발급의 답을 받지 못하면 장바구니로 옮겨 알리고 다시 보내지 않는다', async () => {
      const rendered = await renderRoutes()
      answerWith(ADD_CART_ITEM, cartErrorAnswer('UNAUTHORIZED'))
      handleWith('/auth/reissue', async () => NO_ANSWER)

      await press()
      await advance(120_000)

      expect(pathOf(rendered)).toBe('/cart')
      expect(toast.warning).toHaveBeenCalledExactlyOnceWith(UNKNOWN)
      expect(sentAdditions()).toHaveLength(1)
    })

    it('답을 기다리는 동안 상품을 다시 불러오지 못했어도 장바구니로 옮겨 알린다', async () => {
      const rendered = await renderRoutes()
      const release = holdNext(ADD_CART_ITEM)
      await press()
      handleWith(DETAIL, async () => SERVER_ERROR)
      await returnToTab()
      await advance(UNTIL_GIVEN_UP)
      expect(screen.getByText(FAILED)).toBeTruthy()

      await release(disconnect)

      expect(pathOf(rendered)).toBe('/cart')
      expect(toast.warning).toHaveBeenCalledTimes(1)
    })
  })

  describe('상품을 다시 조회한 것이 실패함', () => {
    const FAILURES: [string, Answer, string][] = [
      ['불러오지 못함', SERVER_ERROR, FAILED],
      ['찾을 수 없음', PRODUCT_NOT_FOUND, NOT_FOUND],
      ['계약 밖의 응답', OUTSIDE_CONTRACT, FAILED],
    ]

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    const failRefetch = async (answer: Answer) => {
      handleWith(DETAIL, async () => answer)
      await returnToTab()
      await advance(UNTIL_GIVEN_UP)
    }

    it.each(FAILURES)('담기의 안내가 떠 있으면 안내를 남기고 실패를 함께 알린다 (%s)', async (_, answer, message) => {
      await renderRoutes()
      await press()
      await failRefetch(answer)

      expect(screen.getByText(message)).toBeTruthy()
      expect(alertText()).toContain(ADDED)
      expect(cartLink()).toBeTruthy()
      expect(listLink()).toBeTruthy()
    })

    it.each(FAILURES)('담기의 답을 기다리고 있었으면 답이 온 뒤 결과를 보인다 (%s)', async (_, answer, message) => {
      await renderRoutes()
      const release = holdNext(ADD_CART_ITEM)
      await press()
      await failRefetch(answer)
      expect(screen.getByText(message)).toBeTruthy()
      expect(alertText()).toBeNull()

      await release()
      expect(screen.getByText(message)).toBeTruthy()
      expect(alertText()).toContain(ADDED)
      expect(sentAdditions()).toHaveLength(1)
    })

    it.each([FAILURES[0], FAILURES[2]])('다시 불러오는 동안과 다시 받은 뒤에도 담기의 안내가 남는다 (%s)', async (_, answer) => {
      await renderRoutes()
      await press()
      await failRefetch(answer)

      const release = holdDetail()
      await click('다시 불러오기')
      await advance(0)
      expect(isLoading()).toBe(true)
      expect(alertText()).toContain(ADDED)

      await release(productDetailAnswer(detailOf(1)))
      expect(isLoading()).toBe(false)
      expect(buttonOf('주문하기').disabled).toBe(false)
      expect(alertText()).toContain(ADDED)
    })

    it('다시 불러오는 동안 온 담기의 답도 보인다', async () => {
      await renderRoutes()
      const release = holdNext(ADD_CART_ITEM)
      await press()
      await failRefetch(SERVER_ERROR)
      holdDetail()
      await click('다시 불러오기')
      await advance(0)
      expect(isLoading()).toBe(true)
      expect(alertText()).toBeNull()

      await release()
      expect(isLoading()).toBe(true)
      expect(alertText()).toContain(ADDED)
    })
  })

  describe('응답 전에 화면이나 회원이 바뀜', () => {
    it.each<[string, Answer | Handler | undefined, number]>([
      ['성공', undefined, 1],
      ['거부', cartErrorAnswer('CART_FULL'), 0],
      ['결과를 모름', disconnect, 0],
    ])('상세를 떠난 뒤 온 답(%s)은 안내하지 않고 화면도 옮기지 않으며 헤더의 수만 따른다', async (_, answer, itemCount) => {
      const rendered = await renderRoutes()
      const release = holdNext(ADD_CART_ITEM)
      await press()
      await goTo(rendered, '/')

      await release(answer)

      expect(pathOf(rendered)).toBe('/')
      expect(headerLabel()).toBe(`장바구니, 상품 ${itemCount}개`)
      expect(alertText()).toBeNull()
      expect(toast.warning).not.toHaveBeenCalled()
    })

    it('상세를 떠난 뒤 담기가 성공했으면 다시 조회가 실패해도 헤더의 수는 응답의 수다', async () => {
      const rendered = await renderRoutes()
      const release = holdNext(ADD_CART_ITEM)
      await press()
      await goTo(rendered, '/')
      handleWith(GET_CART, disconnect)

      await release()

      expect(headerLabel()).toBe('장바구니, 상품 1개')
      expect(alertText()).toBeNull()
    })

    it('다른 상품의 상세로 옮기면 앞 담기가 다시 조회까지 끝날 때까지 막히고, 앞 상품으로 돌아와도 결과를 보이지 않는다', async () => {
      const rendered = await renderRoutes()
      const releaseAdd = holdNext(ADD_CART_ITEM)
      await press()

      await goTo(rendered, '/products/2')
      expect(addButton().disabled).toBe(true)
      expect(isSpinning()).toBe(false)
      await goTo(rendered, '/products/1')
      expect(addButton().disabled).toBe(true)
      expect(isSpinning()).toBe(false)

      const releaseCart = holdNext(GET_CART)
      await releaseAdd()
      expect(headerLabel()).toBe('장바구니, 상품 1개')
      expect(addButton().disabled).toBe(true)
      expect(alertText()).toBeNull()

      await releaseCart()
      expect(addButton().disabled).toBe(false)
      expect(alertText()).toBeNull()
      expect(sentAdditions()).toHaveLength(1)
    })

    it('결과를 모르는 채로 다른 상품의 상세로 옮겼으면 장바구니로 옮기지 않는다', async () => {
      const rendered = await renderRoutes()
      const release = holdNext(ADD_CART_ITEM)
      await press()
      await goTo(rendered, '/products/2')

      await release(disconnect)

      expect(pathOf(rendered)).toBe('/products/2')
      expect(alertText()).toBeNull()
      expect(toast.warning).not.toHaveBeenCalled()
    })

    it('로그아웃하면 결과를 보이지 않고, 같은 회원으로 다시 로그인해도 보이지 않는다', async () => {
      await renderRoutes()
      const release = holdNext(ADD_CART_ITEM)
      await press()
      act(() => signOut())
      expect(isSpinning()).toBe(false)

      await release()
      expect(alertText()).toBeNull()

      act(() => signIn(BUYER))
      await advance(0)
      expect(alertText()).toBeNull()
      expect(headerLabel()).toBe('장바구니, 상품 1개')
    })

    it('결과가 보이는 채로 로그아웃하거나 다른 상품으로 옮기면 결과가 사라진다', async () => {
      const rendered = await renderRoutes()
      await press()
      expect(alertText()).toContain(ADDED)
      act(() => signOut())
      expect(alertText()).toBeNull()
      act(() => signIn(BUYER))
      await advance(0)
      expect(alertText()).toBeNull()

      await press()
      expect(alertText()).toContain(ADDED)
      await goTo(rendered, '/products/2')
      expect(alertText()).toBeNull()
    })
  })

  describe('로그인이 끝남', () => {
    const OTHER = 'other@example.com'
    /** 목록에서 연 상품 상세 */
    const PRODUCT = { pathname: DETAIL, search: '', hash: '', state: { listSearch: '?page=2' } }
    const REISSUE_REJECTED = fail(401, 'REFRESH_TOKEN_REJECTED')
    /** 거부된 재발급을 두 번 더 보내 볼 때까지 */
    const UNTIL_REJECTED = 2_000

    /** 재발급이 거부되는 로그인으로 담기를 누른다. */
    const pressWithRejectedLogin = async () => {
      answerWith(ADD_CART_ITEM, cartErrorAnswer('UNAUTHORIZED'))
      handleWith('/auth/reissue', async () => REISSUE_REJECTED)
      await press()
    }

    const logIn = async (email: string) => {
      answerWith('/auth/login', loginAnswer(email))
      fill({ 이메일: email, 비밀번호: 'password' })
      await pressElement(buttonOf('로그인'))
    }

    const expectLoginScreen = (app: App, returnTo: object) => {
      expect(screenOf(app)).toMatchObject({ pathname: '/login', state: { returnTo } })
      expect(buttonOf('로그인')).toBeTruthy()
      expect(toast.warning).not.toHaveBeenCalled()
    }

    const expectNothingShown = (app: App, pathname = DETAIL) => {
      expect(screenOf(app).pathname).toBe(pathname)
      expect(alertText()).toBeNull()
      expect(toast.warning).not.toHaveBeenCalled()
    }

    it('재발급이 거부되면 로그인 화면이 열리고, 같은 회원으로 로그인하면 돌아오며 다시 누를 때만 담는다', async () => {
      const app = await openApp(PRODUCT)
      await pressWithRejectedLogin()
      await advance(UNTIL_REJECTED)
      expectLoginScreen(app, { ...PRODUCT, memberId: memberIdOf(BUYER) })

      await logIn(BUYER)
      await advance(60_000)
      expect(screenOf(app)).toEqual(PRODUCT)
      expect(alertText()).toBeNull()
      expect(sentAdditions()).toHaveLength(1)
      expect(cartLinesOf(BUYER)).toEqual([])

      await press()
      expect(sentAdditions()).toHaveLength(2)
      expect(alertText()).toContain(ADDED)
    })

    it('로그인 화면에서 다른 회원으로 로그인하면 그 상품 상세로 돌아오지 않는다', async () => {
      const app = await openApp(PRODUCT)
      await pressWithRejectedLogin()
      await advance(UNTIL_REJECTED)

      await logIn(OTHER)

      expect(screenOf(app).pathname).toBe('/')
      expect(sentAdditions()).toHaveLength(1)
    })

    it('로그인하지 않고 누르면 돌아갈 화면에 회원 번호를 싣지 않고, 담기를 보내지 않는다', async () => {
      signOut()
      const app = await openApp(PRODUCT)

      await press()

      expect(screenOf(app)).toMatchObject({ pathname: '/login', state: { returnTo: PRODUCT } })
      expect(screenOf(app).state).not.toHaveProperty('returnTo.memberId')
      expect(sentAdditions()).toHaveLength(0)
    })

    it('재발급을 기다리는 동안 다른 회원으로 바뀌면 화면을 옮기지 않고, 앞 회원의 결과를 보이지 않으며 다시 보내지 않는다', async () => {
      const app = await openApp(PRODUCT)
      await pressWithRejectedLogin()
      act(() => signIn(OTHER))
      await advance(60_000)

      expectNothingShown(app)
      expect(sentAdditions()).toHaveLength(1)
      expect(cartLinesOf(OTHER)).toEqual([])
      expect(addButton().disabled).toBe(false)
    })

    it.each<[string, Answer | Handler | undefined]>([
      ['성공', undefined],
      ['거부', cartErrorAnswer('CART_FULL')],
      ['결과를 모름', disconnect],
    ])('답을 기다리는 동안 다른 회원으로 바뀌거나 로그아웃하면 결과(%s)를 보이지 않고 화면도 옮기지 않는다', async (_, answer) => {
      const app = await openApp(PRODUCT)
      for (const changeMember of [signOut, () => signIn(OTHER)]) {
        act(() => signIn(BUYER))
        await advance(0)
        const release = holdNext(ADD_CART_ITEM)
        await press()
        act(changeMember)

        await release(answer)
        await advance(60_000)

        expectNothingShown(app)
      }
      expect(sentAdditions()).toHaveLength(2)
    })

    it('로그인 필요 응답이 오기 전에 로그아웃했으면 로그인 화면이 열린다', async () => {
      const app = await openApp(PRODUCT)
      const release = holdNext(ADD_CART_ITEM)
      await press()
      act(signOut)
      expectNothingShown(app)

      await release(cartErrorAnswer('UNAUTHORIZED'))

      expectLoginScreen(app, { ...PRODUCT, memberId: memberIdOf(BUYER) })
      expect(sentAdditions()).toHaveLength(1)
    })

    it('재발급을 기다리는 동안 로그아웃해 담기가 나가지 못했으면 로그인 화면이 열린다', async () => {
      const app = await openApp(PRODUCT)
      await pressWithRejectedLogin()
      act(signOut)
      await advance(UNTIL_REJECTED)

      expectLoginScreen(app, { ...PRODUCT, memberId: memberIdOf(BUYER) })
      expect(sentAdditions()).toHaveLength(1)
    })

    it.each([
      ['목록', '/'],
      ['다른 상품의 상세', '/products/2'],
    ])('재발급이 거부되기 전에 %s로 옮겼으면 로그인 화면으로 가지 않는다', async (_, path) => {
      const app = await openApp(PRODUCT)
      await pressWithRejectedLogin()
      await goTo(app, path)
      await advance(UNTIL_REJECTED)

      expect(screen.getByRole('link', { name: '로그인' })).toBeTruthy()
      expectNothingShown(app, path)
    })
  })

  describe('장바구니 화면과 오가기', () => {
    it('수량 변경의 응답과 다시 조회를 기다리는 동안 상품 상세의 담기가 막혀 있다', async () => {
      fillCart(BUYER, [{ productId: 1, quantity: 2 }])
      const rendered = await renderRoutes('/cart')
      const releaseChange = holdNext(CHANGE_CART_ITEM_QUANTITY)
      await click(`${SHIRT} 수량 늘리기`)
      await advance(0)

      await goTo(rendered, '/products/1')
      expect(addButton().disabled).toBe(true)
      expect(isSpinning()).toBe(false)

      const releaseCart = holdNext(GET_CART)
      await releaseChange()
      expect(addButton().disabled).toBe(true)

      await releaseCart()
      expect(addButton().disabled).toBe(false)
      expect(sentAdditions()).toHaveLength(0)
    })

    it('담기의 응답이 장바구니 화면의 새 조회보다 먼저 오면 새 조회가 끝날 때까지 불러오는 중이고 담기 전의 목록을 보이지 않는다', async () => {
      fillCart(BUYER, [{ productId: 2, quantity: 1 }])
      const rendered = await renderRoutes()
      const releaseAdd = holdNext(ADD_CART_ITEM)
      await press()
      holdNext(GET_CART)
      await goTo(rendered, '/cart')
      const isLoading = () => screen.queryByRole('status', { name: '불러오는 중' }) !== null
      expect(isLoading()).toBe(true)

      const releaseCart = holdNext(GET_CART)
      await releaseAdd()
      expect(isLoading()).toBe(true)
      expect(screen.queryByText('울 블렌드 크루넥 니트')).toBeNull()
      expect(headerLabel()).toBe('장바구니, 상품 2개')

      await releaseCart()
      expect(isLoading()).toBe(false)
      expect(screen.getByText(SHIRT)).toBeTruthy()
    })
  })
})
