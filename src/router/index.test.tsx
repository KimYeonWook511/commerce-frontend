import { StrictMode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClientProvider, notifyManager } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter, type InitialEntry } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProduct } from '../hooks/useProducts'
import { resetMockOrders } from '../mocks/orders'
import { approveMockPayment } from '../mocks/payments'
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
  return { ...actual, approveMockPayment: vi.fn(actual.approveMockPayment) }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const approve = vi.mocked(approveMockPayment)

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
  localStorage.clear()
  vi.useFakeTimers()
  useAuthStore.setState({ user: { email: 'buyer@example.com', role: 'USER' } })
})

afterEach(() => {
  vi.mocked(useProduct).mockReset()
  approve.mockReset()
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
