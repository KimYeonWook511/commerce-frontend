import { StrictMode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider, focusManager, notifyManager } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter, type InitialEntry } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProduct } from '../hooks/useProducts'
import { changeMockProduct, resetMockProducts } from '../mocks/products'
import { createQueryClient } from '../queryClient'
import { NO_ANSWER, answerWith, disconnect, handleWith, type Handler, type Path } from '../test/authServer'
import {
  ADD_CART_ITEM,
  CHANGE_CART_ITEM_QUANTITY,
  GET_CART,
  REMOVE_CART_ITEMS,
  cartAnswer,
  cartErrorAnswer,
  cartInServer,
  cartLinesOf,
  cartOf,
  cartRequests,
  fillCart,
  holdNext,
  removeFromCart,
  runCartServer,
  sentAdditions,
  sentQuantityChanges,
  sentRemovals,
} from '../test/cart'
import { createRouterWithHistory, historyOf } from '../test/history'
import { answerAsMember, loginAnswer, memberIdOf, signIn, signOut } from '../test/member'
import {
  APPROVE_PAYMENT,
  CANCEL_ORDER,
  CREATE_ORDER,
  GET_ORDER_DETAIL,
  GET_ORDER_HISTORY,
  answerOrderDetail,
  answerOrderHistory,
  approveInServer,
  approveRequests,
  cancelKeys,
  cancelRequests,
  canceledOrderAnswer,
  createRequests,
  detailIds,
  historyDetailOf,
  historyEntryOf,
  historyQueries,
  orderErrorAnswer,
  orderHistoryAnswer,
  ordersOf,
  paymentKeyFor,
  paymentRequests,
  queriedNumbers,
  runOrderServer,
  type PaymentOutcome,
} from '../test/orders'
import { answerMockProducts, answerProductList, detailOf, productDetailAnswer } from '../test/products'
import { authenticateInCheckout, checkout, closeCheckout, leavePage, resetTossSdk } from '../test/tossSdk'
import { routes } from '.'

vi.mock('@tosspayments/tosspayments-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tosspayments/tosspayments-sdk')>()),
  ...(await import('../test/tossSdk')).fakeTossSdk,
}))

vi.mock('../hooks/useProducts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useProducts')>()
  return { ...actual, useProduct: vi.fn(actual.useProduct) }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const SHEET_PATH = '/order-sheet'
const DETAIL_PATH = '/products/1'
/** 60분 결제 기한이 지날 때까지 */
const PAST_DEADLINE = 3_601_000
const RESULT_PATH = /^\/orders\/\d+\/payments\/[^/]+$/

/** `entries`는 방문 기록이고 마지막 것을 연다. */
function renderApp(...entries: InitialEntry[]) {
  const router = createRouterWithHistory(routes, entries)
  const rendered = render(
    <StrictMode>
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
  return { ...rendered, router }
}

type Rendered = ReturnType<typeof renderApp>

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const go = async (router: Rendered['router'], delta: number) => {
  await act(async () => {
    await router.navigate(delta)
  })
  await advance(0)
}

/** 새로고침은 같은 주소와 방문 기록의 state로 새 cache에서 다시 그린다. 가짜 서버는 테스트 안에서 그대로 남는다. */
async function refresh({ router, unmount }: Rendered) {
  const { location } = router.state
  unmount()
  const next = renderApp(location)
  await advance(0)
  return next
}

const click = async (element: HTMLElement) => {
  await act(() => {
    fireEvent.click(element)
  })
  await advance(0)
}

/** 결제창에서 인증을 마쳐 결제사가 돌려보낸 주소로 페이지가 새로 열린다. 승인 요청의 결과는 `outcome`이다. */
async function payInCheckout(app: Rendered, outcome: PaymentOutcome = 'SUCCEEDED') {
  const url = await authenticateInCheckout(paymentKeyFor(outcome))
  await leavePage(app)
  const next = renderApp(...historyOf(app.router), url)
  await advance(0)
  return next
}

const pathOf = ({ router }: Rendered) => router.state.location.pathname

/** 진행 표시가 하나도 없다. 버튼 안의 처리 중 표시도 센다. */
const expectSettled = () => {
  expect(document.querySelector('.animate-spin')).toBeNull()
  expect(screen.queryByText('결제 결과를 확인하고 있습니다.')).toBeNull()
}

const button = (name: string) => screen.getByRole('button', { name })
const link = (name: string) => screen.getByRole('link', { name })

/** 로그인 화면에서 로그인한다. */
const logIn = async (email: string) => {
  answerWith('/auth/login', loginAnswer(email))
  fireEvent.change(screen.getByLabelText('이메일'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'password' } })
  await click(button('로그인'))
}

const expectProductDetail = (app: Rendered) => {
  expect(pathOf(app)).toBe(DETAIL_PATH)
  expectSettled()
  expect(button('주문하기')).toBeTruthy()
}

const expectOrderSheet = (app: Rendered) => {
  expect(pathOf(app)).toBe(SHEET_PATH)
  expectSettled()
  expect(screen.getByText('29,000원 × 1')).toBeTruthy()
  expect(button('결제하기')).toBeTruthy()
  expect(checkout()).toBeNull()
}

const expectUnpaidOrderNotice = (app: Rendered) => {
  expect(pathOf(app)).toBe(SHEET_PATH)
  expectSettled()
  expect(screen.getByText('결제하지 않은 주문이 있습니다.')).toBeTruthy()
  expect(link('이어서 하기')).toBeTruthy()
  expect(button('새로 하기')).toBeTruthy()
  expect(checkout()).toBeNull()
}

const expectSucceeded = (app: Rendered) => {
  expect(pathOf(app)).toMatch(RESULT_PATH)
  expectSettled()
  expect(screen.getByText('주문이 완료되었습니다.')).toBeTruthy()
  expect(link('주문 내역')).toBeTruthy()
  expect(link('상품 목록')).toBeTruthy()
}

/** 상품 상세에서 수량 1로 주문서를 열고 결제하기를 눌러 결제창을 띄운다. */
async function openCheckout() {
  const app = renderApp(DETAIL_PATH)
  await advance(0)
  await click(button('주문하기'))
  expectOrderSheet(app)
  await click(button('결제하기'))
  expect(checkout()).toBeTruthy()
  return app
}

beforeEach(() => {
  resetMockProducts()
  resetTossSdk()
  localStorage.clear()
  vi.useFakeTimers()
  signIn('buyer@example.com')
  answerAsMember()
  answerProductList()
  answerMockProducts(1, 2, 3)
  runCartServer()
  runOrderServer()
})

