import { act, fireEvent, screen, within } from '@testing-library/react'
import { focusManager, notifyManager, onlineManager, type QueryClient } from '@tanstack/react-query'
import { type InitialEntry, type RouteObject } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type InProgressOrder } from '../../api/orders'
import { type PaymentStartRequest } from '../../api/payments'
import {
  abandonMockOrder,
  createMockOrder,
  findMockOrder,
  getMockInProgressOrder,
  mockOrderStatus,
  resetMockOrders,
} from '../../mocks/orders'
import { fillMockCart, resetMockCarts } from '../../mocks/cart'
import { createMockPaymentKey } from '../../mocks/payments'
import { changeMockProduct, findMockProduct, resetMockProducts } from '../../mocks/products'
import PrivateRoute from '../../router/guards/PrivateRoute'
import { useAuthStore } from '../../store/authStore'
import {
  advance,
  alertText,
  button,
  fill,
  goBack,
  openApp,
  press,
  refresh,
  restoreFromCache,
  returnFromPg,
  screenOf,
} from '../../test/app'
import { NO_ANSWER, answerWith, disconnect, handleWith, sentRequests, type Answer, type Handler } from '../../test/authServer'
import { historyOf } from '../../test/history'
import { answerAsMember, loginAnswer, memberIdOf, signIn, signOut } from '../../test/member'
import {
  ABANDON_ORDER,
  CREATE_ORDER,
  IN_PROGRESS_ORDER,
  START_PAYMENT,
  abandonInMock,
  abandonRequests,
  abandonedIdOf,
  abandonedOrderAnswer,
  answerMockOrders,
  answerMockPayments,
  createInMock,
  createRequests,
  createdOrderAnswer,
  inProgressOrderAnswer,
  inProgressRequests,
  orderErrorAnswer,
  orderKeys,
  paymentAnswer,
  paymentErrorAnswer,
  paymentKeys,
  startInMock,
  startRequests,
} from '../../test/orders'
import { PRODUCT_NOT_FOUND, answerMockProducts, detailOf, productDetailAnswer } from '../../test/products'
import { renderWithProviders } from '../../test/render'
import {
  authenticateInCheckout,
  checkout,
  checkouts,
  closeCheckout,
  failInCheckout,
  leavePage,
  loadTossPayments,
  rejectInCheckout,
  renderPaymentWindow,
  requestInCheckout,
  resetTossSdk,
} from '../../test/tossSdk'
import ErrorPage from '../ErrorPage'
import PaymentPage from '../payments/PaymentPage'
import PaymentResultPage from '../payments/PaymentResultPage'
import ProductDetailPage from '../products/ProductDetailPage'
import OrderSheetPage from './OrderSheetPage'

vi.mock('@tosspayments/tosspayments-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tosspayments/tosspayments-sdk')>()),
  ...(await import('../../test/tossSdk')).fakeTossSdk,
}))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const BUYER = 'buyer@example.com'
const BUYER_ID = memberIdOf(BUYER)
const SHEET_PATH = '/order-sheet'
/** 오버핏 코튼 티셔츠, 29,000원, 재고 50 */
const SHEET = { items: [{ productId: 1, quantity: 2 }], orderSource: 'DIRECT', memberId: BUYER_ID }
const PRODUCT = '/products/1'
const SERVER_ERROR: Answer = { status: 500, body: { code: 'INTERNAL_ERROR', message: '실패', data: null } }
/** 계약의 가격은 양의 정수다. */
const MALFORMED = productDetailAnswer(detailOf(1, { price: 0 }))
/** 60분 결제 기한이 지날 때까지 */
const PAST_DEADLINE = 3_601_000

const ROUTES: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      { element: <PrivateRoute />, children: [{ path: SHEET_PATH, element: <OrderSheetPage /> }] },
      { path: '/products/:productId', element: <ProductDetailPage /> },
      { path: '/orders/:orderId/payment', element: <PaymentPage /> },
      { path: '/orders/:orderId/payments/:paymentNumber', element: <p>결제 결과 화면</p> },
      { path: '/orders', element: <p>주문 내역 화면</p> },
      { path: '/login', element: <p>로그인 화면</p> },
      { path: '/', element: <p>상품 목록 화면</p> },
    ],
  },
]

/** 결제 결과 화면까지 실제로 그려 결제가 끝나는지 본다. */
const PAYING_ROUTES: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      { path: SHEET_PATH, element: <OrderSheetPage /> },
      { path: '/orders/:orderId/payment', element: <PaymentPage /> },
      { path: '/orders/:orderId/payments/:paymentNumber', element: <PaymentResultPage /> },
    ],
  },
]

/** 새로고침과 다른 탭은 `queryClient`를 생략해 새로 만든다. */
const renderApp = (route: InitialEntry | InitialEntry[], queryClient?: QueryClient, routes: RouteObject[] = ROUTES) =>
  renderWithProviders(<p>쓰지 않는 화면</p>, { route, path: '/unused', routes, queryClient })

async function renderSheet(state: unknown = SHEET, routes?: RouteObject[]) {
  const rendered = renderApp({ pathname: SHEET_PATH, state }, undefined, routes)
  await advance(0)
  return rendered
}

/** 결제창에서 인증을 마쳐 결제사가 돌려보낸 주소로 페이지가 새로 열린다. */
async function payInCheckout(rendered: Awaited<ReturnType<typeof renderSheet>>, routes?: RouteObject[]) {
  const url = await authenticateInCheckout(createMockPaymentKey('SUCCEEDED'))
  await leavePage(rendered)
  const next = renderApp([...historyOf(rendered.router), url], undefined, routes)
  await advance(0)
  return next
}

type Router = Awaited<ReturnType<typeof renderSheet>>['router']

const go = (router: Router, delta: number) =>
  act(async () => {
    await router.navigate(delta)
  })

const payButton = () => screen.queryByRole('button', { name: '결제하기' })

const clickPay = async () => {
  await act(() => {
    fireEvent.click(screen.getByRole('button', { name: '결제하기' }))
  })
  await advance(0)
}

const LOAD_FAILED = '상품을 불러오지 못했습니다.'
const PRODUCT_NOT_FOUND_TEXT = '상품을 찾을 수 없습니다.'

/** 상품 조회가 실패하는 모든 방법과 그때의 안내다. */
const PRODUCT_FAILURES: [string, Answer, string][] = [
  ['서버 오류로', SERVER_ERROR, LOAD_FAILED],
  ['없는 상품이라', PRODUCT_NOT_FOUND, PRODUCT_NOT_FOUND_TEXT],
  ['계약 밖의 응답이라', MALFORMED, LOAD_FAILED],
]

/** 탭을 떠났다가 돌아온다. */
const returnToTab = async () => {
  act(() => {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
  })
  await advance(0)
}

/** 탭으로 돌아와 다시 하는 상품 조회가, 다시 부르기까지 모두 `answer`를 받는다. */
const refetchProductWith = async (answer: Answer) => {
  const before = productRequests().length
  handleWith(PRODUCT, async () => answer)
  await returnToTab()
  await advance(9_000)
  expect(productRequests().length).toBeGreaterThan(before)
}

/** 다음 상품 조회부터 돌려준 함수로 답할 때까지 기다리게 한다. */
const holdProduct = () => {
  let release!: (answer: Answer) => void
  handleWith(PRODUCT, () => new Promise((resolve) => (release = resolve)))
  return async (answer: Answer) => {
    release(answer)
    await advance(0)
  }
}

const shirtOf = (price: number) => productDetailAnswer(detailOf(1, { name: '오버핏 코튼 티셔츠', price }))

const reloadButton = () => screen.queryByRole('button', { name: '다시 불러오기' })

const clickReload = async () => {
  await act(() => {
    fireEvent.click(reloadButton()!)
  })
  await advance(0)
}

const spinner = () => screen.queryByRole('status', { name: '불러오는 중' })
const errorPage = () => screen.queryByText('문제가 생겼습니다')

const alertBox = () => screen.getByRole('alert')

/** 주문 생성에 실린 주문 멱등 키 */
const orderKeyOf = (index: number) => orderKeys()[index]
/** 결제 시작에 실린 결제 멱등 키 */
const paymentKeyOf = (index: number) => paymentKeys()[index]
/** 결제 시작에 실린 주문 번호 */
const paidOrderIdOf = (index: number) => (startRequests()[index].body as PaymentStartRequest).orderId

/** 승인 요청을 보낼 차례로 남은 결제의 수 */
const toSendCount = () => (localStorage.getItem('paymentApprovalRecords') ?? '').split('"TO_SEND"').length - 1

const productRequests = () => sentRequests().filter(({ url }) => url.endsWith(PRODUCT))
const abandonedIds = () => abandonRequests().map(abandonedIdOf)

const stockOf = (productId: number) => findMockProduct(productId)?.stockQuantity

/** console에 남긴 것 전부. 오류는 눈에 보이지 않는 항목까지 펼친다. */
const loggedText = (logged: unknown[][]) =>
  logged
    .flat()
    .map((value) => (value instanceof Error ? `${value.stack} ${JSON.stringify({ ...value })}` : String(value)))
    .join('\n')

/** 주문은 만들고 응답은 잃는다. */
const createThenLose: Handler = async (request) => {
  await createInMock(request)
  return disconnect(request)
}

beforeEach(() => {
  resetMockOrders()
  resetMockProducts()
  resetMockCarts()
  resetTossSdk()
  vi.useFakeTimers()
  localStorage.clear()
  signIn(BUYER)
  answerAsMember()
  answerMockProducts(1)
  answerMockOrders()
  answerMockPayments()
})

