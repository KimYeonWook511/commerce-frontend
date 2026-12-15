import { act, fireEvent, screen } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockOrder } from '../../mocks/orders'
import { changeMockProduct, getMockProduct, getMockProducts, resetMockProducts } from '../../mocks/products'
import { createQueryClient } from '../../queryClient'
import { useAuthStore } from '../../store/authStore'
import { renderWithProviders } from '../../test/render'
import ProductDetailPage from './ProductDetailPage'

vi.mock('../../mocks/products', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/products')>()
  return { ...actual, getMockProduct: vi.fn(actual.getMockProduct) }
})

vi.mock('../../mocks/orders', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/orders')>()
  return { ...actual, createMockOrder: vi.fn(actual.createMockOrder) }
})

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getProduct = vi.mocked(getMockProduct)

const config = { headers: new AxiosHeaders() }
const serverError = () =>
  new AxiosError('Request failed with status code 500', AxiosError.ERR_BAD_RESPONSE, config, undefined, {
    status: 500,
    statusText: 'Internal Server Error',
    data: { code: 'INTERNAL_ERROR', message: '', data: null },
    headers: {},
    config,
  })
const noResponse = () => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
const notFound = () =>
  new AxiosError('Request failed with status code 404', AxiosError.ERR_BAD_REQUEST, config, undefined, {
    status: 404,
    statusText: 'Not Found',
    data: { code: 'PRODUCT_NOT_FOUND', message: '', data: null },
    headers: {},
    config,
  })

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const renderPage = (productId: string) =>
  renderWithProviders(<ProductDetailPage />, {
    route: `/products/${productId}`,
    path: '/products/:productId',
    routes: [
      { path: '/order-sheet', element: <p>주문서 화면</p> },
      { path: '/login', element: <p>로그인 화면</p> },
    ],
  })

const signIn = (email: string | null) =>
  useAuthStore.setState({ user: email === null ? null : { email, role: 'USER' } })

const click = (name: string, times = 1) =>
  act(() => {
    for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole('button', { name }))
  })

const quantity = () => screen.getByRole('button', { name: '수량 늘리기' }).previousElementSibling?.textContent

beforeEach(() => {
  vi.useFakeTimers()
  getProduct.mockReset()
  vi.mocked(createMockOrder).mockReset()
  resetMockProducts()
  signIn('buyer@example.com')
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ProductDetailPage', () => {
  it.each(['999', 'abc'])('없는 상품(%s)이면 다시 부르지 않고 찾을 수 없다는 안내와 목록 링크를 보인다', async (productId) => {
    renderPage(productId)

    await advance(10_000)

    expect(getProduct).toHaveBeenCalledTimes(1)
    expect(screen.getByText('상품을 찾을 수 없습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '← 목록으로' }).getAttribute('href')).toBe('/')
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()
  })

  it.each([
    ['응답을 받지 못했', noResponse],
    ['5xx를 받았', serverError],
  ])('조회가 %s으면 3초 간격으로 3번 다시 부르고 그래도 실패하면 불러오지 못했다고 보인다', async (_, fail) => {
    getProduct.mockRejectedValue(fail())
    renderPage('1')

    await advance(0)
    expect(getProduct).toHaveBeenCalledTimes(1)
    await advance(2_999)
    expect(getProduct).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(getProduct).toHaveBeenCalledTimes(2)
    await advance(3_000)
    expect(screen.queryByText('상품을 불러오지 못했습니다.')).toBeNull()

    await advance(3_000)
    expect(getProduct).toHaveBeenCalledTimes(4)
    expect(screen.getByText('상품을 불러오지 못했습니다.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '← 목록으로' }).getAttribute('href')).toBe('/')
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()

    await advance(60_000)
    expect(getProduct).toHaveBeenCalledTimes(4)
  })

  it.each([401, 403, 429])('%i 응답은 다시 부르지 않고 불러오지 못했다고 보인다', async (status) => {
    getProduct.mockRejectedValue(
      new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, undefined, {
        status,
        statusText: '',
        data: null,
        headers: {},
        config,
      }),
    )
    renderPage('1')

    await advance(10_000)

    expect(getProduct).toHaveBeenCalledTimes(1)
    expect(screen.getByText('상품을 불러오지 못했습니다.')).toBeTruthy()
  })

  it.each([
    ['404를 받으면 찾을 수 없다고', notFound, '상품을 찾을 수 없습니다.'],
    ['응답을 받지 못하면 불러오지 못했다고', noResponse, '상품을 불러오지 못했습니다.'],
  ])('앞서 받은 상품이 있어도 다시 조회가 %s 보인다', async (_, fail, message) => {
    getProduct.mockRejectedValue(fail())
    const queryClient = createQueryClient()
    queryClient.setQueryData(['product', 1], getMockProducts()[0], { updatedAt: 0 })
    renderWithProviders(<ProductDetailPage />, { route: '/products/1', path: '/products/:productId', queryClient })
    expect(screen.getByRole('button', { name: '주문하기' })).toBeTruthy()

    await advance(10_000)

    expect(screen.getByText(message)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '주문하기' })).toBeNull()
  })

  it('다시 부른 조회가 답을 받으면 상품을 보인다', async () => {
    getProduct.mockRejectedValueOnce(noResponse())
    renderPage('1')

    await advance(60_000)

    expect(getProduct).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: '주문하기' })).toBeTruthy()
  })

  it('주문하기는 주문을 만들지 않고 고른 상품·수량과 주문 경로 DIRECT를 state에 담아 주문서를 연다', async () => {
    const { router } = renderPage('1')
    await advance(0)
    await click('수량 늘리기', 2)

    await click('주문하기')

    expect(router.state.location.pathname).toBe('/order-sheet')
    expect(router.state.location.state).toEqual({ items: [{ productId: 1, quantity: 3 }], orderSource: 'DIRECT' })
    expect(screen.getByText('주문서 화면')).toBeTruthy()
    expect(createMockOrder).not.toHaveBeenCalled()
  })

  it('로그인하지 않았으면 주문하기가 로그인 화면으로 간다', async () => {
    signIn(null)
    const { router } = renderPage('1')
    await advance(0)

    await click('주문하기')

    expect(router.state.location.pathname).toBe('/login')
    expect(createMockOrder).not.toHaveBeenCalled()
  })

  it.each([
    ['재고가 99보다 적으면 재고', 50, 50],
    ['재고가 99보다 많으면 99', 150, 99],
    ['재고 정보가 없으면 99', undefined, 99],
  ])('수량은 1에서 %s까지 고른다', async (_, stockQuantity, max) => {
    changeMockProduct(1, { stockQuantity })
    renderPage('1')
    await advance(0)

    await click('수량 줄이기')
    expect(quantity()).toBe('1')

    await click('수량 늘리기', 200)
    expect(quantity()).toBe(String(max))
  })
})
