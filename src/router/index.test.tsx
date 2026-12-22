import { StrictMode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider, notifyManager } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter, type InitialEntry } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProduct } from '../hooks/useProducts'
import { addMockCartItem, fillMockCart, getMockCart, resetMockCarts } from '../mocks/cart'
import { resetMockOrders } from '../mocks/orders'
import { approveMockPayment, getMockPayment } from '../mocks/payments'
import { findMockProduct, resetMockProducts } from '../mocks/products'
import { createQueryClient } from '../queryClient'
import { useAuthStore } from '../store/authStore'
import { routes } from '.'

vi.mock('../hooks/useProducts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useProducts')>()
  return { ...actual, useProduct: vi.fn(actual.useProduct) }
})

// 승인 요청을 붙잡아 응답을 기다리는 동안 화면을 오갈 수 있게 한다.
vi.mock('../mocks/payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../mocks/payments')>()
  return {
    ...actual,
    approveMockPayment: vi.fn(actual.approveMockPayment),
    getMockPayment: vi.fn(actual.getMockPayment),
  }
})

vi.mock('../mocks/cart', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../mocks/cart')>()
  return {
    ...actual,
    getMockCart: vi.fn(actual.getMockCart),
    addMockCartItem: vi.fn(actual.addMockCartItem),
  }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const approve = vi.mocked(approveMockPayment)
const getPayment = vi.mocked(getMockPayment)
const getCart = vi.mocked(getMockCart)
const addItem = vi.mocked(addMockCartItem)

const SHEET_PATH = '/order-sheet'
const DETAIL_PATH = '/products/1'
const RESULT_PATH = /^\/orders\/\d+\/payments\/[^/]+$/

function renderApp(entry: InitialEntry) {
  const router = createMemoryRouter(routes, { initialEntries: [entry] })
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

/** 새로고침은 같은 주소와 방문 기록의 state로 새 cache에서 다시 그린다. mock은 테스트 안에서 그대로 남는다. */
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

const checkout = () => screen.queryByRole('dialog', { name: '결제창' })
const choose = (label: string) => click(within(checkout()!).getByRole('button', { name: label }))
const pathOf = ({ router }: Rendered) => router.state.location.pathname

/** 진행 표시가 하나도 없다. 버튼 안의 처리 중 표시도 센다. */
const expectSettled = () => {
  expect(document.querySelector('.animate-spin')).toBeNull()
  expect(screen.queryByText('결제 결과를 확인하고 있습니다.')).toBeNull()
}

const button = (name: string) => screen.getByRole('button', { name })
const link = (name: string) => screen.getByRole('link', { name })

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
async function openCheckout(deadline?: '1분') {
  const app = renderApp(DETAIL_PATH)
  await advance(0)
  await click(button('주문하기'))
  expectOrderSheet(app)
  if (deadline) {
    await act(() => {
      fireEvent.change(screen.getByLabelText('결제 기한'), { target: { value: 'ONE_MINUTE' } })
    })
  }
  await click(button('결제하기'))
  expect(checkout()).toBeTruthy()
  return app
}

beforeEach(() => {
  resetMockOrders()
  resetMockProducts()
  resetMockCarts()
  localStorage.clear()
  vi.useFakeTimers()
  useAuthStore.setState({ user: { email: 'buyer@example.com', role: 'USER' } })
})

afterEach(() => {
  vi.mocked(useProduct).mockReset()
  approve.mockReset()
  getPayment.mockReset()
  getCart.mockReset()
  addItem.mockReset()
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
    const actualApprove = approve.getMockImplementation()!
    approve.mockImplementationOnce(async (...args) => {
      await held
      return actualApprove(...args)
    })
    const app = await openCheckout()

    await choose('완료')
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
    expect(approve).toHaveBeenCalledTimes(1)
  })

  it('승인 요청의 응답을 기다리는 중에 새로고침하면 승인 요청을 다시 보내지 않고 로딩이 끝나 다시 보내기가 보인다', async () => {
    approve.mockImplementationOnce(() => new Promise(() => {}))
    let app = await openCheckout()
    await choose('완료')
    expect(screen.getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()

    app = await refresh(app)
    expectSettled()
    expect(screen.getByText('결제 결과를 아직 확인하지 못했습니다.')).toBeTruthy()
    expect(approve).toHaveBeenCalledTimes(1)

    await click(button('다시 보내기'))
    expectSucceeded(app)
  })

  it('결제 결과를 받은 뒤 뒤로 가기는 새로 주문할 주문서, 앞으로 가기·새로고침은 같은 결과를 보이고 승인 요청을 다시 보내지 않는다', async () => {
    let app = await openCheckout()
    await choose('완료')
    expectSucceeded(app)

    await go(app.router, -1)
    expectOrderSheet(app)

    await go(app.router, 1)
    expectSucceeded(app)

    app = await refresh(app)
    expectSucceeded(app)
    expect(approve).toHaveBeenCalledTimes(1)
  })

  it('결제창을 닫은 뒤 뒤로 가기·앞으로 가기·새로고침을 하면 로딩이 끝나고 결제하지 않은 주문을 이어서 하거나 새로 할 수 있다', async () => {
    let app = await openCheckout()
    await choose('닫기')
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

  it('결제 기한 1분이 지나 결제할 수 없게 된 뒤 뒤로 가기는 새로 주문할 주문서, 앞으로 가기·새로고침은 다시 주문하기를 보인다', async () => {
    let app = await openCheckout('1분')
    expect(findMockProduct(1)?.stockQuantity).toBe(49)

    await advance(61_000)
    await choose('완료')
    expect(pathOf(app)).toMatch(RESULT_PATH)
    expectSettled()
    expect(screen.getByText('이 주문은 더 결제할 수 없습니다. 상품을 다시 주문해 주세요.')).toBeTruthy()
    expect(link('다시 주문하기')).toBeTruthy()
    expect(findMockProduct(1)?.stockQuantity).toBe(50)

    await go(app.router, -1)
    expectOrderSheet(app)

    await go(app.router, 1)
    expect(pathOf(app)).toMatch(RESULT_PATH)
    expectSettled()
    expect(screen.getAllByRole('link', { name: '다시 주문하기' }).length).toBeGreaterThan(0)

    app = await refresh(app)
    expectSettled()
    expect(screen.getByText('이 결제는 끝났습니다.')).toBeTruthy()
    expect(screen.getByText('다시 결제할 수 있는 주문이 없습니다.')).toBeTruthy()

    await click(link('다시 주문하기'))
    expectOrderSheet(app)
  })

  it('결제 기한 60분이면 1분이 지나도 결제된다', async () => {
    const app = await openCheckout()

    await advance(61_000)
    await choose('완료')

    expectSucceeded(app)
  })
})

describe('주문 내역과 주문 상세 오가기', () => {
  /** 처음부터 있는 주문 가운데 가장 먼저 만든 결제 완료 주문이 1번이다. */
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
    const app = await openCheckout()
    await choose('완료')
    expectSucceeded(app)

    await click(link('주문 내역'))
    expectOrderList(app)

    await go(app.router, -1)
    expectSucceeded(app)
    expect(approve).toHaveBeenCalledTimes(1)
  })

  it('주문 상세의 주소는 결제 화면과 결제 결과 화면의 주소와 겹치지 않는다', async () => {
    renderApp('/orders/1/payment')
    await advance(0)
    expect(screen.getByRole('heading', { name: '결제' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '주문 상세' })).toBeNull()
  })

  it('로그인하지 않고 주문 상세 주소를 열면 주문 상세를 보이지 않는다', async () => {
    useAuthStore.setState({ user: null })
    const app = renderApp(FIRST_ORDER_PATH)
    await advance(0)

    expect(pathOf(app)).toBe('/login')
    expect(screen.queryByRole('heading', { name: '주문 상세' })).toBeNull()
  })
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

  /** 주문서에서 결제창을 열고 확인 중과 확정되지 않음을 골라 인증을 마친다. */
  async function payUnsettled() {
    const app = await openCheckout()
    await act(() => {
      fireEvent.change(screen.getByLabelText('확인 중을 고른 뒤의 결과'), { target: { value: 'UNSETTLED' } })
    })
    await choose('확인 중')
    expectPending(app)
    return { app, resultPath: pathOf(app) }
  }

  it('확인 중과 확정되지 않음을 골라 인증을 마치면 1시간이 넘게 지나도 확인 중을 보인 채 3초 간격으로 조회하고, 주문 내역과 주문서의 결제 결과 보기로 나갈 수 있다', async () => {
    const { app, resultPath } = await payUnsettled()
    const paymentNumber = resultPath.split('/').at(-1)

    await advance(HOUR + 60_000)
    expectPending(app)
    const calls = getPayment.mock.calls.length
    expect(calls).toBeGreaterThan(HOUR / 3_000)

    await advance(3_000)
    expect(getPayment).toHaveBeenCalledTimes(calls + 1)
    expect(getPayment).toHaveBeenLastCalledWith('buyer@example.com', paymentNumber)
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
    expect(approve).toHaveBeenCalledTimes(1)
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
    expect(approve).toHaveBeenCalledTimes(1)
  })
})

describe('장바구니 오가기', () => {
  const BUYER = 'buyer@example.com'
  const OTHER_BUYER = 'other@example.com'

  const cartLink = () => screen.getByRole('link', { name: /^장바구니(,|$)/ })
  const cartLabel = () => cartLink().getAttribute('aria-label')

  const logIn = async (email: string) => {
    fireEvent.change(screen.getByLabelText('이메일'), { target: { value: email } })
    fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'password' } })
    await click(button('로그인'))
  }

  beforeEach(() => {
    fillMockCart(BUYER, [
      { productId: 1, quantity: 2 },
      { productId: 3, quantity: 1 },
    ])
  })

  it('로그인하지 않고 헤더의 장바구니를 누르면 로그인 화면으로 가고, 로그인하면 장바구니와 헤더의 수가 보인다', async () => {
    useAuthStore.setState({ user: null })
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
    useAuthStore.setState({ user: null })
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
    expect((await getMockCart(BUYER)).itemCount).toBe(2)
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
    useAuthStore.setState({ user: null })
    const app = renderApp('/products/2')
    await advance(0)

    await click(button('장바구니 담기'))
    expect(pathOf(app)).toBe('/login')
    await logIn(BUYER)

    expect(pathOf(app)).toBe('/products/2')
    expect(cartLabel()).toBe('장바구니, 상품 2개')
    expect(addItem).not.toHaveBeenCalled()

    await click(button('장바구니 담기'))
    expect(addItem).toHaveBeenCalledExactlyOnceWith(BUYER, { productId: 2, quantity: 1 })
  })

  it('담기의 응답을 받지 못하면 다시 조회한 장바구니가 보이고, 다시 누르기 전에는 담기가 다시 나가지 않는다', async () => {
    const warn = vi.spyOn(toast, 'warning').mockReturnValue('')
    let app = renderApp('/products/2')
    await advance(0)
    // 서버는 담았지만 응답이 끊겼다.
    const actualAdd = addItem.getMockImplementation()!
    addItem.mockImplementationOnce(async (...args) => {
      await actualAdd(...args)
      throw new Error('응답을 받지 못했습니다')
    })
    await click(button('수량 늘리기'))

    await click(button('장바구니 담기'))
    expect(pathOf(app)).toBe('/cart')
    expect(button('울 블렌드 크루넥 니트 수량 늘리기').previousElementSibling?.textContent).toBe('2')
    expect(warn).toHaveBeenCalledExactlyOnceWith('담았는지 확인하지 못했습니다. 장바구니를 확인해 주세요.')

    app = await refresh(app)
    await advance(60_000)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(addItem).toHaveBeenCalledTimes(1)

    await act(async () => {
      await app.router.navigate('/products/2')
    })
    await advance(0)
    await click(button('장바구니 담기'))
    expect(addItem).toHaveBeenCalledTimes(2)
  })

  it('장바구니 조회가 계속 실패해도 상품 상세와 주문 내역을 쓸 수 있고, 담으면 응답의 수가 보인다', async () => {
    getCart.mockRejectedValue(new Error('응답을 받지 못했습니다'))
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
})