afterEach(() => {
  vi.mocked(useProduct).mockReset()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('routes', () => {
  it('화면을 그리다 오류가 나면 오류 화면과 홈으로 가는 링크를 보인다', () => {
    vi.mocked(useProduct).mockImplementation(() => {
      throw new TypeError('그리다 난 오류')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const router = createMemoryRouter(routes, { initialEntries: [DETAIL_PATH] })

    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    expect(screen.getByText('문제가 생겼습니다')).toBeTruthy()
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/')
  })
})

describe('상품 상세에서 결제 결과까지 오가기', () => {
  it('상품 상세에서 주문하기를 누르면 주문서에 서버가 준 같은 상품의 이름과 가격이 보인다', async () => {
    handleWith('/products/501', async () => productDetailAnswer(detailOf(501, { name: '서버의 상품', price: 12_300 })))
    const app = renderApp('/products/501')
    await advance(0)

    await click(button('수량 늘리기'))
    await click(button('주문하기'))

    expect(pathOf(app)).toBe(SHEET_PATH)
    expectSettled()
    expect(screen.getByText('서버의 상품')).toBeTruthy()
    expect(screen.getByText('12,300원 × 2')).toBeTruthy()
    expect(screen.getAllByText('24,600원')).toHaveLength(2)
  })

  it('결제창을 띄운 채 뒤로 가기·앞으로 가기·새로고침을 하면 로딩이 끝나고 결제하지 않은 주문을 이어서 하거나 새로 할 수 있다', async () => {
    let app = await openCheckout()

    await go(app.router, -1)
    expectProductDetail(app)

    await go(app.router, 1)
    expectUnpaidOrderNotice(app)

    app = await refresh(app)
    expectUnpaidOrderNotice(app)

    await click(link('이어서 하기'))
    expectSettled()
    expect(button('결제하기')).toBeTruthy()
  })

  it('승인 요청의 응답을 기다리는 중에 뒤로 가기·앞으로 가기를 하면 로딩이 끝나고, 응답이 오면 결과가 보인다', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    answerWith(APPROVE_PAYMENT, async (request) => {
      await held
      return approveInServer(request)
    })
    let app = await openCheckout()

    app = await payInCheckout(app)
    expect(pathOf(app)).toMatch(RESULT_PATH)
    expect(screen.getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()

    await go(app.router, -1)
    expectUnpaidOrderNotice(app)

    await go(app.router, 1)
    expect(screen.getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()
    await act(async () => {
      release()
    })
    await advance(0)
    expectSucceeded(app)
    expect(approveRequests()).toHaveLength(1)
  })

  it('승인 요청의 응답을 기다리는 중에 새로고침하면 승인 요청을 다시 보내지 않고 로딩이 끝나 다시 보내기가 보인다', async () => {
    answerWith(APPROVE_PAYMENT, () => new Promise(() => {}))
    let app = await openCheckout()
    app = await payInCheckout(app)
    expect(screen.getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()

    app = await refresh(app)
    expectSettled()
    expect(screen.getByText('결제 결과를 아직 확인하지 못했습니다.')).toBeTruthy()
    expect(approveRequests()).toHaveLength(1)

    await click(button('다시 보내기'))
    expectSucceeded(app)
  })

  it('결제 결과를 받은 뒤 뒤로 가기는 새로 주문할 주문서, 앞으로 가기·새로고침은 같은 결과를 보이고 승인 요청을 다시 보내지 않는다', async () => {
    let app = await openCheckout()
    app = await payInCheckout(app)
    expectSucceeded(app)

    await go(app.router, -1)
    expectOrderSheet(app)

    await go(app.router, 1)
    expectSucceeded(app)

    app = await refresh(app)
    expectSucceeded(app)
    expect(approveRequests()).toHaveLength(1)
  })

  it('결제창을 닫은 뒤 뒤로 가기·앞으로 가기·새로고침을 하면 로딩이 끝나고 결제하지 않은 주문을 이어서 하거나 새로 할 수 있다', async () => {
    let app = await openCheckout()
    await closeCheckout()
    expectSettled()
    expect(checkout()).toBeNull()
    expect(button('결제하기')).toBeTruthy()

    await go(app.router, -1)
    expectProductDetail(app)

    await go(app.router, 1)
    expectUnpaidOrderNotice(app)

    app = await refresh(app)
    expectUnpaidOrderNotice(app)
  })

  it('결제 기한이 지나 결제할 수 없게 된 뒤 뒤로 가기는 새로 주문할 주문서, 앞으로 가기·새로고침은 다시 주문하기 없이 상품 목록 링크를 보인다', async () => {
    let app = await openCheckout()
    expect(ordersOf('buyer@example.com')).toMatchObject([{ status: 'INIT' }])

    await advance(PAST_DEADLINE)
    app = await payInCheckout(app)
    expect(pathOf(app)).toMatch(RESULT_PATH)
    expectSettled()
    expect(screen.getByText('이 주문은 더 결제할 수 없습니다. 상품을 다시 주문해 주세요.')).toBeTruthy()
    expect(link('상품 목록')).toBeTruthy()
    expect(screen.queryByRole('link', { name: '다시 주문하기' })).toBeNull()
    expect(ordersOf('buyer@example.com')).toMatchObject([{ status: 'CANCELED' }])

    await go(app.router, -1)
    expectOrderSheet(app)

    await go(app.router, 1)
    expect(pathOf(app)).toMatch(RESULT_PATH)
    expectSettled()
    expect(screen.getAllByRole('link', { name: '상품 목록' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: '다시 주문하기' })).toBeNull()

    app = await refresh(app)
    expectSettled()
    expect(screen.getByText('이 결제는 끝났습니다.')).toBeTruthy()
    expect(screen.getByText('다시 결제할 수 있는 주문이 없습니다.')).toBeTruthy()

    expect(screen.queryByRole('link', { name: '다시 주문하기' })).toBeNull()
    await click(link('상품 목록'))
    expect(pathOf(app)).toBe('/')
  })

  it('결제 기한 60분이면 1분이 지나도 결제된다', async () => {
    let app = await openCheckout()

    await advance(61_000)
    app = await payInCheckout(app)

    expectSucceeded(app)
  })
})

describe('재발급의 답이 오지 않는 동안 주문서에서 주문 내역까지 오가기', () => {
  beforeEach(() => {
    handleWith('/auth/reissue', async () => NO_ANSWER)
  })

  const expectOrders = (app: Rendered) => {
    expect(pathOf(app)).toBe('/orders')
    expectSettled()
    expect(screen.getAllByRole('button', { name: '주문 취소' }).length).toBeGreaterThan(0)
  }

  /** 재발급을 다시 보내다 끝내 답을 받지 못할 때까지 */
  const UNTIL_GIVEN_UP = 60_000

  /** 결제사에서 돌아온 페이지는 access token 없이 열리므로 그때의 재발급에만 답한다. */
  const payOnceReissued = async (app: Rendered) => {
    await advance(UNTIL_GIVEN_UP)
    answerWith('/auth/reissue', loginAnswer('buyer@example.com'))
    return payInCheckout(app)
  }

  it('뒤로 가기·앞으로 가기를 해도 로그인 화면으로 가지 않고 로딩이 끝난다', async () => {
    let app = await openCheckout()
    await go(app.router, -1)
    expectProductDetail(app)
    await go(app.router, 1)
    expectUnpaidOrderNotice(app)

    await click(link('이어서 하기'))
    await click(button('결제하기'))
    app = await payOnceReissued(app)
    expectSucceeded(app)
    await go(app.router, -1)
    expect(pathOf(app)).toMatch(/^\/orders\/\d+\/payment$/)
    expectSettled()
    await go(app.router, 1)
    expectSucceeded(app)

    await click(link('주문 내역'))
    expectOrders(app)
    await go(app.router, -1)
    expectSucceeded(app)
    await go(app.router, 1)
    expectOrders(app)

    await advance(UNTIL_GIVEN_UP)
    expectOrders(app)
  })

  it('화면마다 새로고침해도 로그인 화면으로 가지 않고 로딩이 끝난다', async () => {
    let app = renderApp(DETAIL_PATH)
    await advance(0)
    await click(button('주문하기'))
    app = await refresh(app)
    expectOrderSheet(app)

    await click(button('결제하기'))
    expect(checkout()).toBeTruthy()
    app = await refresh(app)
    expectUnpaidOrderNotice(app)

    await click(link('이어서 하기'))
    await click(button('결제하기'))
    app = await payOnceReissued(app)
    app = await refresh(app)
    expectSucceeded(app)

    await click(link('주문 내역'))
    app = await refresh(app)
    expectOrders(app)

    await advance(UNTIL_GIVEN_UP)
    expectOrders(app)
  })
})

describe('상품을 고른 뒤 로그인한 회원이 바뀜', () => {
  const BUYER = 'buyer@example.com'
  const OTHER_BUYER = 'other@example.com'

  const expectNothingToOrder = (app: Rendered) => {
    expect(pathOf(app)).toBe(SHEET_PATH)
    expectSettled()
    expect(screen.getByText('주문할 상품이 없습니다.')).toBeTruthy()
    expect(screen.queryByText('오버핏 코튼 티셔츠')).toBeNull()
    expect(screen.queryByRole('button', { name: '결제하기' })).toBeNull()
  }

  /** 지금 화면 다음에 주문 내역을 연다. `refreshed`면 그 방문 기록 그대로 새로고침한 것이다. */
  const moveToOrders = async (app: Rendered, refreshed: boolean) => {
    if (!refreshed) {
      await click(link('주문내역'))
      return app
    }
    const { location } = app.router.state
    app.unmount()
    const next = renderApp(location, '/orders')
    await advance(0)
    return next
  }

  const switchTo = async (app: Rendered, email: string) => {
    expect(pathOf(app)).toBe('/orders')
    await click(button('로그아웃'))
    expect(pathOf(app)).toBe('/login')
    await logIn(email)
  }

  const openSheet = async () => {
    const app = renderApp(DETAIL_PATH)
    await advance(0)
    await click(button('주문하기'))
    expectOrderSheet(app)
    return app
  }

  const REFRESHED = [
    { when: '새로고침 없이', refreshed: false },
    { when: '새로고침한 뒤', refreshed: true },
  ]

  it.each(REFRESHED)('$when 다른 회원이 로그인해 뒤로 가면 주문서에 주문할 상품이 없다고 보인다', async ({ refreshed }) => {
    let app = await moveToOrders(await openSheet(), refreshed)
    await switchTo(app, OTHER_BUYER)
    expect(pathOf(app)).toBe('/')

    await go(app.router, -1)
    expectNothingToOrder(app)

    app = await refresh(app)
    expectNothingToOrder(app)
  })

  it.each(REFRESHED)('$when 같은 회원이 다시 로그인해 뒤로 가면 주문서에 상품이 남아 있다', async ({ refreshed }) => {
    const app = await moveToOrders(await openSheet(), refreshed)
    await switchTo(app, BUYER)
    expect(pathOf(app)).toBe('/orders')

    await go(app.router, -1)
    expectOrderSheet(app)
  })

  it('주문서에서 로그인이 끝난 뒤 같은 회원으로 로그인하면 상품이 남은 주문서로 돌아온다', async () => {
    const app = await openSheet()
    await click(button('로그아웃'))
    expect(pathOf(app)).toBe('/login')

    await logIn(BUYER)
    expectOrderSheet(app)
  })
})

describe('주문 내역과 주문 상세 오가기', () => {
  const FIRST_ORDER_PATH = '/orders/1'

  const expectOrderList = (app: Rendered) => {
    expect(pathOf(app)).toBe('/orders')
    expectSettled()
    expect(screen.getByRole('heading', { name: '주문 내역' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: '주문 취소' }).length).toBeGreaterThan(0)
  }

  const expectFirstOrderDetail = (app: Rendered) => {
    expect(pathOf(app)).toBe(FIRST_ORDER_PATH)
    expectSettled()
    expect(screen.getByText('주문 번호 1')).toBeTruthy()
    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()
    expect(button('주문 취소')).toBeTruthy()
    expect(link('주문 내역').getAttribute('href')).toBe('/orders')
  }

  it('목록에서 주문 상세를 연 뒤 뒤로 가기·앞으로 가기·새로고침을 하면 로딩이 끝나고 받은 목록이나 주문 상세와 할 수 있는 동작이 보인다', async () => {
    answerOrderHistory(historyEntryOf(1, { productName: '오버핏 코튼 티셔츠' }))
    const [item] = historyDetailOf(1).items
    answerOrderDetail(historyDetailOf(1, { items: [{ ...item, productName: '오버핏 코튼 티셔츠' }] }))
    let app = renderApp('/orders')
    await advance(0)
    expectOrderList(app)

    await click(screen.getByText('오버핏 코튼 티셔츠').closest('a') as HTMLElement)
    expectFirstOrderDetail(app)

    await go(app.router, -1)
    expectOrderList(app)

    await go(app.router, 1)
    expectFirstOrderDetail(app)

    app = await refresh(app)
    expectFirstOrderDetail(app)

    await click(link('주문 내역'))
    expectOrderList(app)

    app = await refresh(app)
    expectOrderList(app)
  })

  it('결제 결과 화면에서 주문 내역으로 간 뒤 뒤로 가기를 하면 로딩이 끝나고 같은 결과가 보인다', async () => {
    let app = await openCheckout()
    app = await payInCheckout(app)
    expectSucceeded(app)

    await click(link('주문 내역'))
    expectOrderList(app)

    await go(app.router, -1)
    expectSucceeded(app)
    expect(approveRequests()).toHaveLength(1)
  })

  it('결제 결과, 주문 내역, 주문 상세를 뒤로 가기·앞으로 가기·새로고침으로 오가면 로딩이 끝나고 다시 조회한 결제한 주문과 할 수 있는 동작이 보인다', async () => {
    let app = await openCheckout()
    app = await payInCheckout(app)
    expectSucceeded(app)
    const [{ orderId }] = ordersOf('buyer@example.com')
    const detailPath = `/orders/${orderId}`
    const orderLink = () => screen.getByText('오버핏 코튼 티셔츠').closest('a') as HTMLElement
    /** `visit`로 연 목록이 새로 조회해 결제한 주문을 보인다. */
    const expectPaidInList = async (visit: () => Promise<unknown>) => {
      const before = historyQueries().length
      await visit()
      expectOrderList(app)
      expect(historyQueries().slice(before)).toContain('')
      expect(screen.getByText('결제 완료')).toBeTruthy()
      expect(orderLink().getAttribute('href')).toBe(detailPath)
    }
    /** `visit`로 연 주문 상세가 새로 조회해 결제한 주문을 보인다. */
    const expectPaidInDetail = async (visit: () => Promise<unknown>) => {
      const before = detailIds().length
      await visit()
      expect(pathOf(app)).toBe(detailPath)
      expectSettled()
      expect(detailIds().slice(before)).toContain(orderId)
      expect(screen.getByText(`주문 번호 ${orderId}`)).toBeTruthy()
      expect(screen.getByText('결제 완료')).toBeTruthy()
      expect(button('주문 취소')).toBeTruthy()
      expect(link('주문 내역').getAttribute('href')).toBe('/orders')
    }
    const reload = async () => {
      app = await refresh(app)
    }

    await expectPaidInList(() => click(link('주문 내역')))
    await expectPaidInDetail(() => click(orderLink()))
    await expectPaidInList(() => go(app.router, -1))
    await go(app.router, -1)
    expectSucceeded(app)
    await expectPaidInList(() => go(app.router, 1))
    await expectPaidInDetail(() => go(app.router, 1))

    await expectPaidInDetail(reload)
    await expectPaidInList(() => click(link('주문 내역')))
    await expectPaidInList(reload)
    expect(approveRequests()).toHaveLength(1)
  })

  it('결제 전에 빈 주문 내역을 봤어도 결제 결과를 받은 뒤 주문 내역으로 가면 다시 조회해 그 주문이 보인다', async () => {
    let app = renderApp('/orders', DETAIL_PATH)
    await advance(0)
    await go(app.router, -1)
    expect(screen.getByText('주문 내역이 없습니다')).toBeTruthy()
    await go(app.router, 1)
    await click(button('주문하기'))
    await click(button('결제하기'))
    app = await payInCheckout(app)
    expectSucceeded(app)

    await click(link('주문 내역'))

    expectOrderList(app)
    expect(screen.queryByText('주문 내역이 없습니다')).toBeNull()
    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()
  })

  it('확인 중이던 주문이 결제 완료로 바뀐 뒤 목록과 주문 상세를 다시 열면 바뀐 구분과 주문 취소가 보인다', async () => {
    let app = await openCheckout()
    app = await payInCheckout(app, 'PENDING_THEN_SUCCEEDED')
    await click(link('주문 내역'))
    expect(pathOf(app)).toBe('/orders')
    expect(document.querySelector('.animate-spin')).toBeNull()
    expect(screen.getByText('확인 중')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '주문 취소' })).toBeNull()

    await click(screen.getByText('오버핏 코튼 티셔츠').closest('a') as HTMLElement)
    expect(screen.getByText('확인 중')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '주문 취소' })).toBeNull()

    await advance(10_000)
    app = await refresh(app)
    expectSettled()
    expect(screen.getByText('결제 완료')).toBeTruthy()
    expect(button('주문 취소')).toBeTruthy()

    await click(link('주문 내역'))
    expectOrderList(app)
    expect(screen.getByText('결제 완료')).toBeTruthy()
  })

  it('주문 상세의 주소는 결제 화면과 결제 결과 화면의 주소와 겹치지 않는다', async () => {
    renderApp('/orders/1/payment')
    await advance(0)
    expect(screen.getByRole('heading', { name: '결제' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '주문 상세' })).toBeNull()
  })

  it('로그인하지 않고 주문 상세 주소를 열면 주문 상세를 보이지 않는다', async () => {
    signOut()
    const app = renderApp(FIRST_ORDER_PATH)
    await advance(0)

    expect(pathOf(app)).toBe('/login')
    expect(screen.queryByRole('heading', { name: '주문 상세' })).toBeNull()
  })
})

describe('주문 내역이나 주문 상세를 보다가 로그인이 끝남', () => {
  const BUYER = 'buyer@example.com'
  const UNAUTHORIZED = orderErrorAnswer('UNAUTHORIZED')
  /** 재발급의 거부를 두 번 더 확인할 때까지 */
  const UNTIL_REJECTED = 2_000

  const rejectReissue = () =>
    handleWith('/auth/reissue', async () => ({
      status: 401,
      body: { code: 'REFRESH_TOKEN_REJECTED', message: '요청 실패', data: null },
    }))

  it('조회의 재발급이 거부되면 로그인 화면이 보이고, 같은 회원으로 로그인하면 보던 주소로 돌아와 다시 조회한 목록이 보인다', async () => {
    const app = renderApp('/')
    await advance(0)
    rejectReissue()
    answerWith(GET_ORDER_HISTORY, UNAUTHORIZED)
    answerOrderHistory(historyEntryOf(5))
    await act(async () => {
      await app.router.navigate('/orders?from=menu')
    })
    await advance(UNTIL_REJECTED)
    expect(pathOf(app)).toBe('/login')

    await logIn(BUYER)

    expect(app.router.state.location).toMatchObject({ pathname: '/orders', search: '?from=menu' })
    expectSettled()
    expect(screen.getByText('상품 5')).toBeTruthy()
    expect(historyQueries()).toEqual(['', ''])
  })

  it('더 보기의 재발급이 거부돼 다시 로그인하면 이어 볼 위치 없이 처음부터 조회하고, 앞서 받은 주문이 이어 붙지 않는다', async () => {
    answerWith(
      GET_ORDER_HISTORY,
      orderHistoryAnswer({ orders: [historyEntryOf(30), historyEntryOf(29)], nextCursor: 29 }),
      UNAUTHORIZED,
      orderHistoryAnswer({ orders: [historyEntryOf(31), historyEntryOf(30)], nextCursor: 30 }),
    )
    const app = renderApp('/orders')
    await advance(0)
    rejectReissue()
    await click(button('더 보기'))
    await advance(UNTIL_REJECTED)
    expect(pathOf(app)).toBe('/login')
    expect(screen.queryByText('상품 30')).toBeNull()

    await logIn(BUYER)

    expect(pathOf(app)).toBe('/orders')
    expectSettled()
    expect(screen.getAllByText(/^상품 \d+$/).map((name) => name.textContent)).toEqual(['상품 31', '상품 30'])
    expect(historyQueries()).toEqual(['', 'cursor=29', ''])
  })

  it('주문 상세 조회의 재발급이 거부되면 로그인 화면이 보이고, 같은 회원으로 로그인하면 보던 주소로 돌아와 다시 조회한 주문이 보인다', async () => {
    const app = renderApp('/')
    await advance(0)
    rejectReissue()
    answerWith(GET_ORDER_DETAIL, UNAUTHORIZED)
    answerOrderDetail(historyDetailOf(5))
    await act(async () => {
      await app.router.navigate('/orders/5?from=list')
    })
    await advance(UNTIL_REJECTED)
    expect(pathOf(app)).toBe('/login')

    await logIn(BUYER)

    expect(app.router.state.location).toMatchObject({ pathname: '/orders/5', search: '?from=list' })
    expectSettled()
    expect(screen.getByText('주문 번호 5')).toBeTruthy()
    expect(detailIds()).toEqual([5, 5])
  })

  it.each([
    ['목록', '/orders'],
    ['주문 상세', '/orders/5'],
  ])(
    '%s에서 누른 취소의 재발급이 거부되면 로그인 화면으로 가고, 같은 회원으로 로그인하면 보던 화면으로 돌아와 다시 눌러야 앞서 쓴 취소 멱등 키로 나간다',
    async (_, path) => {
      answerOrderHistory(historyEntryOf(5))
      answerOrderDetail(historyDetailOf(5))
      const app = renderApp(path)
      await advance(0)
      rejectReissue()
      answerWith(CANCEL_ORDER, UNAUTHORIZED)
      await click(button('주문 취소'))
      await click(button('취소하기'))
      await advance(UNTIL_REJECTED)
      expect(pathOf(app)).toBe('/login')

      await logIn(BUYER)
      await advance(60_000)

      expect(pathOf(app)).toBe(path)
      expectSettled()
      expect(cancelRequests()).toHaveLength(1)

      answerWith(
        CANCEL_ORDER,
        canceledOrderAnswer({
          orderId: 5,
          status: 'CANCELED',
          refundStatus: 'PENDING',
          refundedAmount: 58000,
          remainingAmount: 0,
        }),
      )
      await click(button('주문 취소'))
      await click(button('취소하기'))

      expect(pathOf(app)).toBe('/orders/5/cancel-result')
      const [firstKey, secondKey] = cancelKeys()
      expect(secondKey).toBe(firstKey)
    },
  )
})

describe('취소 결과 화면의 주소', () => {
  const RESULT_PATH_OF_THIRD = '/orders/3/cancel-result'

  beforeEach(() => {
    answerOrderDetail(historyDetailOf(3, { cancelRefund: { amount: 69000, status: 'SUCCEEDED' } }))
  })

  it('주소를 열면 주문 상세가 아니라 취소 결과 화면이 보인다', async () => {
    renderApp(RESULT_PATH_OF_THIRD)
    await advance(0)

    expect(screen.getByRole('heading', { name: '취소 결과' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '주문 상세' })).toBeNull()
    expect(screen.getByText('69,000원')).toBeTruthy()
    expect(screen.getByText('환불 완료')).toBeTruthy()
  })

  it('로그인하지 않고 주소를 열면 로그인 화면으로 간다', async () => {
    signOut()
    const app = renderApp(RESULT_PATH_OF_THIRD)
    await advance(0)

    expect(pathOf(app)).toBe('/login')
    expect(screen.queryByRole('heading', { name: '취소 결과' })).toBeNull()
  })

  it.each([
    ['조회한 값을 보이던', null],
    [
      '취소 응답으로 열린',
      {
        visitId: '3f0c1c52-6f0e-4b0a-9d6e-0f5b1f1c2a34',
        result: { orderId: 3, status: 'CANCELED', refundStatus: 'SUCCEEDED', refundedAmount: 69000, remainingAmount: 0 },
      },
    ],
  ])(
    '%s 화면에서 로그아웃하고 다른 회원으로 로그인해 그 주소를 열면 앞 회원의 환불 없이 주문을 찾을 수 없다고 보인다',
    async (_, state) => {
      const app = renderApp({ pathname: RESULT_PATH_OF_THIRD, state })
      await advance(0)
      expect(screen.getByText('69,000원')).toBeTruthy()

      await click(button('로그아웃'))
      expect(pathOf(app)).toBe('/login')
      expect(screen.queryByText('69,000원')).toBeNull()
      answerWith('/auth/login', loginAnswer('other@example.com'))
      fireEvent.change(screen.getByLabelText('이메일'), { target: { value: 'other@example.com' } })
      fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'password' } })
      await click(button('로그인'))
      await act(async () => {
        await app.router.navigate(RESULT_PATH_OF_THIRD)
      })
      expect(screen.queryByText('69,000원')).toBeNull()
      await advance(0)

      expect(pathOf(app)).toBe(RESULT_PATH_OF_THIRD)
      expect(screen.getByText('주문을 찾을 수 없습니다.')).toBeTruthy()
      expect(screen.queryByText('69,000원')).toBeNull()
      expect(screen.queryByText('환불 완료')).toBeNull()
    },
  )
})

