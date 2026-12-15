import { act, screen } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getMockProduct, getMockProducts } from '../../mocks/products'
import { createQueryClient } from '../../queryClient'
import { renderWithProviders } from '../../test/render'
import ProductDetailPage from './ProductDetailPage'

vi.mock('../../mocks/products', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mocks/products')>()
  return { ...actual, getMockProduct: vi.fn(actual.getMockProduct) }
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
  renderWithProviders(<ProductDetailPage />, { route: `/products/${productId}`, path: '/products/:productId' })

beforeEach(() => {
  vi.useFakeTimers()
  getProduct.mockReset()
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
})
