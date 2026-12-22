import { act } from '@testing-library/react'
import { notifyManager } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Product } from '../api/products'
import { getMockProduct } from '../mocks/products'
import { renderHookWithProviders } from '../test/render'
import { useProduct, useProductsByIds } from './useProducts'

vi.mock('../mocks/products', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../mocks/products')>()),
  getMockProduct: vi.fn(),
}))

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const getProduct = vi.mocked(getMockProduct)

const productOf = (productId: number, price: number): Product => ({
  productId,
  name: `상품 ${productId}`,
  price,
  status: 'ON_SALE',
  stockQuantity: 10,
  category: '상의',
  imageUrl: '',
  description: '',
})

const PRODUCT_1 = productOf(1, 10000)
const PRODUCT_2 = productOf(2, 20000)

const notFound = () => {
  const config = { headers: new AxiosHeaders() }
  return new AxiosError('Request failed with status code 404', AxiosError.ERR_BAD_REQUEST, config, undefined, {
    status: 404,
    statusText: 'Not Found',
    data: { code: 'PRODUCT_NOT_FOUND', message: '상품을 찾을 수 없습니다', data: null },
    headers: {},
    config,
  })
}

const byId = (productId: number) => Promise.resolve(productId === 1 ? PRODUCT_1 : PRODUCT_2)

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

beforeEach(() => {
  vi.useFakeTimers()
  getProduct.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useProduct', () => {
  it.each([
    ['판매 중이고 재고가 있으면 품절로 보이지 않는다', { status: 'ON_SALE', stockQuantity: 1 }, false],
    ['재고가 남았어도 판매 상태가 품절이면 품절로 보인다', { status: 'SOLD_OUT', stockQuantity: 10 }, true],
    ['재고 수량이 0이면 품절로 보인다', { status: 'ON_SALE', stockQuantity: 0 }, true],
    ['재고 정보가 없으면 품절로 보인다', { status: 'ON_SALE', stockQuantity: undefined }, true],
  ])('%s', async (_, change, isSoldOut) => {
    getProduct.mockResolvedValue({ ...PRODUCT_1, ...change })
    const { result } = renderHookWithProviders(() => useProduct(1))
    expect(result.current.isSoldOut).toBe(false)

    await advance(0)

    expect(result.current.isSoldOut).toBe(isSoldOut)
  })
})

describe('useProductsByIds', () => {
  it('상품 번호의 순서대로 상품을 건네고 상품마다 상품 상세와 같은 cache에 둔다', async () => {
    getProduct.mockImplementation(byId)
    const { result, queryClient } = renderHookWithProviders(() => useProductsByIds([2, 1]))
    expect(result.current.isPending).toBe(true)
    expect(result.current.products).toBeUndefined()

    await advance(0)

    expect(result.current.isPending).toBe(false)
    expect(result.current.products).toEqual([PRODUCT_2, PRODUCT_1])
    expect(queryClient.getQueryData(['product', 1])).toEqual(PRODUCT_1)
    expect(queryClient.getQueryData(['product', 2])).toEqual(PRODUCT_2)
  })

  it('화면을 다시 열면 앞서 받은 상품도 새로 부른다', async () => {
    getProduct.mockImplementation(byId)
    const first = renderHookWithProviders(() => useProductsByIds([1]))
    await advance(0)
    first.unmount()

    const { result } = renderHookWithProviders(() => useProductsByIds([1, 2]), { queryClient: first.queryClient })
    await advance(0)

    expect(getProduct.mock.calls).toEqual([[1], [1], [2]])
    expect(result.current.products).toEqual([PRODUCT_1, PRODUCT_2])
  })

  it('하나라도 없는 상품이면 다시 부르지 않고 없는 상품이라고 건넨다', async () => {
    getProduct.mockImplementation((productId) => (productId === 2 ? Promise.reject(notFound()) : byId(productId)))
    const { result } = renderHookWithProviders(() => useProductsByIds([1, 2]))

    await advance(60_000)

    expect(getProduct).toHaveBeenCalledTimes(2)
    expect(result.current.isNotFound).toBe(true)
    expect(result.current.isError).toBe(true)
    expect(result.current.products).toBeUndefined()
  })

  it('조회가 실패하면 3초 간격으로 3번 다시 부르고 그래도 실패하면 불러오지 못했다고 건넨다', async () => {
    getProduct.mockRejectedValue(new Error('응답을 받지 못했습니다'))
    const { result } = renderHookWithProviders(() => useProductsByIds([1]))

    await advance(0)
    expect(getProduct).toHaveBeenCalledTimes(1)
    await advance(9_000)

    expect(getProduct).toHaveBeenCalledTimes(4)
    expect(result.current.isError).toBe(true)
    expect(result.current.isNotFound).toBe(false)
  })

  it('다시 부르면 상품마다 새로 조회해 바뀐 가격을 건넨다', async () => {
    getProduct.mockImplementation(byId)
    const { result } = renderHookWithProviders(() => useProductsByIds([1, 2]))
    await advance(0)

    getProduct.mockImplementation((productId) => Promise.resolve(productId === 1 ? productOf(1, 11000) : PRODUCT_2))
    await act(() => result.current.refetch())

    expect(getProduct).toHaveBeenCalledTimes(4)
    expect(result.current.products?.map((product) => product.price)).toEqual([11000, 20000])
  })
})