describe('확정되지 않는 확인 중의 결제 결과 화면 오가기', () => {
  const HOUR = 60 * 60 * 1000
  const PENDING_DETAIL = '확인이 끝나면 이 화면이 바뀝니다.'

  const noSpinner = () => expect(document.querySelector('.animate-spin')).toBeNull()

  const expectPending = (app: Rendered) => {
    expect(pathOf(app)).toMatch(RESULT_PATH)
    noSpinner()
    expect(screen.getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()
    expect(screen.getByText(PENDING_DETAIL)).toBeTruthy()
    expect(link('주문 내역').getAttribute('href')).toBe('/orders')
  }

  const expectOrderListWithPending = (app: Rendered) => {
    expect(pathOf(app)).toBe('/orders')
    noSpinner()
    expect(screen.getByRole('heading', { name: '주문 내역' })).toBeTruthy()
    expect(screen.getAllByText('확인 중').length).toBeGreaterThan(0)
  }

  /** 결제 결과 보기가 이 결제의 결과 화면을 가리키고, 새로 하기와 결제하기는 없다. */
  const expectPendingOrderNotice = (app: Rendered, resultPath: string) => {
    expect(pathOf(app)).toBe(SHEET_PATH)
    noSpinner()
    expect(screen.getByText('결제 결과를 확인하고 있는 주문이 있습니다.')).toBeTruthy()
    expect(link('결제 결과 보기').getAttribute('href')).toBe(resultPath)
    expect(screen.queryByRole('button', { name: '새로 하기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '결제하기' })).toBeNull()
  }

  /** 주문서에서 결제하고, 결제사가 결과를 확정하지 않는다. */
  async function payUnsettled() {
    let app = await openCheckout()
    app = await payInCheckout(app, 'PENDING')
    expectPending(app)
    return { app, resultPath: pathOf(app) }
  }

  it('결제가 확정되지 않으면 1시간이 넘게 지나도 확인 중을 보인 채 3초 간격으로 조회하고, 주문 내역과 주문서의 결제 결과 보기로 나갈 수 있다', async () => {
    const { app, resultPath } = await payUnsettled()
    const paymentNumber = resultPath.split('/').at(-1)

    await advance(HOUR + 60_000)
    expectPending(app)
    const calls = paymentRequests().length
    expect(calls).toBeGreaterThan(HOUR / 3_000)

    await advance(3_000)
    expect(paymentRequests()).toHaveLength(calls + 1)
    expect(queriedNumbers().at(-1)).toBe(paymentNumber)
    expectPending(app)

    await click(link('주문 내역'))
    expectOrderListWithPending(app)

    await act(async () => {
      await app.router.navigate(DETAIL_PATH)
    })
    await advance(0)
    await click(button('주문하기'))
    expectPendingOrderNotice(app, resultPath)

    await click(link('결제 결과 보기'))
    expectPending(app)
    expect(approveRequests()).toHaveLength(1)
  })

  it('뒤로 가기·앞으로 가기·새로고침, 주문 내역에 갔다 돌아오기 뒤에도 로딩이 끝나 확인 중과 주문 내역 링크가 보이고 승인 요청이 다시 나가지 않으며, 뒤로 가기를 거듭 누르면 결제 화면 밖으로 나간다', async () => {
    const paid = await payUnsettled()
    const { resultPath } = paid
    let { app } = paid

    await click(link('주문 내역'))
    expectOrderListWithPending(app)

    await go(app.router, -1)
    expect(pathOf(app)).toBe(resultPath)
    expectPending(app)

    await go(app.router, -1)
    expectPendingOrderNotice(app, resultPath)

    await go(app.router, -1)
    expectProductDetail(app)

    await go(app.router, 1)
    expectPendingOrderNotice(app, resultPath)

    await go(app.router, 1)
    expectPending(app)

    app = await refresh(app)
    expectPending(app)
    expect(approveRequests()).toHaveLength(1)
  })
})

describe('장바구니 오가기', () => {
  const BUYER = 'buyer@example.com'
  const OTHER_BUYER = 'other@example.com'

  const cartLink = () => screen.getByRole('link', { name: /^장바구니(,|$)/ })
  const cartLabel = () => cartLink().getAttribute('aria-label')

  beforeEach(() => {
    fillCart(BUYER, [
      { productId: 1, quantity: 2 },
      { productId: 3, quantity: 1 },
    ])
  })

  it('로그인하지 않고 헤더의 장바구니를 누르면 로그인 화면으로 가고, 로그인하면 장바구니와 헤더의 수가 보인다', async () => {
    signOut()
    const app = renderApp('/')
    await advance(0)
    expect(cartLabel()).toBe('장바구니')

    await click(cartLink())
    expect(pathOf(app)).toBe('/login')
    await logIn(BUYER)

    expect(pathOf(app)).toBe('/cart')
    expect(cartLabel()).toBe('장바구니, 상품 2개')
    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()
  })

  it('로그인하지 않고 장바구니 주소를 열면 장바구니를 보이지 않는다', async () => {
    signOut()
    const app = renderApp('/cart')
    await advance(0)

    expect(pathOf(app)).toBe('/login')
    expect(screen.queryByRole('heading', { name: '장바구니' })).toBeNull()
  })

  it('로그아웃하고 다른 회원으로 로그인하면 앞 회원의 장바구니와 수가 보이지 않는다', async () => {
    const app = renderApp('/cart')
    await advance(0)
    expect(cartLabel()).toBe('장바구니, 상품 2개')

    await click(button('로그아웃'))
    expect(pathOf(app)).toBe('/login')
    await logIn(OTHER_BUYER)
    expect(cartLabel()).toBe('장바구니, 상품 0개')

    await click(cartLink())
    expect(pathOf(app)).toBe('/cart')
    expect(screen.getByText('장바구니가 비어 있습니다')).toBeTruthy()
    expect(screen.queryByText('오버핏 코튼 티셔츠')).toBeNull()
  })

  describe('장바구니를 보는 동안 로그인이 끝남', () => {
    /** 다음 `path` 요청이 로그인 필요 응답을 받고, 이어 보낸 재발급은 모두 거부된다. */
    const endLoginOn = (path: Path) => {
      answerWith(path, cartErrorAnswer('UNAUTHORIZED'))
      const rejected = { status: 401, body: { code: 'REFRESH_TOKEN_REJECTED' } }
      answerWith('/auth/reissue', rejected, rejected, rejected)
    }

    const returnToTab = async () => {
      act(() => {
        focusManager.setFocused(false)
        focusManager.setFocused(true)
      })
      await advance(0)
    }

    afterEach(() => focusManager.setFocused(undefined))

    const CASES: [string, Path, () => Promise<void>, () => number][] = [
      ['조회', GET_CART, returnToTab, () => 0],
      [
        '수량 변경',
        CHANGE_CART_ITEM_QUANTITY,
        () => click(button('오버핏 코튼 티셔츠 수량 늘리기')),
        () => sentQuantityChanges().length,
      ],
      ['삭제', REMOVE_CART_ITEMS, () => click(button('오버핏 코튼 티셔츠 삭제')), () => sentRemovals().length],
    ]

    it.each(CASES)(
      '%s의 재발급이 거부되면 로그인 화면이 열리고, 같은 회원으로 로그인하면 장바구니로 돌아오며 바꾸는 요청은 저절로 나가지 않는다',
      async (_, path, trigger, changeCount) => {
        const app = renderApp('/cart')
        await advance(0)
        endLoginOn(path)
        await trigger()
        await advance(2_000)
        expect(pathOf(app)).toBe('/login')
        const sentBeforeLogin = changeCount()

        await logIn(BUYER)
        await advance(60_000)

        expect(pathOf(app)).toBe('/cart')
        expect(cartLabel()).toBe('장바구니, 상품 2개')
        expect(button('오버핏 코튼 티셔츠 수량 늘리기').previousElementSibling?.textContent).toBe('2')
        expect(button('주문하기')).toHaveProperty('disabled', false)
        expect(screen.queryByRole('alert')).toBeNull()
        expect(changeCount()).toBe(sentBeforeLogin)
        expect(sentBeforeLogin).toBe(path === GET_CART ? 0 : 1)
      },
    )

    it('다른 회원으로 로그인하면 장바구니로 돌아오지 않고 앞 회원의 수도 보이지 않는다', async () => {
      const app = renderApp('/cart')
      await advance(0)
      endLoginOn(CHANGE_CART_ITEM_QUANTITY)
      await click(button('오버핏 코튼 티셔츠 수량 늘리기'))
      await advance(2_000)

      await logIn(OTHER_BUYER)

      expect(pathOf(app)).toBe('/')
      expect(cartLabel()).toBe('장바구니, 상품 0개')
    })

    it('장바구니를 헤더에서만 조회하는 상품 상세는 그대로 있다', async () => {
      const app = renderApp('/products/2')
      await advance(0)
      endLoginOn(GET_CART)
      await returnToTab()
      await advance(2_000)

      expect(pathOf(app)).toBe('/products/2')
      expect(cartLabel()).toBe('장바구니')
      expect(link('로그인')).toBeTruthy()
      expect(button('장바구니 담기')).toHaveProperty('disabled', false)
    })
  })

  it('수량을 바꾸고 하나를 푼 뒤 주문하면 고른 상품과 바뀐 수량, 화면의 합계로 주문서가 열리고 장바구니는 그대로다', async () => {
    const app = renderApp('/cart')
    await advance(0)
    await click(button('오버핏 코튼 티셔츠 수량 늘리기'))
    await click(screen.getByRole('checkbox', { name: '와이드 데님 팬츠 선택' }))
    expect(screen.getByText('합계').nextElementSibling?.textContent).toBe('87,000원')

    await click(button('주문하기'))

    expect(pathOf(app)).toBe(SHEET_PATH)
    expect(screen.getByText('29,000원 × 3')).toBeTruthy()
    expect(screen.getAllByText('87,000원').length).toBeGreaterThan(0)
    expect(screen.queryByText('와이드 데님 팬츠')).toBeNull()
    expect(cartLinesOf(BUYER)).toHaveLength(2)
  })

  it('상품 상세에서 담으면 장바구니 보기 링크로 담은 상품이 있는 장바구니가 열린다', async () => {
    const app = renderApp('/products/2')
    await advance(0)
    expect(cartLabel()).toBe('장바구니, 상품 2개')
    await click(button('장바구니 담기'))
    expect(screen.getByText('장바구니에 담았습니다.')).toBeTruthy()
    expect(cartLabel()).toBe('장바구니, 상품 3개')

    await click(link('장바구니 보기'))

    expect(pathOf(app)).toBe('/cart')
    expect(screen.getByText('울 블렌드 크루넥 니트')).toBeTruthy()
  })

  it('로그인하지 않고 담기를 누르면 로그인한 뒤 그 상품 상세로 돌아오고, 담기는 다시 눌러야 나간다', async () => {
    signOut()
    const app = renderApp('/products/2')
    await advance(0)

    await click(button('장바구니 담기'))
    expect(pathOf(app)).toBe('/login')
    await logIn(BUYER)

    expect(pathOf(app)).toBe('/products/2')
    expect(cartLabel()).toBe('장바구니, 상품 2개')
    expect(sentAdditions()).toHaveLength(0)

    await click(button('장바구니 담기'))
    expect(sentAdditions()).toEqual([{ productId: 2, quantity: 1 }])
  })

  it('담기의 응답을 받지 못하면 다시 조회한 장바구니가 보이고, 다시 누르기 전에는 담기가 다시 나가지 않는다', async () => {
    const warn = vi.spyOn(toast, 'warning').mockReturnValue('')
    let app = renderApp('/products/2')
    await advance(0)
    // 서버는 담았지만 응답이 끊겼다.
    answerWith(ADD_CART_ITEM, async (request) => {
      await cartInServer(request)
      return disconnect(request)
    })
    await click(button('수량 늘리기'))

    await click(button('장바구니 담기'))
    expect(pathOf(app)).toBe('/cart')
    expect(button('울 블렌드 크루넥 니트 수량 늘리기').previousElementSibling?.textContent).toBe('2')
    expect(warn).toHaveBeenCalledExactlyOnceWith('담았는지 확인하지 못했습니다. 장바구니를 확인해 주세요.')

    app = await refresh(app)
    await advance(60_000)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(sentAdditions()).toHaveLength(1)

    await act(async () => {
      await app.router.navigate('/products/2')
    })
    await advance(0)
    await click(button('장바구니 담기'))
    expect(sentAdditions()).toHaveLength(2)
  })

  it('장바구니 조회가 계속 실패해도 상품 상세와 주문 내역을 쓸 수 있고, 담으면 응답의 수가 보인다', async () => {
    handleWith(GET_CART, disconnect)
    answerOrderHistory(historyEntryOf(1))
    const app = renderApp('/orders')
    await advance(9_000)
    expect(cartLabel()).toBe('장바구니')
    expect(screen.getByRole('heading', { name: '주문 내역' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: '주문 취소' }).length).toBeGreaterThan(0)

    await act(async () => {
      await app.router.navigate('/products/2')
    })
    await advance(9_000)
    expect(cartLabel()).toBe('장바구니')
    await click(button('장바구니 담기'))
    expect(screen.getByText('장바구니에 담았습니다.')).toBeTruthy()
    expect(cartLabel()).toBe('장바구니, 상품 3개')

    await advance(9_000)
    expect(cartLabel()).toBe('장바구니, 상품 3개')
    await click(button('주문하기'))
    expect(pathOf(app)).toBe(SHEET_PATH)
  })

  it('셔츠 2개와 바지 1개를 고르면 두 줄 금액을 더한 합계가 보이고, 주문하면 고르지 않은 상품 없이 그 수량과 합계로 주문서가 열리고 주문 생성에 장바구니에서 온 주문이라고 실린다', async () => {
    fillCart(BUYER, [
      { productId: 1, quantity: 2 },
      { productId: 2, quantity: 1 },
      { productId: 3, quantity: 1 },
    ])
    const app = renderApp('/cart')
    await advance(0)
    await click(screen.getByRole('checkbox', { name: '울 블렌드 크루넥 니트 선택' }))
    expect(screen.getByText('합계').nextElementSibling?.textContent).toBe('137,000원')

    await click(button('주문하기'))

    expect(pathOf(app)).toBe(SHEET_PATH)
    expect(screen.getByText('29,000원 × 2')).toBeTruthy()
    expect(screen.getByText('79,000원 × 1')).toBeTruthy()
    expect(screen.getByText('합계').nextElementSibling?.textContent).toBe('137,000원')
    expect(screen.queryByText('울 블렌드 크루넥 니트')).toBeNull()

    await click(button('결제하기'))
    expect(createRequests().map(({ body }) => body)).toEqual([
      {
        items: [
          { productId: 3, quantity: 1 },
          { productId: 1, quantity: 2 },
        ],
        expectedAmount: 137000,
        orderSource: 'CART',
      },
    ])
  })

  describe('주문과 결제', () => {
    const SHIRT = '오버핏 코튼 티셔츠'
    const KNIT = '울 블렌드 크루넥 니트'
    const PANTS = '와이드 데님 팬츠'
    const PAYMENT_PATH = /^\/orders\/\d+\/payment$/

    type Source = 'CART' | 'DIRECT'

    const shownLines = () =>
      screen
        .queryAllByRole('button', { name: / 수량 늘리기$/ })
        .map((plus) => [
          plus.getAttribute('aria-label')!.replace(/ 수량 늘리기$/, ''),
          Number(plus.previousElementSibling?.textContent),
        ])

    /** 받은 순서대로 상품과 수량이 보이고 주문할 수 있다. */
    const expectCart = (app: Rendered, lines: [string, number][]) => {
      expect(pathOf(app)).toBe('/cart')
      expectSettled()
      expect(shownLines()).toEqual(lines)
      expect(button('주문하기')).toHaveProperty('disabled', false)
    }

    const expectSheet = (app: Rendered) => {
      expect(pathOf(app)).toBe(SHEET_PATH)
      expectSettled()
      expect(screen.getByText('29,000원 × 2')).toBeTruthy()
      expect(button('결제하기')).toBeTruthy()
    }

    const expectPaymentPage = (app: Rendered) => {
      expect(pathOf(app)).toMatch(PAYMENT_PATH)
      expectSettled()
      expect(button('결제하기')).toBeTruthy()
    }

    const expectOrders = (app: Rendered) => {
      expect(pathOf(app)).toBe('/orders')
      expectSettled()
      expect(screen.getAllByRole('button', { name: '주문 취소' }).length).toBeGreaterThan(0)
    }

    /** 살 수 있는 상품 가운데 바지만 풀고 주문서를 연다. */
    const orderWithoutPants = async () => {
      await click(screen.getByRole('checkbox', { name: `${PANTS} 선택` }))
      await click(button('주문하기'))
    }

    /** 장바구니와 상품 상세 어느 쪽에서 열어도 셔츠 2개인 주문서다. */
    async function openSheet(source: Source) {
      const app = renderApp(source === 'CART' ? '/cart' : DETAIL_PATH)
      await advance(0)
      if (source === 'CART') {
        await orderWithoutPants()
      } else {
        await click(button('수량 늘리기'))
        await click(button('주문하기'))
      }
      expectSheet(app)
      return app
    }

    /** 결제창을 닫고 주문서를 다시 열어 이어서 하기로 결제 화면에 간다. */
    async function continueOrder(app: Rendered) {
      await click(button('결제하기'))
      await closeCheckout()
      await go(app.router, -1)
      await go(app.router, 1)
      expectUnpaidOrderNotice(app)
      await click(link('이어서 하기'))
      expectPaymentPage(app)
    }

    /** 완료된 주문의 상품을 서버가 장바구니에서 빼는 것을 대신한다. 바지만 풀고 주문했으므로 셔츠와 담겨 있으면 니트까지 뺀다. */
    const removeOrderedFromCart = () => removeFromCart(BUYER, [1, 2])

    const completeCartOrder: Handler = async (request) => {
      removeOrderedFromCart()
      return approveInServer(request)
    }

    const pay = async (app: Rendered, source: Source) => {
      if (source === 'CART') answerWith(APPROVE_PAYMENT, completeCartOrder)
      await click(button('결제하기'))
      const next = await payInCheckout(app)
      expectSucceeded(next)
      return next
    }

    /** 장바구니에서 연 주문의 승인 요청을 돌려준 함수를 부를 때까지 처리하지 않는다. */
    function holdApproval() {
      let release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      answerWith(APPROVE_PAYMENT, async (request) => {
        await held
        return completeCartOrder(request)
      })
      return async () => {
        await act(async () => {
          release()
        })
        await advance(0)
      }
    }

    const REOPENINGS: [string, (app: Rendered) => Promise<Rendered>][] = [
      ['주문서에서 바로', async (app) => app],
      ['주문서를 새로고침한 뒤', refresh],
      [
        '다른 화면에서 뒤로 가기로 주문서에 돌아와',
        async (app) => {
          await click(link('주문내역'))
          expect(pathOf(app)).toBe('/orders')
          await go(app.router, -1)
          expectSheet(app)
          return app
        },
      ],
      [
        '이어서 하기로',
        async (app) => {
          await continueOrder(app)
          return app
        },
      ],
    ]

    it.each(REOPENINGS)('장바구니에서 연 주문서를 %s 결제하면 주문한 상품만 장바구니에서 빠진다', async (_, reopen) => {
      let app = await reopen(await openSheet('CART'))
      expect(cartLabel()).toBe('장바구니, 상품 2개')

      app = await pay(app, 'CART')

      expect(cartLabel()).toBe('장바구니, 상품 1개')
      await click(cartLink())
      expectCart(app, [[PANTS, 1]])
    })

    it.each(REOPENINGS)('상품 상세에서 연 주문서를 %s 결제하면 장바구니는 수량까지 그대로다', async (_, reopen) => {
      let app = await reopen(await openSheet('DIRECT'))

      app = await pay(app, 'DIRECT')

      expect(cartLabel()).toBe('장바구니, 상품 2개')
      await click(cartLink())
      expectCart(app, [
        [PANTS, 1],
        [SHIRT, 2],
      ])
    })

    it.each([
      { source: 'CART' as const, result: '주문한 상품만 빠진다', left: [[PANTS, 1]] as [string, number][] },
      {
        source: 'DIRECT' as const,
        result: '장바구니가 그대로다',
        left: [
          [PANTS, 1],
          [SHIRT, 2],
        ] as [string, number][],
      },
    ])(
      '결제 화면에서 결제할 수 없게 된 $source 주문을 다시 주문하면 주문서의 주문 경로가 앞 주문과 같고, 결제하면 $result',
      async ({ source, left }) => {
        let app = await openSheet(source)
        await continueOrder(app)
        await advance(PAST_DEADLINE)
        await click(button('결제하기'))
        expect(pathOf(app)).toMatch(PAYMENT_PATH)
        expect(cartLabel()).toBe('장바구니, 상품 2개')

        await click(link('다시 주문하기'))
        expectSheet(app)
        expect(app.router.state.location.state).toEqual({
          items: [{ productId: 1, quantity: 2 }],
          orderSource: source,
          memberId: memberIdOf(BUYER),
        })
        app = await pay(app, source)

        await click(cartLink())
        expectCart(app, left)
      },
    )

    it('결제로 수가 줄어든 뒤 로그아웃했다가 같은 회원으로 로그인하면 조회를 기다리는 동안에도 결제 전의 수가 보이지 않는다', async () => {
      let app = renderApp('/products/2')
      await advance(0)
      await click(button('장바구니 담기'))
      expect(cartLabel()).toBe('장바구니, 상품 3개')
      await click(link('장바구니 보기'))
      await orderWithoutPants()
      app = await pay(app, 'CART')
      expect(cartLabel()).toBe('장바구니, 상품 1개')

      await click(button('로그아웃'))
      expect(pathOf(app)).toBe('/login')
      let release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      handleWith(GET_CART, async (request) => {
        await held
        return cartInServer(request)
      })
      await logIn(BUYER)
      expect(cartLabel()).toBe('장바구니')

      await act(async () => {
        release()
      })
      await advance(0)
      expect(cartLabel()).toBe('장바구니, 상품 1개')
    })

    it('승인 요청의 답으로 완료되면 장바구니를 한 번만 다시 조회해 헤더의 수가 바뀐다', async () => {
      const app = await openSheet('CART')
      await click(button('결제하기'))
      const release = holdApproval()
      await payInCheckout(app)
      expect(cartLabel()).toBe('장바구니, 상품 2개')
      const requests = cartRequests().length

      await release()
      expect(screen.getByText('주문이 완료되었습니다.')).toBeTruthy()
      expect(cartLabel()).toBe('장바구니, 상품 1개')

      await advance(60_000)
      expect(cartRequests()).toHaveLength(requests + 1)
    })

    it('확인 중이던 결제가 조회로 완료되면 장바구니를 한 번만 다시 조회해 그 화면의 헤더의 수가 바뀐다', async () => {
      let app = await openSheet('CART')
      await click(button('결제하기'))
      app = await payInCheckout(app, 'PENDING_THEN_SUCCEEDED')
      await advance(6_000)
      expect(screen.getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()
      expect(cartLabel()).toBe('장바구니, 상품 2개')
      const requests = cartRequests().length

      removeOrderedFromCart()
      await advance(9_000)
      expectSucceeded(app)
      expect(cartLabel()).toBe('장바구니, 상품 1개')

      await advance(60_000)
      expect(cartRequests()).toHaveLength(requests + 1)
    })

    it('완료를 본 뒤 받은 수가 그대로여도 장바구니 조회를 되풀이하지 않고, 장바구니에서 빼거나 수량을 바꾸는 요청을 보내지 않는다', async () => {
      const app = await openSheet('CART')
      await click(button('결제하기'))
      expectSucceeded(await payInCheckout(app))
      const requests = cartRequests().length
      await advance(60_000)

      expect(cartRequests()).toHaveLength(requests)
      expect(sentRemovals()).toHaveLength(0)
      expect(sentQuantityChanges()).toHaveLength(0)
      expect(sentAdditions()).toHaveLength(0)
      expect(cartLabel()).toBe('장바구니, 상품 2개')
    })

    it('이미 완료된 결제의 결과 화면을 새로고침하면 화면을 열 때의 조회 말고 한 번만 더 장바구니를 조회한다', async () => {
      let app = await openSheet('CART')
      app = await pay(app, 'CART')
      const requests = cartRequests().length

      app = await refresh(app)
      await advance(60_000)

      expectSucceeded(app)
      expect(cartRequests()).toHaveLength(requests + 2)
      expect(cartLabel()).toBe('장바구니, 상품 1개')
    })

    it('결제 결과 화면을 열 때의 장바구니 조회가 끝나기 전에 완료되면 그 답을 기다리지 않고 다시 조회하며, 늦게 온 그 답이 헤더의 수를 덮지 않는다', async () => {
      let app = await openSheet('CART')
      await click(button('결제하기'))
      app = await payInCheckout(app, 'PENDING_THEN_SUCCEEDED')
      const beforePayment = cartAnswer(cartOf(BUYER))
      const release = holdNext(GET_CART)
      app = await refresh(app)
      expect(cartLabel()).toBe('장바구니')

      removeOrderedFromCart()
      await advance(15_000)
      expectSucceeded(app)
      expect(cartLabel()).toBe('장바구니, 상품 1개')

      await act(async () => {
        release(beforePayment)
      })
      await advance(0)
      expect(cartLabel()).toBe('장바구니, 상품 1개')
    })

    it('결제 결과 화면을 떠난 뒤 승인 요청의 답이나 확인 중이던 결제가 완료돼도 장바구니를 다시 조회하지 않는다', async () => {
      let app = await openSheet('CART')
      await click(button('결제하기'))
      const release = holdApproval()
      app = await payInCheckout(app)
      await click(cartLink())
      expect(pathOf(app)).toBe('/cart')
      let requests = cartRequests().length
      await release()
      await advance(60_000)
      expect(cartRequests()).toHaveLength(requests)

      app = await refresh(app)
      expectCart(app, [[PANTS, 1]])
      await click(button('주문하기'))
      await click(button('결제하기'))
      app = await payInCheckout(app, 'PENDING_THEN_SUCCEEDED')
      await click(cartLink())
      expectCart(app, [[PANTS, 1]])
      requests = cartRequests().length
      removeFromCart(BUYER, [3])
      await advance(60_000)
      expect(cartRequests()).toHaveLength(requests)

      await refresh(app)
      expect(screen.getByText('장바구니가 비어 있습니다')).toBeTruthy()
    })

    it('상품 상세부터 주문 내역까지 가며 뒤로 가기·앞으로 가기를 하면 화면마다 로딩이 끝나 할 수 있는 동작이나 링크가 보이고, 결제 뒤 돌아온 장바구니는 새로 조회한 것이다', async () => {
      let app = renderApp('/products/2')
      const expectKnitDetail = () => {
        expect(pathOf(app)).toBe('/products/2')
        expectSettled()
        expect(button('장바구니 담기')).toHaveProperty('disabled', false)
        expect(button('주문하기')).toBeTruthy()
      }
      await advance(0)
      await click(button('장바구니 담기'))
      await click(link('장바구니 보기'))
      const beforePayment: [string, number][] = [
        [KNIT, 1],
        [PANTS, 1],
        [SHIRT, 2],
      ]
      expectCart(app, beforePayment)

      await go(app.router, -1)
      expectKnitDetail()
      await go(app.router, 1)
      expectCart(app, beforePayment)

      await orderWithoutPants()
      expectSheet(app)
      await go(app.router, -1)
      expectCart(app, beforePayment)
      await go(app.router, 1)
      expectSheet(app)

      await click(button('결제하기'))
      expect(checkout()).toBeTruthy()
      await go(app.router, -1)
      expectSettled()
      expect(pathOf(app)).toBe('/cart')
      expect(checkout()).toBeNull()
      await go(app.router, 1)
      expectUnpaidOrderNotice(app)
      await click(link('이어서 하기'))
      expectPaymentPage(app)
      app = await pay(app, 'CART')

      await click(link('주문 내역'))
      expectOrders(app)
      await go(app.router, -1)
      expectSucceeded(app)
      await go(app.router, -1)
      expect(pathOf(app)).toMatch(PAYMENT_PATH)
      expectSettled()
      expect(screen.getByText('결제할 수 있는 주문이 없습니다.')).toBeTruthy()
      expect(link('주문 내역')).toBeTruthy()
      await go(app.router, -1)
      expectSheet(app)
      await go(app.router, -1)
      expectCart(app, [[PANTS, 1]])
      await go(app.router, -1)
      expectKnitDetail()

      await go(app.router, 1)
      expectCart(app, [[PANTS, 1]])
      await go(app.router, 1)
      expectSheet(app)
      await go(app.router, 2)
      expectSucceeded(app)
      await go(app.router, 1)
      expectOrders(app)
      expect(approveRequests()).toHaveLength(1)
    })

    it('상품 상세부터 주문 내역까지 화면마다 새로고침해도 로딩이 끝나 이어서 주문하고 결제할 수 있다', async () => {
      let app = renderApp('/products/2')
      await advance(0)
      app = await refresh(app)
      await click(button('장바구니 담기'))
      await click(link('장바구니 보기'))

      app = await refresh(app)
      expectCart(app, [
        [KNIT, 1],
        [PANTS, 1],
        [SHIRT, 2],
      ])
      await orderWithoutPants()

      app = await refresh(app)
      expectSheet(app)
      await click(button('결제하기'))
      expect(checkout()).toBeTruthy()

      app = await refresh(app)
      expectUnpaidOrderNotice(app)
      await click(link('이어서 하기'))

      app = await refresh(app)
      expectPaymentPage(app)
      app = await pay(app, 'CART')

      app = await refresh(app)
      expectSucceeded(app)
      await click(link('주문 내역'))

      app = await refresh(app)
      expectOrders(app)
      await click(cartLink())
      expectCart(app, [[PANTS, 1]])
      expect(approveRequests()).toHaveLength(1)
    })

    const alertLinks = () => within(screen.getByRole('alert')).getAllByRole('link')

    it.each([
      { status: 'STOPPED', code: 'ORDER_PRODUCT_NOT_ORDERABLE', rejection: '살 수 없는 상품', reason: '판매 종료' },
      { status: 'SOLD_OUT', code: 'ORDER_OUT_OF_STOCK', rejection: '재고 부족', reason: '품절' },
    ])(
      '주문이 $rejection 때문에 거부되면 장바구니에서 연 주문서는 장바구니 링크를 보이고, 돌아간 장바구니에 그 상품이 $reason로 보인다',
      async ({ status, code, reason }) => {
        const app = await openSheet('CART')
        changeMockProduct(1, { status })
        answerWith(CREATE_ORDER, orderErrorAnswer(code))
        await click(button('결제하기'))
        expect(alertLinks().map((shown) => shown.textContent)).toEqual(['장바구니'])

        await click(alertLinks()[0])

        expectCart(app, [
          [PANTS, 1],
          [SHIRT, 2],
        ])
        expect(within(screen.getByText(SHIRT).closest('li')!).getByText(reason)).toBeTruthy()
        expect(screen.getByRole('checkbox', { name: `${SHIRT} 선택` })).toHaveProperty('disabled', true)
      },
    )

    it.each([
      ['STOPPED', 'ORDER_PRODUCT_NOT_ORDERABLE'],
      ['SOLD_OUT', 'ORDER_OUT_OF_STOCK'],
    ])(
      '상품 상세에서 연 주문서의 주문이 상품 상태 %s로 거부되면 상품 목록 링크를 보이고 누르면 상품 목록으로 간다',
      async (status, code) => {
        const app = await openSheet('DIRECT')
        changeMockProduct(1, { status })
        answerWith(CREATE_ORDER, orderErrorAnswer(code))
        await click(button('결제하기'))
        expect(alertLinks().map((shown) => shown.textContent)).toEqual(['상품 목록'])

        await click(alertLinks()[0])
        expect(pathOf(app)).toBe('/')
      },
    )
  })
})