afterEach(() => {
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('주문서를 엶', () => {
  it('state의 상품마다 이름, 가격, 수량, 금액과 합계, 결제하기가 보이고 수량을 바꾸는 조작과 mock 설정은 없다', async () => {
    await renderSheet()

    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    expect(screen.getAllByText('58,000원')).toHaveLength(2)
    expect(screen.queryByRole('group', { name: 'mock 설정' })).toBeNull()
    expect(payButton()).toBeTruthy()
    expect(screen.queryByRole('button', { name: '수량 늘리기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '수량 줄이기' })).toBeNull()
  })

  it('열고 나가면 주문 생성을 보내지 않고 재고가 그대로다', async () => {
    const { router } = await renderSheet()

    await act(async () => {
      await router.navigate('/')
    })
    await advance(10_000)

    expect(screen.getByText('상품 목록 화면')).toBeTruthy()
    expect(createRequests()).toHaveLength(0)
    expect(stockOf(1)).toBe(50)
  })

  it.each([
    ['state가 없으면', null],
    ['상품이 비었으면', { items: [], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['같은 상품이 두 줄이면', { items: [{ productId: 1, quantity: 1 }, { productId: 1, quantity: 2 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['수량이 0이면', { items: [{ productId: 1, quantity: 0 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['수량이 100이면', { items: [{ productId: 1, quantity: 100 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['수량이 정수가 아니면', { items: [{ productId: 1, quantity: 1.5 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['상품 번호가 양의 정수가 아니면', { items: [{ productId: '1', quantity: 1 }], orderSource: 'DIRECT', memberId: BUYER_ID }],
    ['주문 경로가 계약에 없으면', { items: [{ productId: 1, quantity: 1 }], orderSource: 'SHOP', memberId: BUYER_ID }],
    ['회원 번호가 없으면', { items: SHEET.items, orderSource: 'DIRECT' }],
    ['다른 회원이 고른 상품이면', { ...SHEET, memberId: memberIdOf('other@example.com') }],
  ])('%s 주문할 상품이 없다는 안내와 상품 목록 링크가 보이고 결제하기가 없다', async (_, state) => {
    await renderSheet(state)

    expect(screen.getByText('주문할 상품이 없습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
    expect(inProgressRequests()).toHaveLength(0)
  })

  it('로그인하지 않고 열면 로그인 화면으로 가고 요청이 나가지 않는다', async () => {
    signOut()
    const { router } = await renderSheet()
    await advance(10_000)

    expect(router.state.location.pathname).toBe('/login')
    expect(inProgressRequests()).toHaveLength(0)
    expect(sentRequests()).toHaveLength(0)
  })

  it('없는 상품이면 찾을 수 없다는 안내와 상품 목록 링크가 보이고 결제하기가 없다', async () => {
    answerMockProducts(999)
    await renderSheet({ items: [{ productId: 999, quantity: 1 }], orderSource: 'DIRECT', memberId: BUYER_ID })
    await advance(10_000)

    expect(screen.getByText('상품을 찾을 수 없습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
  })

  it.each([true, false])('상품 조회가 3초 간격으로 3번 다시 불러도 실패하면 불러오지 못했다는 안내가 보이고 결제하기가 없다 (온라인: %s)', async (isOnline) => {
    onlineManager.setOnline(isOnline)
    handleWith(PRODUCT, async () => SERVER_ERROR)
    await renderSheet()
    expect(productRequests()).toHaveLength(1)

    await advance(6_000)
    expect(screen.queryByText('상품을 불러오지 못했습니다.')).toBeNull()
    expect(payButton()).toBeNull()

    await advance(3_000)
    expect(productRequests()).toHaveLength(4)
    expect(screen.getByText('상품을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
  })

  it('상품 조회가 계약 밖의 응답을 받으면 다시 부르지 않고 오류 화면이 보이며 console에 남는다', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(PRODUCT, async () => MALFORMED)
    await renderSheet()
    await advance(60_000)

    expect(productRequests()).toHaveLength(1)
    expect(errorPage()).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(consoleError).toHaveBeenCalled()
  })

  it('진행 중인 주문 조회가 끝나기 전에는 결제하기가 없고, 실패해도 다시 부르지 않고 주문서를 연다', async () => {
    handleWith(IN_PROGRESS_ORDER, disconnect)
    renderApp({ pathname: SHEET_PATH, state: SHEET })
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    expect(payButton()).toBeNull()

    await advance(10_000)

    expect(inProgressRequests()).toHaveLength(1)
    expect(payButton()).toBeTruthy()
  })

  it('진행 중인 주문이 있으면 결제하기 대신 그 주문이 보인다', async () => {
    const { orderId } = await createMockOrder(
      BUYER,
      { items: [{ productId: 3, quantity: 1 }], expectedAmount: 79000, orderSource: 'DIRECT' },
      'earlier-key',
    )
    await renderSheet()

    expect(screen.getByText('결제하지 않은 주문이 있습니다.')).toBeTruthy()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(payButton()).toBeNull()
  })
})

describe('결제하기', () => {
  it('누르면 상품·수량·본 금액·주문 경로를 실어 주문을 만들고 결제창에 주문 금액이 보인다', async () => {
    await renderSheet()

    await clickPay()

    expect(createRequests()).toHaveLength(1)
    expect(createRequests()[0].body).toEqual({
      items: [{ productId: 1, quantity: 2 }],
      expectedAmount: 58000,
      orderSource: 'DIRECT',
    })
    expect(orderKeyOf(0)).toEqual(expect.any(String))
    const created = await getMockInProgressOrder(BUYER)
    expect(startRequests().map(({ body }) => body)).toEqual([{ orderId: created?.orderId, provider: 'TOSSPAYMENTS' }])
    expect(paymentKeyOf(0)).toEqual(expect.any(String))
    expect(within(checkout()!).getByText('58,000원')).toBeTruthy()
    expect(within(checkout()!).getByText('오버핏 코튼 티셔츠')).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('결제창에서 인증을 마치면 그 결제의 결제 결과 화면이 열린다', async () => {
    const rendered = await renderSheet()
    await clickPay()
    const created = await getMockInProgressOrder(BUYER)

    const { router } = await payInCheckout(rendered)

    expect(router.state.location.pathname).toMatch(new RegExp(`^/orders/${created?.orderId}/payments/`))
    expect(new URLSearchParams(router.state.location.search).get('amount')).toBe('58000')
  })

  it('결제창을 닫으면 안내 없이 주문서이고, 다시 누르면 같은 주문 멱등 키로 같은 주문을 결제하며 재고는 한 번만 준다', async () => {
    await renderSheet()
    await clickPay()

    await closeCheckout()
    expect(checkout()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(payButton()).toBeTruthy()

    await clickPay()

    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(paidOrderIdOf(1)).toBe(paidOrderIdOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('결제창에서 인증에 실패하면 안내와 함께 주문서이고, 다시 누르면 같은 주문을 결제한다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderSheet()
    await clickPay()

    await failInCheckout('PAY_PROCESS_ABORTED')
    expect(checkout()).toBeNull()
    expect(alertBox().textContent).toContain('결제하지 못했습니다. 다시 결제해 주세요.')

    await clickPay()
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('연달아 눌러도 처리하는 동안 주문 생성과 결제 시작이 한 번씩만 나간다', async () => {
    await renderSheet()

    await act(() => {
      const button = screen.getByRole('button', { name: '결제하기' })
      fireEvent.click(button)
      fireEvent.click(button)
      fireEvent.click(button)
    })
    await advance(0)

    expect(createRequests()).toHaveLength(1)
    expect(startRequests()).toHaveLength(1)
    expect(checkouts()).toHaveLength(1)
  })

  it('여는 동안과 결제창이 떠 있는 동안 결제하기가 막힌다', async () => {
    const show = renderPaymentWindow.getMockImplementation()!
    let release!: () => void
    renderPaymentWindow.mockImplementationOnce(
      (params) => new Promise((resolve) => (release = () => resolve(show(params)))),
    )
    await renderSheet()
    await clickPay()
    expect(payButton()).toHaveProperty('disabled', true)

    release()
    await advance(0)
    expect(checkout()).toBeTruthy()
    expect(payButton()).toHaveProperty('disabled', true)
  })

  it('결제창을 열지 못하면 안내가 보이고, 다시 누르면 같은 주문으로 새로 연다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    loadTossPayments.mockRejectedValueOnce(new Error('불러오기 실패'))
    await renderSheet()
    await clickPay()
    expect(alertText()).toBe('결제창을 열지 못했습니다. 다시 결제해 주세요.')
    expect(checkout()).toBeNull()
    expect(toSendCount()).toBe(0)

    await clickPay()
    expect(checkouts()).toHaveLength(1)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(paidOrderIdOf(1)).toBe(paidOrderIdOf(0))
  })

  it('클라이언트 키가 비어 있으면 주문 생성과 결제 시작을 보내지 않고 결제를 열 수 없다고 보인다', async () => {
    vi.stubEnv('VITE_TOSSPAYMENTS_CLIENT_KEY', '')
    await renderSheet()
    await clickPay()

    expect(alertText()).toBe('지금은 결제를 열 수 없습니다.')
    expect(createRequests()).toHaveLength(0)
    expect(startRequests()).toHaveLength(0)
    expect(stockOf(1)).toBe(50)
  })

  it('결제창에서 스스로 그만두면 이유 없이 주문서가 남고 보낼 차례가 지워진다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderSheet()
    await clickPay()
    expect(toSendCount()).toBe(1)

    await failInCheckout('USER_CANCEL')
    expect(checkout()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(toSendCount()).toBe(0)
    expect(payButton()).toHaveProperty('disabled', false)
  })

  it('결제창이 떠 있는 동안 앱 안에서 떠나면 결제창과 보낼 차례가 없어진다', async () => {
    const { router } = await renderSheet()
    await clickPay()

    await act(async () => {
      await router.navigate('/')
    })
    await advance(0)
    expect(checkout()).toBeNull()
    expect(toSendCount()).toBe(0)
  })

  it('결제창에 결제 결과 화면과 그 주문의 결제 화면의 주소를 넘기고, 결제사가 실패로 돌려보내면 그 주문의 결제 화면이 열린다', async () => {
    const app = await openApp({ pathname: SHEET_PATH, state: SHEET })
    await clickPay()
    const orderId = paidOrderIdOf(0)
    const { orderId: paymentNumber, successUrl, failUrl } = await requestInCheckout()
    expect(successUrl).toBe(`${window.location.origin}/orders/${orderId}/payments/${paymentNumber}`)
    expect(failUrl).toBe(`${window.location.origin}/orders/${orderId}/payment`)

    const returned = await returnFromPg(app, await rejectInCheckout('REJECT_CARD_COMPANY', '주소의 문구'))
    expect(screenOf(returned)).toMatchObject({ pathname: `/orders/${orderId}/payment`, search: '' })
    expect(alertText()).toBe('카드사가 결제를 거절했습니다. 다른 카드나 결제수단으로 다시 결제해 주세요.')
    expect(toSendCount()).toBe(0)
    expect(payButton()).toBeTruthy()
  })
})

describe('주문 생성의 결과를 모름', () => {
  it('응답을 못 받으면 결제창을 열지 않고 같은 키로 3초 간격으로 3번 다시 보내며, 그동안 결제하기가 막힌다', async () => {
    handleWith(CREATE_ORDER, disconnect)
    await renderSheet()
    await clickPay()

    expect(screen.getByRole('button', { name: '결제하기' }).hasAttribute('disabled')).toBe(true)
    await clickPay()
    await advance(9_000)

    expect(createRequests()).toHaveLength(4)
    expect(new Set(orderKeys()).size).toBe(1)
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')
    expect(checkout()).toBeNull()
    expect(startRequests()).toHaveLength(0)

    await clickPay()
    expect(createRequests()).toHaveLength(5)
    expect(orderKeyOf(4)).toBe(orderKeyOf(0))
  })

  it('INTERNAL_ERROR를 받아도 같은 키로 다시 보낸다', async () => {
    answerWith(CREATE_ORDER, orderErrorAnswer('INTERNAL_ERROR'))
    await renderSheet()
    await clickPay()

    await advance(3_000)

    expect(createRequests()).toHaveLength(2)
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it('주문은 만들어졌지만 응답을 잃었으면 다시 보낸 주문 생성이 처음 주문을 돌려줘 그 주문을 결제하고 재고는 한 번만 준다', async () => {
    answerWith(CREATE_ORDER, createThenLose)
    await renderSheet()
    await clickPay()
    expect(checkout()).toBeNull()

    await advance(3_000)

    expect(createRequests()).toHaveLength(2)
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('끝내 모른 뒤 다시 눌러 같은 키로 보내면 처음 주문을 결제한다', async () => {
    answerWith(CREATE_ORDER, createThenLose, disconnect, disconnect, disconnect)
    await renderSheet()
    await clickPay()
    await advance(9_000)
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')

    await clickPay()

    expect(orderKeyOf(4)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it.each<[string, Answer, number]>([
    ['10초 동안 답이 없으면', NO_ANSWER, 10_000],
    ['INTERNAL_ERROR를 받으면', orderErrorAnswer('INTERNAL_ERROR'), 0],
  ])('주문이 만들어졌어도 %s 같은 키로 3번 다시 보낸 뒤 안내하고, 다시 눌러도 같은 키라 처음 주문을 결제한다', async (_, answer, answerMs) => {
    answerWith(
      CREATE_ORDER,
      async (request) => {
        await createInMock(request)
        return answer
      },
      answer,
      answer,
      answer,
    )
    await renderSheet()
    await clickPay()
    const { orderId } = (await getMockInProgressOrder(BUYER))!

    await advance(4 * answerMs + 9_000 - 1)
    expect(screen.queryByRole('alert')).toBeNull()
    await advance(1)
    expect(createRequests()).toHaveLength(4)
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
    expect(startRequests()).toHaveLength(0)

    await clickPay()

    expect(createRequests()).toHaveLength(5)
    expect(new Set(orderKeys()).size).toBe(1)
    expect(paidOrderIdOf(0)).toBe(orderId)
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('주문서를 떠나면 남은 재시도를 보내지 않는다', async () => {
    handleWith(CREATE_ORDER, disconnect)
    const { router } = await renderSheet()
    await clickPay()

    await act(async () => {
      await router.navigate('/')
    })
    await advance(30_000)

    expect(createRequests()).toHaveLength(1)
  })
})

describe('주문 생성의 거부', () => {
  it.each([
    ['INVALID_REQUEST', '요청을 처리할 수 없습니다.', null],
    ['ORDER_IDEMPOTENCY_KEY_CONFLICT', '주문하지 못했습니다. 다시 결제하기를 눌러 주세요.', null],
    ['ORDER_PRODUCT_NOT_ORDERABLE', '살 수 없는 상품이 있어 주문하지 못했습니다.', '상품 목록'],
    ['ORDER_OUT_OF_STOCK', '주문하려는 수량만큼 살 수 없는 상품이 있어 주문하지 못했습니다.', '상품 목록'],
  ])('%s를 받으면 안내가 보이고 결제창이 열리지 않는다', async (code, message, link) => {
    answerWith(CREATE_ORDER, orderErrorAnswer(code))
    await renderSheet()

    await clickPay()

    expect(alertBox().textContent).toContain(message)
    if (link) expect(within(alertBox()).getByRole('link', { name: link }).getAttribute('href')).toBe('/')
    expect(checkout()).toBeNull()
    expect(startRequests()).toHaveLength(0)
    expect(payButton()).toBeTruthy()
  })

  it.each([
    ['ORDER_PRODUCT_NOT_ORDERABLE', '살 수 없는 상품이 있어 주문하지 못했습니다.'],
    ['ORDER_OUT_OF_STOCK', '주문하려는 수량만큼 살 수 없는 상품이 있어 주문하지 못했습니다.'],
  ])('장바구니에서 연 주문서가 %s를 받으면 안내의 링크가 상품 목록 대신 장바구니로 간다', async (code, message) => {
    answerWith(CREATE_ORDER, orderErrorAnswer(code))
    await renderSheet({ ...SHEET, orderSource: 'CART' })

    await clickPay()

    expect(alertBox().textContent).toContain(message)
    const links = within(alertBox()).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([['장바구니', '/cart']])
    expect(checkout()).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it('주문 멱등 키가 다른 주문에 쓰였다는 거부 뒤 다시 누르면 새 키로 보낸다', async () => {
    answerWith(CREATE_ORDER, orderErrorAnswer('ORDER_IDEMPOTENCY_KEY_CONFLICT'))
    await renderSheet()
    await clickPay()

    await clickPay()

    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it.each(['INVALID_REQUEST', 'ORDER_PRODUCT_NOT_ORDERABLE', 'ORDER_OUT_OF_STOCK'])(
    '%s 뒤 다시 누르면 같은 키로 보낸다',
    async (code) => {
      answerWith(CREATE_ORDER, orderErrorAnswer(code))
      await renderSheet()
      await clickPay()

      await clickPay()

      expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    },
  )

  it('다시 보낸 주문 생성이 결제 완료 주문을 돌려주면 이미 결제된 주문이라는 안내와 주문 내역 링크가 보이고 결제창이 열리지 않으며, 다시 누르면 새 키로 보낸다', async () => {
    answerWith(CREATE_ORDER, createdOrderAnswer({ orderId: 70, totalPrice: 58000, status: 'PAID' }))
    await renderSheet()

    await clickPay()

    expect(alertBox().textContent).toContain('이미 결제된 주문입니다.')
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')
    expect(checkout()).toBeNull()
    expect(startRequests()).toHaveLength(0)

    await clickPay()
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it('결제 기한이 지나 같은 키의 주문 생성이 취소된 주문을 돌려주면 더 결제할 수 없다는 안내가 보이고, 다시 누르면 새 키로 새 주문을 만들어 재고가 한 번 더 준다', async () => {
    await renderSheet()
    await clickPay()
    await closeCheckout()
    expect(stockOf(1)).toBe(48)

    await advance(PAST_DEADLINE)
    await clickPay()

    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(alertBox().textContent).toBe('이 주문은 더 결제할 수 없습니다. 다시 결제하기를 누르면 새로 주문합니다.')
    expect(checkout()).toBeNull()
    expect(stockOf(1)).toBe(50)

    await clickPay()

    expect(orderKeyOf(2)).not.toBe(orderKeyOf(0))
    expect(paidOrderIdOf(1)).not.toBe(paidOrderIdOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it('진행 중인 주문이 있다는 거부를 받으면 진행 중인 주문을 다시 조회해 그 주문을 보인다', async () => {
    answerWith(IN_PROGRESS_ORDER, disconnect)
    const { orderId } = await createMockOrder(
      BUYER,
      { items: [{ productId: 3, quantity: 1 }], expectedAmount: 79000, orderSource: 'DIRECT' },
      'earlier-key',
    )
    await renderSheet()
    expect(payButton()).toBeTruthy()

    await clickPay()

    expect(createRequests()).toHaveLength(1)
    expect(inProgressRequests()).toHaveLength(2)
    expect(screen.getByText('결제하지 않은 주문이 있습니다.')).toBeTruthy()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(checkout()).toBeNull()
  })
})

describe('결제 시작의 결과', () => {
  it('결과를 모르면 결제 화면과 같은 안내가 보이고, 다시 누르면 같은 주문 멱등 키와 같은 결제 멱등 키로 보낸다', async () => {
    answerWith(START_PAYMENT, disconnect, disconnect, disconnect, disconnect)
    await renderSheet()
    await clickPay()
    await advance(9_000)

    expect(startRequests()).toHaveLength(4)
    expect(alertBox().textContent).toContain('결제를 시작했는지 확인하지 못했습니다.')
    expect(checkout()).toBeNull()

    await clickPay()

    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(paymentKeyOf(4)).toBe(paymentKeyOf(0))
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })

  it.each([
    ['계약에 없는 code', async () => paymentErrorAnswer('SOMETHING_NEW')],
    ['다른 요청에만 있는 code', async () => paymentErrorAnswer('PAYMENT_PG_UNAVAILABLE')],
    ['결제 번호가 없는 성공 응답', async () => paymentAnswer({ paymentNumber: '', status: 'READY', amount: 58000 })],
    ['결제 금액이 양수가 아닌 성공 응답', async () => paymentAnswer({ paymentNumber: 'pay_x', status: 'READY', amount: 0 })],
    [
      '계약의 상태값이 아닌 성공 응답',
      async () => paymentAnswer({ paymentNumber: 'pay_x', status: 'DONE', amount: 58000 }),
    ],
  ])('%s를 받으면 결제창을 열지 않고 같은 키로 3초 간격으로 3번 다시 보낸 뒤 안내하고, 다시 누르면 같은 주문 멱등 키와 같은 결제 멱등 키로 보낸다', async (_, respond) => {
    for (let i = 0; i < 4; i++) answerWith(START_PAYMENT, respond)
    await renderSheet()
    await clickPay()
    expect(startRequests()).toHaveLength(1)
    await advance(2_999)
    expect(startRequests()).toHaveLength(1)
    await advance(1)
    expect(startRequests()).toHaveLength(2)
    await advance(6_000)
    expect(startRequests()).toHaveLength(4)
    await advance(30_000)
    expect(startRequests()).toHaveLength(4)

    expect(checkout()).toBeNull()
    expect(alertBox().textContent).toContain('결제를 시작했는지 확인하지 못했습니다.')
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')

    await clickPay()

    expect(startRequests()).toHaveLength(5)
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(new Set([0, 1, 2, 3, 4].map(paymentKeyOf)).size).toBe(1)
    expect(checkout()).toBeTruthy()
  })

  it('결과를 모른 뒤 결제할 주문이 바뀌면 새 결제 멱등 키로 보낸다', async () => {
    handleWith(START_PAYMENT, disconnect)
    await renderSheet()
    await clickPay()
    await advance(9_000)
    const otherOrderId = paidOrderIdOf(0) + 100
    answerWith(CREATE_ORDER, createdOrderAnswer({ orderId: otherOrderId, totalPrice: 58000, status: 'INIT' }))

    await clickPay()

    expect(paidOrderIdOf(4)).toBe(otherOrderId)
    expect(paymentKeyOf(4)).not.toBe(paymentKeyOf(0))
  })

  it('이미 결제된 주문이라는 거부를 받으면 안내와 주문 내역 링크가 보이고, 다시 누르면 새 주문 멱등 키로 보낸다', async () => {
    answerWith(START_PAYMENT, paymentErrorAnswer('ORDER_ALREADY_PAID'))
    await renderSheet()
    await clickPay()

    expect(alertBox().textContent).toContain('이미 결제된 주문입니다.')
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' })).toBeTruthy()
    expect(checkout()).toBeNull()
    expect(payButton()).toBeTruthy()

    await clickPay()
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
  })

  it('결제할 수 없는 주문이라는 거부를 받으면 다시 주문하기 없이 안내가 보이고, 다시 누르면 새 주문 멱등 키로 보낸다', async () => {
    answerWith(START_PAYMENT, paymentErrorAnswer('ORDER_NOT_PAYABLE'))
    await renderSheet()
    await clickPay()

    expect(alertBox().textContent).toBe('이 주문은 더 결제할 수 없습니다. 다시 결제하기를 누르면 새로 주문합니다.')
    expect(within(alertBox()).queryByRole('link')).toBeNull()
    expect(checkout()).toBeNull()

    await clickPay()
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
  })
})

describe('주문서를 연 뒤의 변화', () => {
  it('1분이 지나도 같은 주문을 결제할 수 있다', async () => {
    await renderSheet()
    await clickPay()
    await closeCheckout()

    await advance(61_000)
    await clickPay()

    expect(paidOrderIdOf(1)).toBe(paidOrderIdOf(0))
    expect(statusOf(paidOrderIdOf(0))).toBe('INIT')
    expect(checkout()).toBeTruthy()
  })

  it.each([
    ['판매가 중지되면', 'STOPPED', '살 수 없는 상품이 있어 주문하지 못했습니다.'],
    ['품절되면', 'SOLD_OUT', '주문하려는 수량만큼 살 수 없는 상품이 있어 주문하지 못했습니다.'],
  ] as const)('상품이 %s 거부되고 재고 수량은 그대로다', async (_, status, message) => {
    await renderSheet()
    changeMockProduct(1, { status })

    await clickPay()

    expect(alertBox().textContent).toContain(message)
    expect(checkout()).toBeNull()
    expect(stockOf(1)).toBe(50)
  })

  it('가격이 바뀌면 바뀐 가격과 합계가 보이고, 다시 누르면 그 합계로 주문이 만들어진다', async () => {
    await renderSheet()
    changeMockProduct(1, { price: 30000 })

    await clickPay()

    expect(alertBox().textContent).toContain('상품 금액이 바뀌었습니다. 바뀐 금액을 확인하고 다시 결제하기를 눌러 주세요.')
    expect(checkout()).toBeNull()
    expect(startRequests()).toHaveLength(0)
    expect(screen.getByText('30,000원 × 2')).toBeTruthy()
    expect(screen.getAllByText('60,000원')).toHaveLength(2)
    expect(stockOf(1)).toBe(50)

    await clickPay()

    expect(createRequests()[1].body).toMatchObject({ expectedAmount: 60000 })
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    expect(within(checkout()!).getByText('60,000원')).toBeTruthy()
    expect(stockOf(1)).toBe(48)
  })
})

describe('계약에 없는 값', () => {
  it.each([
    ['모양이 어긋난 주문 생성 응답', () => answerWith(CREATE_ORDER, createdOrderAnswer({ orderId: 'x' }))],
    [
      '계약에 없는 주문 상태',
      () => answerWith(CREATE_ORDER, createdOrderAnswer({ orderId: 7, totalPrice: 58000, status: 'RECEIVED' })),
    ],
    ['주문 생성에 없는 오류 code', () => answerWith(CREATE_ORDER, orderErrorAnswer('PAYMENT_NOT_FOUND'))],
  ])('%s를 받으면 오류 화면과 돌아갈 링크가 보이고 console에 남으며 결제창이 열리지 않는다', async (_, arrange) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    arrange()
    await renderSheet()

    await clickPay()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(consoleError).toHaveBeenCalled()
    expect(loggedText(consoleError.mock.calls)).not.toMatch(/test-access-token|buyer@example\.com/)
    expect(createRequests()).toHaveLength(1)
    expect(startRequests()).toHaveLength(0)
    expect(checkout()).toBeNull()
  })

  it.each([
    ['요청과 다른 주문 번호의 포기 응답', () => answerWith(ABANDON_ORDER, abandonedOrderAnswer({ orderId: 999, status: 'CANCELED' }))],
    ['포기에 없는 오류 code', () => answerWith(ABANDON_ORDER, orderErrorAnswer('ORDER_IN_PROGRESS'))],
  ])('%s를 받으면 오류 화면과 돌아갈 링크가 보이고 console에 남는다', async (_, arrange) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    arrange()
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
    expect(consoleError).toHaveBeenCalled()
  })

  it('진행 중인 주문이 있다는 거부 뒤 다시 조회의 응답 모양이 어긋나면 오류 화면이 보이고 결제창이 열리지 않는다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    answerWith(CREATE_ORDER, orderErrorAnswer('ORDER_IN_PROGRESS'))
    await renderSheet()
    handleWith(IN_PROGRESS_ORDER, async () => inProgressOrderAnswer({ orderId: 7, orderSource: 'SHOP' }))

    await clickPay()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(checkout()).toBeNull()
  })

  it('주문서를 열 때 진행 중인 주문 조회의 응답 모양이 어긋나면 오류 화면이 보인다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    answerWith(IN_PROGRESS_ORDER, inProgressOrderAnswer({ orderId: 7 }))
    await renderSheet()

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
  })
})

/** 다른 탭에서 먼저 만든 진행 중인 주문이다. */
const placeEarlierOrder = (items = [{ productId: 3, quantity: 1 }], expectedAmount = 79000) =>
  createMockOrder(BUYER, { items, expectedAmount, orderSource: 'DIRECT' }, 'earlier-key')

const unpaidNotice = () => screen.queryByText('결제하지 않은 주문이 있습니다.')
const pendingNotice = () => screen.queryByText('결제 결과를 확인하고 있는 주문이 있습니다.')
const continueLink = () => screen.queryByRole('link', { name: '이어서 하기' })
const restartButton = () => screen.queryByRole('button', { name: '새로 하기' })

const clickRestart = async () => {
  await act(() => {
    fireEvent.click(screen.getByRole('button', { name: '새로 하기' }))
  })
  await advance(0)
}

const statusOf = (orderId: number) => mockOrderStatus(findMockOrder(BUYER, orderId)!)

/** 포기는 받아들여 취소한 뒤 이 거부를 돌려준다. 그 뒤 조회에는 진행 중인 주문이 없다. */
const abandonThenReject = (code: string) =>
  answerWith(ABANDON_ORDER, async (request) => {
    await abandonInMock(request)
    return orderErrorAnswer(code)
  })

const PENDING_ORDER: InProgressOrder = {
  orderId: 7,
  totalPrice: 79000,
  orderSource: 'DIRECT',
  pendingPaymentNumber: 'pay_7',
  items: [{ productId: 3, productName: '와이드 데님 팬츠', unitPrice: 79000, quantity: 1 }],
}

describe('진행 중인 주문 안내', () => {
  it.each([
    ['같은 상품', [{ productId: 1, quantity: 1 }], 29000, '오버핏 코튼 티셔츠', '29,000원'],
    ['다른 상품', [{ productId: 3, quantity: 1 }], 79000, '와이드 데님 팬츠', '79,000원'],
  ])('%s의 진행 중인 주문이 있으면 열 때 그 주문의 품목·주문 금액과 이어서 하기·새로 하기가 보이고 결제하기는 없다', async (_, items, amount, name, price) => {
    const { orderId } = await placeEarlierOrder(items, amount)
    await renderSheet()

    expect(unpaidNotice()).toBeTruthy()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(screen.getByText(name)).toBeTruthy()
    expect(screen.getAllByText(price).length).toBeGreaterThan(0)
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
    expect(payButton()).toBeNull()
  })

  it('열고 나서 다른 곳에서 주문이 생겼으면 결제하기를 눌렀을 때 진행 중인 주문이 있다는 거부를 받고 그 주문과 이어서 하기·새로 하기가 보이며 재고가 더 줄지 않는다', async () => {
    await renderSheet()
    const { orderId } = await placeEarlierOrder()

    await clickPay()

    expect(unpaidNotice()).toBeTruthy()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
    expect(checkout()).toBeNull()
    expect(startRequests()).toHaveLength(0)
    expect(stockOf(1)).toBe(50)
  })

  it('열 때 조회가 실패해도 주문서가 열리고, 진행 중인 주문이 있었으면 결제하기에서 그 주문과 이어서 하기·새로 하기가 보인다', async () => {
    answerWith(IN_PROGRESS_ORDER, disconnect)
    await placeEarlierOrder()
    await renderSheet()
    expect(payButton()).toBeTruthy()

    await clickPay()

    expect(unpaidNotice()).toBeTruthy()
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
  })

  it('진행 중인 주문이 있다는 거부 뒤 다시 조회해 없으면 다시 결제하기를 눌러 달라는 안내와 결제하기가 보이고 주문할 수 있다', async () => {
    answerWith(CREATE_ORDER, orderErrorAnswer('ORDER_IN_PROGRESS'))
    await renderSheet()

    await clickPay()

    expect(unpaidNotice()).toBeNull()
    expect(alertBox().textContent).toBe('다시 결제하기를 눌러 주세요.')
    await clickPay()
    expect(checkout()).toBeTruthy()
  })

  it('다시 조회가 실패하면 3초 간격으로 3번 다시 부르는 동안 확인 중이고 결제하기가 없으며, 그 뒤 주문서와 주문 상태를 불러오지 못했다는 안내가 보인다', async () => {
    answerWith(CREATE_ORDER, orderErrorAnswer('ORDER_IN_PROGRESS'))
    await renderSheet()
    handleWith(IN_PROGRESS_ORDER, disconnect)

    await clickPay()
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    expect(payButton()).toBeNull()

    await advance(6_000)
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    expect(payButton()).toBeNull()

    await advance(3_000)
    expect(alertBox().textContent).toBe('주문 상태를 불러오지 못했습니다.')
    expect(payButton()).toBeTruthy()
  })

  it('결제창을 닫은 뒤 다시 불린 조회가 방금 만든 주문을 돌려줘도 안내 없이 주문서가 보인다', async () => {
    await renderSheet()
    await clickPay()

    await closeCheckout()
    await advance(10_000)

    expect(inProgressRequests().length).toBeGreaterThan(1)
    expect(await getMockInProgressOrder(BUYER)).not.toBeNull()
    expect(unpaidNotice()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it('주문 생성의 결과를 끝내 모른 뒤 다시 불린 조회가 방금 보낸 주문을 돌려줘도 안내가 열리지 않는다', async () => {
    handleWith(CREATE_ORDER, createThenLose)
    await renderSheet()

    await clickPay()
    await advance(10_000)

    expect(inProgressRequests().length).toBeGreaterThan(1)
    expect(await getMockInProgressOrder(BUYER)).not.toBeNull()
    expect(unpaidNotice()).toBeNull()
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
    expect(payButton()).toBeTruthy()
  })

  it('회원이 바뀌면 앞 회원의 진행 중인 주문 안내가 보이지 않는다', async () => {
    await placeEarlierOrder()
    await renderSheet()
    expect(unpaidNotice()).toBeTruthy()

    await act(() => {
      signIn('other@example.com')
    })
    await advance(0)

    expect(unpaidNotice()).toBeNull()
    expect(screen.queryByText('와이드 데님 팬츠')).toBeNull()
    expect(screen.getByText('주문할 상품이 없습니다.')).toBeTruthy()
  })
})

describe('결제하는 동안 상품 조회가 실패함', () => {
  const expectSheetKept = () => {
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    expect(screen.queryByText(LOAD_FAILED)).toBeNull()
    expect(screen.queryByText(PRODUCT_NOT_FOUND_TEXT)).toBeNull()
    expect(errorPage()).toBeNull()
  }

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it.each(PRODUCT_FAILURES)('주문 생성의 답을 기다리는 동안 %s 실패해도 주문서가 그대로이고 답이 오면 결제창이 열린다', async (_, answer) => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    answerWith(CREATE_ORDER, async (request) => {
      await held
      return createInMock(request)
    })
    await renderSheet()
    await clickPay()

    await refetchProductWith(answer)
    expectSheetKept()

    release()
    await advance(0)
    expect(checkout()).toBeTruthy()
    expectSheetKept()
  })

  it.each(PRODUCT_FAILURES)('결제 시작의 답을 기다리는 동안 %s 실패해도 주문서가 그대로이고 답이 오면 결제창이 열린다', async (_, answer) => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    answerWith(START_PAYMENT, async (request) => {
      await held
      return startInMock(request)
    })
    await renderSheet()
    await clickPay()

    await refetchProductWith(answer)
    expectSheetKept()

    release()
    await advance(0)
    expect(checkout()).toBeTruthy()
    expectSheetKept()
  })

  it.each(PRODUCT_FAILURES)('결제창이 떠 있는 동안 %s 실패해도 결제창이 남고 인증을 마치면 결제 결과 화면으로 간다', async (_, answer) => {
    const rendered = await renderSheet()
    await clickPay()

    await refetchProductWith(answer)
    expect(within(checkout()!).getByText('58,000원')).toBeTruthy()
    expectSheetKept()

    const { router } = await payInCheckout(rendered)
    expect(router.state.location.pathname).toMatch(/^\/orders\/\d+\/payments\//)
    expect(screen.getByText('결제 결과 화면')).toBeTruthy()
  })

  it.each(PRODUCT_FAILURES)('결제 시작의 답을 기다리는 동안 %s 실패해도 이미 확인 중인 결제라는 답이 오면 결제 결과 화면으로 간다', async (_, answer) => {
    let release!: (answer: Answer) => void
    answerWith(START_PAYMENT, () => new Promise((resolve) => (release = resolve)))
    const { router } = await renderSheet()
    await clickPay()
    await refetchProductWith(answer)

    release(paymentAnswer({ paymentNumber: 'pay_x', status: 'PENDING', amount: 58000 }))
    await advance(0)

    expect(router.state.location.pathname).toMatch(/\/payments\/pay_x$/)
    expect(screen.getByText('결제 결과 화면')).toBeTruthy()
  })

  it.each([
    ['서버 오류로', SERVER_ERROR, LOAD_FAILED],
    ['없는 상품이라', PRODUCT_NOT_FOUND, PRODUCT_NOT_FOUND_TEXT],
    ['계약 밖의 응답이라', MALFORMED, '문제가 생겼습니다'],
  ])('%s 실패한 뒤 결제창을 닫으면 보일 안내가 없어 상품 조회의 실패만 보인다', async (_, answer, text) => {
    await renderSheet()
    await clickPay()
    await refetchProductWith(answer)

    await closeCheckout()

    expect(screen.getByText(text)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(reloadButton()).toBeNull()
    expect(payButton()).toBeNull()
  })
})

describe('주문이나 결제의 안내가 떠 있을 때 상품 조회가 실패함', () => {
  /** 주문 생성을 3번 다시 보내도 답을 받지 못한다. */
  const loseOrder = async () => {
    answerWith(CREATE_ORDER, disconnect, disconnect, disconnect, disconnect)
    await clickPay()
    await advance(9_000)
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
  }

  const expectFailureWithNotice = (notice: string, text: string) => {
    expect(alertBox().textContent).toContain(notice)
    expect(screen.getByText(text)).toBeTruthy()
    expect(reloadButton()).toHaveProperty('disabled', false)
    expect(screen.getByRole('link', { name: '상품 목록' }).getAttribute('href')).toBe('/')
    expect(payButton()).toBeNull()
    expect(errorPage()).toBeNull()
  }

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it.each(PRODUCT_FAILURES)('주문했는지 모른다는 안내에서 %s 실패해도 안내가 남고, 다시 불러와 합계가 그대로면 같은 주문 멱등 키로 보낸다', async (_, answer, text) => {
    await renderSheet()
    await loseOrder()

    await refetchProductWith(answer)
    expectFailureWithNotice('주문했는지 확인하지 못했습니다.', text)
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')

    const release = holdProduct()
    await clickReload()
    expect(reloadButton()).toHaveProperty('disabled', true)
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
    expect(payButton()).toBeNull()

    await release(shirtOf(29_000))
    expect(alertBox().textContent).toContain('주문했는지 확인하지 못했습니다.')
    expect(reloadButton()).toBeNull()

    await clickPay()
    expect(orderKeyOf(4)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it('다시 불러와 합계가 바뀌었으면 바뀐 합계와 새 주문 멱등 키로 보낸다', async () => {
    await renderSheet()
    await loseOrder()
    await refetchProductWith(SERVER_ERROR)

    handleWith(PRODUCT, async () => shirtOf(30_000))
    await clickReload()
    expect(screen.getByText('30,000원 × 2')).toBeTruthy()

    await clickPay()
    expect(createRequests()[4].body).toMatchObject({ expectedAmount: 60_000 })
    expect(orderKeyOf(4)).not.toBe(orderKeyOf(0))
  })

  it('다시 불러오기가 또 실패하면 안내와 다시 불러오기가 그대로 남는다', async () => {
    await renderSheet()
    await loseOrder()
    await refetchProductWith(SERVER_ERROR)

    await clickReload()
    await advance(9_000)

    expectFailureWithNotice('주문했는지 확인하지 못했습니다.', LOAD_FAILED)
  })

  it.each(PRODUCT_FAILURES)('결제를 시작했는지 모른다는 안내에서 %s 실패해도 안내와 주문 내역 링크가 남는다', async (_, answer, text) => {
    for (let i = 0; i < 4; i++) answerWith(START_PAYMENT, disconnect)
    await renderSheet()
    await clickPay()
    await advance(9_000)

    await refetchProductWith(answer)

    expectFailureWithNotice('결제를 시작했는지 확인하지 못했습니다.', text)
    expect(within(alertBox()).getByRole('link', { name: '주문 내역' }).getAttribute('href')).toBe('/orders')
  })

  it.each(PRODUCT_FAILURES)('결제창이 떠 있는 동안 %s 실패한 뒤 인증에 실패하면 그 안내가 함께 보인다', async (_, answer, text) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderSheet()
    await clickPay()
    await refetchProductWith(answer)

    await failInCheckout('PAY_PROCESS_ABORTED')

    expectFailureWithNotice('결제하지 못했습니다. 다시 결제해 주세요.', text)
  })

  it.each(PRODUCT_FAILURES)('금액이 바뀌었다는 거부 뒤 바뀐 가격의 조회가 %s 실패해도 그 안내가 남고 결제하기가 없다', async (_, answer, text) => {
    answerWith(CREATE_ORDER, orderErrorAnswer('ORDER_AMOUNT_CHANGED'))
    await renderSheet()
    handleWith(PRODUCT, async () => answer)

    await clickPay()
    await advance(9_000)

    expectFailureWithNotice('상품 금액이 바뀌었습니다.', text)
  })
})

describe('상품을 받지 못한 채 안내가 생김', () => {
  const NOTICE = '이미 결제된 주문입니다. 새로 주문할 수 있습니다.'

  const expectLoadingWithNotice = () => {
    expect(alertBox().textContent).toBe(NOTICE)
    expect(spinner()).toBeTruthy()
    expect(reloadButton()).toBeNull()
    expect(payButton()).toBeNull()
  }

  /** 새로 하기가 거부돼 안내가 뜬다. */
  const openWithNotice = async () => {
    abandonThenReject('ORDER_ALREADY_PAID')
    await placeEarlierOrder()
    await renderSheet()
    await clickRestart()
  }

  it('첫 조회의 답이 오지 않았으면 안내와 불러오는 중이 함께 보이고, 답이 오면 안내와 결제하기가 보인다', async () => {
    const release = holdProduct()
    await openWithNotice()
    expectLoadingWithNotice()

    await release(shirtOf(29_000))

    expect(alertBox().textContent).toBe(NOTICE)
    expect(spinner()).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it.each(PRODUCT_FAILURES)('첫 조회가 %s 실패한 뒤 다시 불러오기를 누르면 안내와 불러오는 중이 함께 보인다', async (_, answer, text) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(PRODUCT, async () => answer)
    await openWithNotice()
    await advance(9_000)
    expect(alertBox().textContent).toBe(NOTICE)
    expect(screen.getByText(text)).toBeTruthy()

    const release = holdProduct()
    await clickReload()
    expectLoadingWithNotice()

    await release(shirtOf(29_000))
    expect(alertBox().textContent).toBe(NOTICE)
    expect(payButton()).toBeTruthy()
  })
})

describe('진행 중인 주문 안내가 떠 있을 때 상품 조회가 계약 밖의 응답을 받음', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(PRODUCT, async () => MALFORMED)
  })

  it('이어서 하기로 그 주문의 결제 화면에 갈 수 있다', async () => {
    const { orderId } = await placeEarlierOrder()
    const { router } = await renderSheet()
    expect(unpaidNotice()).toBeTruthy()

    await act(() => {
      fireEvent.click(continueLink()!)
    })
    await advance(0)

    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payment`)
    expect(screen.getByText('와이드 데님 팬츠')).toBeTruthy()
  })

  it('새로 하기를 처리하는 동안에도 안내가 남고, 끝나면 상품을 다시 받아 새로 주문할 수 있다', async () => {
    answerWith(ABANDON_ORDER, disconnect)
    const { orderId } = await placeEarlierOrder()
    await renderSheet()

    await clickRestart()
    await returnToTab()
    expect(errorPage()).toBeNull()
    expect(unpaidNotice()).toBeTruthy()

    handleWith(PRODUCT, async () => shirtOf(29_000))
    await advance(3_000)

    expect(statusOf(orderId)).toBe('CANCELED')
    expect(unpaidNotice()).toBeNull()
    await clickPay()
    expect(checkout()).toBeTruthy()
  })
})

describe('이어서 하기', () => {
  it('누르면 결제 화면에 그 주문의 품목과 처음 주문 금액이 보이고, 결제하면 그 주문이 결제되며 재고가 더 줄지 않는다', async () => {
    const { orderId } = await placeEarlierOrder()
    changeMockProduct(3, { price: 99000 })
    const rendered = await renderSheet(SHEET, PAYING_ROUTES)
    const { router } = rendered

    await act(() => {
      fireEvent.click(continueLink()!)
    })
    await advance(0)

    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payment`)
    expect(screen.getByText('와이드 데님 팬츠')).toBeTruthy()
    expect(screen.getAllByText('79,000원').length).toBeGreaterThan(0)
    expect(screen.queryByText('99,000원')).toBeNull()

    await clickPay()
    expect(within(checkout()!).getByText('79,000원')).toBeTruthy()
    await payInCheckout(rendered, PAYING_ROUTES)
    await advance(1_000)

    expect(statusOf(orderId)).toBe('PAID')
    expect(createRequests()).toHaveLength(0)
    expect(stockOf(3)).toBe(39)
  })

  it('새 탭으로 열면 이 화면이 그대로이고 새로 하기를 누를 수 있다', async () => {
    const { orderId } = await placeEarlierOrder()
    const { router } = await renderSheet()

    await act(() => {
      fireEvent.click(continueLink()!, { metaKey: true })
    })
    await advance(0)
    expect(router.state.location.pathname).toBe(SHEET_PATH)

    await act(() => {
      fireEvent.click(screen.getByRole('button', { name: '새로 하기' }))
    })
    await advance(0)

    expect(abandonedIds()).toEqual([orderId])
  })

  it('연달아 눌러도 결제 화면으로 한 번만 가 뒤로 가기는 주문서로 돌아온다', async () => {
    const { orderId } = await placeEarlierOrder()
    const { router } = await renderSheet()

    await act(() => {
      const link = continueLink()!
      fireEvent.click(link)
      fireEvent.click(link)
    })
    await advance(0)
    expect(router.state.location.pathname).toBe(`/orders/${orderId}/payment`)

    await go(router, -1)
    await advance(0)
    expect(router.state.location.pathname).toBe(SHEET_PATH)
  })
})

describe('새로 하기', () => {
  it('앞 주문이 마지막 재고를 가졌어도 누르면 앞 주문이 취소되고 곧바로 재고가 돌아오며, 결제하기를 누르면 새 주문 멱등 키로 새 주문이 만들어진다', async () => {
    changeMockProduct(1, { stockQuantity: 2 })
    answerWith(IN_PROGRESS_ORDER, disconnect)
    const { orderId } = await placeEarlierOrder([{ productId: 1, quantity: 2 }], 58000)
    expect(stockOf(1)).toBe(0)
    await renderSheet()
    await clickPay()
    expect(unpaidNotice()).toBeTruthy()

    await clickRestart()

    expect(abandonedIds()).toEqual([orderId])
    expect(statusOf(orderId)).toBe('CANCELED')
    expect(stockOf(1)).toBe(2)
    expect(unpaidNotice()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(payButton()).toBeTruthy()

    await clickPay()

    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    expect(paidOrderIdOf(0)).not.toBe(orderId)
    expect(checkout()).toBeTruthy()
    expect(stockOf(1)).toBe(0)
  })

  it('연달아 눌러도 포기는 한 번만 나가고 처리하는 동안 두 동작이 막힌다', async () => {
    answerWith(ABANDON_ORDER, disconnect)
    await placeEarlierOrder()
    const { router } = await renderSheet()

    await act(() => {
      const button = restartButton()!
      fireEvent.click(button)
      fireEvent.click(button)
      fireEvent.click(continueLink()!)
    })
    await advance(0)

    expect(abandonRequests()).toHaveLength(1)
    expect(restartButton()!.hasAttribute('disabled')).toBe(true)
    expect(continueLink()!.getAttribute('aria-disabled')).toBe('true')
    expect(router.state.location.pathname).toBe(SHEET_PATH)
  })

  it('늦게 온 조회가 포기한 주문을 돌려줘도 안내를 다시 열지 않는다', async () => {
    const { orderId } = await placeEarlierOrder()
    await renderSheet()
    const stale = await getMockInProgressOrder(BUYER)
    handleWith(IN_PROGRESS_ORDER, async () => inProgressOrderAnswer(stale))

    await clickRestart()

    expect(statusOf(orderId)).toBe('CANCELED')
    expect(unpaidNotice()).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it('요청이 잘못됐다는 거부를 받으면 안내 안에 요청을 처리할 수 없다는 안내가 보이고 다시 고를 수 있다', async () => {
    answerWith(ABANDON_ORDER, orderErrorAnswer('INVALID_REQUEST'))
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(unpaidNotice()).toBeTruthy()
    expect(alertBox().textContent).toBe('요청을 처리할 수 없습니다.')
    expect(restartButton()!.hasAttribute('disabled')).toBe(false)
  })

  it('주문을 찾을 수 없다는 거부를 받으면 그 안내와 함께 다시 조회한 결과가 보인다', async () => {
    abandonThenReject('ORDER_NOT_FOUND')
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(alertBox().textContent).toBe('주문을 찾을 수 없습니다.')
    expect(unpaidNotice()).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it('이미 결제된 주문이라는 거부를 받으면 안내를 닫고 주문서와 그 안내가 보이며 새로 주문할 수 있다', async () => {
    abandonThenReject('ORDER_ALREADY_PAID')
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(unpaidNotice()).toBeNull()
    expect(alertBox().textContent).toBe('이미 결제된 주문입니다. 새로 주문할 수 있습니다.')
    await clickPay()
    expect(checkout()).toBeTruthy()
  })

  it('결제 결과를 확인하고 있다는 거부 뒤 다시 조회해 없으면 결제하기가 보이고 주문할 수 있다', async () => {
    abandonThenReject('PAYMENT_RESULT_PENDING')
    await placeEarlierOrder()
    await renderSheet()

    await clickRestart()

    expect(unpaidNotice()).toBeNull()
    expect(alertBox().textContent).toBe('다시 결제하기를 눌러 주세요.')
    await clickPay()
    expect(checkout()).toBeTruthy()
  })

  it('결제 결과를 확인하고 있다는 거부 뒤 다시 조회해 확인 중이면 새로 하기 없이 결제 결과 보기가 보인다', async () => {
    answerWith(ABANDON_ORDER, orderErrorAnswer('PAYMENT_RESULT_PENDING'))
    await placeEarlierOrder()
    await renderSheet()
    handleWith(IN_PROGRESS_ORDER, async () => inProgressOrderAnswer(PENDING_ORDER))

    await clickRestart()

    expect(pendingNotice()).toBeTruthy()
    expect(restartButton()).toBeNull()
    expect(screen.getByRole('link', { name: '결제 결과 보기' })).toBeTruthy()
  })

  it('응답을 못 받으면 3초 간격으로 3번 다시 보내는 동안 막히고, 그래도 모르면 취소했는지 확인하지 못했다는 안내와 다시 조회한 결과가 보인다', async () => {
    handleWith(ABANDON_ORDER, disconnect)
    const { orderId } = await placeEarlierOrder()
    await renderSheet()

    await clickRestart()
    await advance(6_000)
    expect(abandonRequests()).toHaveLength(3)
    expect(restartButton()!.hasAttribute('disabled')).toBe(true)

    await advance(3_000)

    expect(abandonRequests()).toHaveLength(4)
    expect(new Set(abandonedIds())).toEqual(new Set([orderId]))
    expect(alertBox().textContent).toBe('주문을 취소했는지 확인하지 못했습니다.')
    expect(unpaidNotice()).toBeTruthy()
    expect(restartButton()!.hasAttribute('disabled')).toBe(false)
  })

  it.each<[string, Answer, number]>([
    ['10초 동안 답이 없으면', NO_ANSWER, 10_000],
    ['INTERNAL_ERROR를 받으면', orderErrorAnswer('INTERNAL_ERROR'), 0],
  ])('포기가 %s 같은 요청을 3번 다시 보낸 뒤 취소했는지 확인하지 못했다고 보인다', async (_, answer, answerMs) => {
    handleWith(ABANDON_ORDER, async () => answer)
    const { orderId } = await placeEarlierOrder()
    await renderSheet()

    await clickRestart()
    await advance(4 * answerMs + 9_000)

    expect(abandonedIds()).toEqual([orderId, orderId, orderId, orderId])
    expect(alertBox().textContent).toBe('주문을 취소했는지 확인하지 못했습니다.')
    expect(unpaidNotice()).toBeTruthy()
  })

  it('주문서를 떠나면 포기의 남은 재시도를 보내지 않는다', async () => {
    handleWith(ABANDON_ORDER, disconnect)
    await placeEarlierOrder()
    const { router } = await renderSheet()
    await clickRestart()

    await act(async () => {
      await router.navigate('/')
    })
    await advance(30_000)

    expect(abandonRequests()).toHaveLength(1)
  })

  it('그사이 다른 곳에서 취소된 주문이어도 취소를 받으면 주문서가 보이고 새로 주문할 수 있다', async () => {
    const { orderId } = await placeEarlierOrder()
    await renderSheet()
    await abandonMockOrder(BUYER, orderId)

    await clickRestart()

    expect(abandonedIds()).toEqual([orderId])
    expect(unpaidNotice()).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    await clickPay()
    expect(checkout()).toBeTruthy()
  })

  it('포기 뒤 다시 조회가 실패하면 3번 다시 부르는 동안 확인 중이고, 그 뒤 주문서와 주문 상태를 불러오지 못했다는 안내가 보인다', async () => {
    await placeEarlierOrder()
    await renderSheet()
    handleWith(IN_PROGRESS_ORDER, disconnect)

    await clickRestart()
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeTruthy()
    await advance(6_000)
    expect(payButton()).toBeNull()

    await advance(3_000)
    expect(alertBox().textContent).toBe('주문 상태를 불러오지 못했습니다.')
    expect(payButton()).toBeTruthy()
  })
})

describe('결제를 확인 중인 주문', () => {
  it('열 때 확인 중인 주문이 있으면 새로 하기 없이 그 결제의 결제 결과 보기가 보이고, 결과가 확정돼 다시 열면 이어서 하기·새로 하기가 보인다', async () => {
    answerWith(IN_PROGRESS_ORDER, inProgressOrderAnswer(PENDING_ORDER))
    const { unmount } = await renderSheet()

    expect(pendingNotice()).toBeTruthy()
    expect(screen.getByText('와이드 데님 팬츠')).toBeTruthy()
    expect(restartButton()).toBeNull()
    expect(continueLink()).toBeNull()
    expect(screen.getByRole('link', { name: '결제 결과 보기' }).getAttribute('href')).toBe('/orders/7/payments/pay_7')
    expect(payButton()).toBeNull()

    unmount()
    answerWith(IN_PROGRESS_ORDER, inProgressOrderAnswer({ ...PENDING_ORDER, pendingPaymentNumber: undefined }))
    await renderSheet()

    expect(unpaidNotice()).toBeTruthy()
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
  })

  it('결제하기에서 진행 중인 주문이 있다는 거부를 받고 다시 조회해 확인 중이면 새로 하기 없이 결제 결과 보기가 보인다', async () => {
    answerWith(CREATE_ORDER, orderErrorAnswer('ORDER_IN_PROGRESS'))
    answerWith(IN_PROGRESS_ORDER, inProgressOrderAnswer(null))
    await renderSheet()
    handleWith(IN_PROGRESS_ORDER, async () => inProgressOrderAnswer(PENDING_ORDER))

    await clickPay()

    expect(pendingNotice()).toBeTruthy()
    expect(restartButton()).toBeNull()
    expect(screen.getByRole('link', { name: '결제 결과 보기' })).toBeTruthy()
  })
})

describe('상품 상세에서 연 주문서', () => {
  async function openFromProductDetail() {
    const rendered = renderApp('/products/1')
    await advance(0)
    await act(() => {
      fireEvent.click(screen.getByRole('button', { name: '수량 늘리기' }))
    })
    await act(() => {
      fireEvent.click(screen.getByRole('button', { name: '주문하기' }))
    })
    await advance(0)
    return rendered
  }

  it('주문을 만들지 않고 고른 상품·수량과 주문 경로 DIRECT를 state에 담아 주문서를 연다', async () => {
    const { router } = await openFromProductDetail()

    expect(router.state.location.pathname).toBe(SHEET_PATH)
    expect(router.state.location.search).toBe('')
    expect(router.state.location.state).toEqual(SHEET)
    expect(createRequests()).toHaveLength(0)
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    expect(payButton()).toBeTruthy()
  })

  it('새로고침·뒤로 가기·앞으로 가기로 돌아온 주문서는 같은 내용과 DIRECT로 새 키를 쓰고, 같은 화면에서 다시 누르면 같은 키다', async () => {
    handleWith(CREATE_ORDER, async () => orderErrorAnswer('ORDER_OUT_OF_STOCK'))
    const { router, unmount } = await openFromProductDetail()
    await clickPay()
    await clickPay()
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))

    await go(router, -1)
    await advance(0)
    expect(router.state.location.pathname).toBe('/products/1')
    await go(router, 1)
    await advance(0)
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    await clickPay()
    expect(orderKeyOf(2)).not.toBe(orderKeyOf(0))

    const { location } = router.state
    unmount()
    renderApp(location)
    await advance(0)
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    await clickPay()
    expect(orderKeyOf(3)).not.toBe(orderKeyOf(2))

    for (const { body } of createRequests()) {
      expect(body).toEqual({ items: [{ productId: 1, quantity: 2 }], expectedAmount: 58000, orderSource: 'DIRECT' })
    }
  })

  it('주문서에서 결제하면 결제창에 그 주문의 금액이 보인다', async () => {
    changeMockProduct(1, { stockQuantity: 5 })
    await openFromProductDetail()

    await clickPay()

    expect(within(checkout()!).getByText('58,000원')).toBeTruthy()
    expect(stockOf(1)).toBe(3)
  })
})

describe('장바구니에서 연 주문서', () => {
  it('새로고침·뒤로 가기·앞으로 가기로 돌아와도 주문 경로 CART와 새 주문 멱등 키로 보낸다', async () => {
    handleWith(CREATE_ORDER, async () => orderErrorAnswer('ORDER_OUT_OF_STOCK'))
    fillMockCart(BUYER, [{ productId: 1, quantity: 2 }])
    const app = await openApp('/cart')
    await press(button('주문하기'))
    await press(button('결제하기'))

    await goBack(app)
    expect(screenOf(app).pathname).toBe('/cart')
    await go(app.router, 1)
    await advance(0)
    await press(button('결제하기'))

    await refresh(app)
    await press(button('결제하기'))

    expect(createRequests().map(({ body }) => body)).toEqual(
      Array(3).fill({ items: [{ productId: 1, quantity: 2 }], expectedAmount: 58000, orderSource: 'CART' }),
    )
    expect(new Set(orderKeys()).size).toBe(3)
  })
})

describe('다시 연 주문서', () => {
  type Sheet = Awaited<ReturnType<typeof renderSheet>>

  const visitAnd = async ({ router }: Sheet, visit: () => Promise<void>, delta: number) => {
    await visit()
    await advance(0)
    expect(screen.queryByRole('heading', { name: '주문서' })).toBeNull()
    await go(router, delta)
    await advance(0)
  }

  const REOPENINGS: [string, (sheet: Sheet) => Promise<void>][] = [
    [
      '새로고침한',
      async ({ router, unmount }) => {
        const { location } = router.state
        unmount()
        renderApp(location)
        await advance(0)
      },
    ],
    ['뒤로 가기로 돌아온', (sheet) => visitAnd(sheet, () => act(() => sheet.router.navigate('/orders')), -1)],
    ['앞으로 가기로 돌아온', (sheet) => visitAnd(sheet, () => go(sheet.router, -1), 1)],
    ['브라우저가 되살린', () => restoreFromCache(true)],
  ]

  /** 앞으로 가기로도 돌아올 수 있게 상품 목록 다음에 연다. */
  const openSheet = async () => {
    const sheet = renderApp('/')
    await act(() => sheet.router.navigate(SHEET_PATH, { state: SHEET }))
    await advance(0)
    expect(payButton()).toBeTruthy()
    return sheet
  }

  it.each(REOPENINGS)('%s 주문서는 같은 상품·수량을 보이고 주문 생성을 저절로 보내지 않으며, 누르면 같은 내용을 새 키로 보낸다', async (_, reopen) => {
    handleWith(CREATE_ORDER, async () => orderErrorAnswer('ORDER_OUT_OF_STOCK'))
    const sheet = await openSheet()
    await clickPay()

    await reopen(sheet)
    expect(spinner()).toBeNull()
    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    await advance(30_000)
    expect(createRequests()).toHaveLength(1)

    await clickPay()
    expect(createRequests()).toHaveLength(2)
    expect(createRequests()[1].body).toEqual(createRequests()[0].body)
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
  })

  it.each(REOPENINGS)('그사이 다른 곳에서 주문이 생겼으면 %s 주문서에 그 주문의 품목·주문 금액과 이어서 하기·새로 하기가 보인다', async (_, reopen) => {
    const sheet = await openSheet()
    const { orderId } = await placeEarlierOrder()

    await reopen(sheet)

    expect(unpaidNotice()).toBeTruthy()
    expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
    expect(screen.getByText('와이드 데님 팬츠')).toBeTruthy()
    expect(screen.getAllByText('79,000원').length).toBeGreaterThan(0)
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
    expect(payButton()).toBeNull()
  })

  it('브라우저가 되살리면 진행 중인 주문을 다시 조회하는 동안 불러오는 중만 보이고, 조회가 끝나면 결제하기가 보인다', async () => {
    await openSheet()
    let release!: () => void
    answerWith(IN_PROGRESS_ORDER, () => new Promise((resolve) => (release = () => resolve(inProgressOrderAnswer(null)))))

    await restoreFromCache(true)
    expect(inProgressRequests()).toHaveLength(2)
    expect(spinner()).toBeTruthy()
    expect(payButton()).toBeNull()

    release()
    await advance(0)
    expect(spinner()).toBeNull()
    expect(payButton()).toBeTruthy()
  })

  it('결제창이 떠 있던 주문서를 브라우저가 되살리면 결제창 없이 그 주문을 이어서 하거나 새로 할 수 있다', async () => {
    await openSheet()
    await clickPay()
    expect(checkout()).toBeTruthy()

    await restoreFromCache(true)

    expect(checkout()).toBeNull()
    expect(toSendCount()).toBe(0)
    expect(screen.getByText(`주문 번호 ${paidOrderIdOf(0)}`)).toBeTruthy()
    expect(continueLink()).toBeTruthy()
    expect(restartButton()).toBeTruthy()
    expect(createRequests()).toHaveLength(1)
  })

  it('브라우저가 되살린 것이 아니라 처음 연 주문서면 다시 조회하지 않고 같은 키를 쓴다', async () => {
    handleWith(CREATE_ORDER, async () => orderErrorAnswer('ORDER_OUT_OF_STOCK'))
    await openSheet()
    await clickPay()
    const queried = inProgressRequests().length

    await restoreFromCache(false)
    expect(alertText()).toContain('살 수 없는 상품이 있어')
    expect(inProgressRequests()).toHaveLength(queried)

    await clickPay()
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
  })
})

describe('보낸 요청의 로그인이 이어지지 않음', () => {
  const REISSUE = '/auth/reissue'
  const REJECTED: Answer = { status: 401, body: { code: 'REFRESH_TOKEN_REJECTED', message: '실패', data: null } }
  const SHEET_ENTRY = { pathname: SHEET_PATH, state: SHEET }

  const expireToken = () => act(() => useAuthStore.setState({ accessTokenExpiresAt: Date.now() }))

  const logInAgain = async () => {
    answerWith('/auth/login', loginAnswer(BUYER))
    fill({ 이메일: BUYER, 비밀번호: 'password' })
    await press(button('로그인'))
  }

  /** 재발급의 답을 돌려준 함수를 부를 때까지 붙잡는다. */
  const holdReissue = () => {
    let release!: () => void
    handleWith(REISSUE, () => new Promise((resolve) => (release = () => resolve(loginAnswer(BUYER)))))
    return async () => {
      release()
      await advance(0)
    }
  }

  it('주문 생성이 거부되고 재발급도 거부되면 로그인 화면으로 가고, 같은 회원으로 로그인하면 상품이 남은 주문서로 돌아와 다시 누를 때만 새 키로 보낸다', async () => {
    const app = await openApp(SHEET_ENTRY)
    answerWith(CREATE_ORDER, orderErrorAnswer('UNAUTHORIZED'))
    answerWith(REISSUE, REJECTED, REJECTED, REJECTED)

    await press(button('결제하기'))
    await advance(2_000)
    expect(screenOf(app).pathname).toBe('/login')
    expect(errorPage()).toBeNull()

    await logInAgain()
    await advance(30_000)
    expect(screenOf(app)).toMatchObject(SHEET_ENTRY)
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    expect(createRequests()).toHaveLength(1)

    await press(button('결제하기'))
    expect(orderKeyOf(1)).not.toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it('포기가 거부되고 재발급도 거부되면 로그인 화면으로 가고, 로그인해 돌아온 주문서는 포기를 저절로 다시 보내지 않는다', async () => {
    await placeEarlierOrder()
    const app = await openApp(SHEET_ENTRY)
    answerWith(ABANDON_ORDER, orderErrorAnswer('UNAUTHORIZED'))
    answerWith(REISSUE, REJECTED, REJECTED, REJECTED)

    await clickRestart()
    await advance(2_000)
    expect(screenOf(app).pathname).toBe('/login')

    await logInAgain()
    await advance(30_000)
    expect(unpaidNotice()).toBeTruthy()
    expect(abandonRequests()).toHaveLength(1)
  })

  it('재발급의 답을 받지 못하면 로그인 화면으로 가지 않고 주문했는지 확인하지 못했다고 보이며, 다시 누르면 같은 키로 보낸다', async () => {
    const app = await openApp(SHEET_ENTRY)
    answerWith(CREATE_ORDER, orderErrorAnswer('UNAUTHORIZED'))
    answerWith(REISSUE, disconnect, disconnect, disconnect, disconnect)

    await press(button('결제하기'))
    await advance(9_000)

    expect(screenOf(app).pathname).toBe(SHEET_PATH)
    expect(alertText()).toContain('주문했는지 확인하지 못했습니다.')
    expect(createRequests()).toHaveLength(1)

    await press(button('결제하기'))
    expect(orderKeyOf(1)).toBe(orderKeyOf(0))
    expect(checkout()).toBeTruthy()
  })

  it('재발급을 기다리는 동안 주문서를 떠나면 재발급이 끝나도 주문 생성이 나가지 않는다', async () => {
    const { router } = await renderSheet()
    const release = holdReissue()
    expireToken()
    await clickPay()

    await act(async () => {
      await router.navigate('/')
    })
    await release()
    await advance(30_000)

    expect(createRequests()).toHaveLength(0)
    expect(await getMockInProgressOrder(BUYER)).toBeNull()
  })

  it('재발급을 기다리는 동안 주문서를 떠나면 재발급이 끝나도 포기가 나가지 않고 그 주문이 그대로다', async () => {
    const { orderId } = await placeEarlierOrder()
    const { router } = await renderSheet()
    const release = holdReissue()
    expireToken()
    await clickRestart()

    await act(async () => {
      await router.navigate('/')
    })
    await release()
    await advance(30_000)

    expect(abandonRequests()).toHaveLength(0)
    expect(statusOf(orderId)).toBe('INIT')
  })
})
