import { act } from '@testing-library/react'
import { notifyManager, onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_ANSWER, answerWith, handleWith, sentRequests, type Answer } from '../test/authServer'
import { PRODUCT_NOT_FOUND, detailOf, productDetailAnswer, productListAnswer, summaryOf } from '../test/products'
import { renderHookWithProviders } from '../test/render'
import { useProduct, useProducts, useProductsByIds } from './useProducts'

// fake timer는 시간을 흘리는 중에 만든 0초 타이머를 1ms 뒤로 미뤄, 답을 받은 그 시각의 결과를 화면이 못 본다.
notifyManager.setScheduler(queueMicrotask)

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const fail = (status: number, code: string, data: unknown = null): Answer => ({
  status,
  body: { code, message: '실패', data },
})
const SERVER_ERROR = fail(500, 'INTERNAL_ERROR')

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useProducts', () => {
  const LIST = '/products'
  const names = (result: { current: ReturnType<typeof useProducts> }) =>
    result.current.data?.products.map(({ name }) => name)

  it('목록을 다시 열면 앞서 받은 값을 쓰지 않고 새로 조회한다', async () => {
    answerWith(LIST, productListAnswer([summaryOf(1)]), productListAnswer([summaryOf(1, { name: '바뀐 이름' })]))
    const first = renderHookWithProviders(() => useProducts({}))
    await advance(0)
    expect(names(first.result)).toEqual(['상품 1'])
    first.unmount()
    await advance(0)

    const { result } = renderHookWithProviders(() => useProducts({}), { queryClient: first.queryClient })
    expect(result.current.data).toBeUndefined()
    await advance(0)

    expect(sentRequests()).toHaveLength(2)
    expect(names(result)).toEqual(['바뀐 이름'])
  })

  it.each([true, false])('실패하면 3초 간격으로 3번 다시 부른 뒤 실패를 건넨다 (온라인: %s)', async (isOnline) => {
    onlineManager.setOnline(isOnline)
    try {
      handleWith(LIST, async () => SERVER_ERROR)
      const { result } = renderHookWithProviders(() => useProducts({}))
      await advance(0)
      expect(sentRequests()).toHaveLength(1)

      await advance(2_999)
      expect(sentRequests()).toHaveLength(1)
      await advance(1)
      expect(sentRequests()).toHaveLength(2)
      await advance(5_999)
      expect(result.current.failure).toBeNull()
      expect(sentRequests()).toHaveLength(3)

      await advance(1)
      expect(sentRequests()).toHaveLength(4)
      expect(result.current.failure).toEqual({ kind: 'failed' })

      await advance(60_000)
      expect(sentRequests()).toHaveLength(4)
    } finally {
      onlineManager.setOnline(true)
    }
  })

  it('10초 동안 답이 없어도 실패로 보고 다시 부른다', async () => {
    answerWith(LIST, NO_ANSWER, productListAnswer([summaryOf(1)]))
    const { result } = renderHookWithProviders(() => useProducts({}))
    await advance(12_999)
    expect(sentRequests()).toHaveLength(1)

    await advance(1)
    expect(names(result)).toEqual(['상품 1'])
  })

  it('조건이 거부되면 다시 부르지도 console에 남기지도 않는다', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(LIST, async () => fail(400, 'INVALID_REQUEST', { keyword: '너무 김' }))
    const { result } = renderHookWithProviders(() => useProducts({ keyword: '셔츠' }))
    await advance(60_000)

    expect(sentRequests()).toHaveLength(1)
    expect(result.current.failure).toEqual({ kind: 'invalid', keywordReason: '너무 김' })
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
  })

  it('계약 밖의 응답은 다시 부르지 않고 console에 남긴다', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(LIST, async () => productListAnswer([{ ...summaryOf(1), price: 0 }]))
    const { result } = renderHookWithProviders(() => useProducts({}))
    await advance(60_000)

    expect(sentRequests()).toHaveLength(1)
    expect(result.current.failure).toEqual({ kind: 'other' })
    expect(result.current.data).toBeUndefined()
    expect(logged).toHaveBeenCalledTimes(1)
    logged.mockRestore()
  })

  it('reload는 받은 값을 비우고 다시 조회한다', async () => {
    answerWith(LIST, productListAnswer([summaryOf(1)]))
    const { result } = renderHookWithProviders(() => useProducts({}))
    await advance(0)
    let answerLate!: (answer: Answer) => void
    handleWith(LIST, () => new Promise((resolve) => (answerLate = resolve)))

    act(() => result.current.reload())
    await advance(0)
    expect(sentRequests()).toHaveLength(2)
    expect(result.current.data).toBeUndefined()
    expect(result.current.isPending).toBe(true)

    answerLate(productListAnswer([summaryOf(2)]))
    await advance(0)
    expect(names(result)).toEqual(['상품 2'])
  })
})

describe('useProduct', () => {
  const DETAIL = '/products/1'

  it('상세를 다시 열면 앞서 받은 값을 쓰지 않고 새로 조회한다', async () => {
    answerWith(DETAIL, productDetailAnswer(detailOf(1)), productDetailAnswer(detailOf(1, { soldOut: true })))
    const first = renderHookWithProviders(() => useProduct(1))
    await advance(0)
    expect(first.result.current.data).toEqual(detailOf(1))
    first.unmount()
    await advance(0)

    const { result } = renderHookWithProviders(() => useProduct(1), { queryClient: first.queryClient })
    expect(result.current.data).toBeUndefined()
    await advance(0)

    expect(sentRequests()).toHaveLength(2)
    expect(result.current.data?.soldOut).toBe(true)
  })

  it('번호가 NaN이면 보내지 않고 없는 상품이라고 건넨다', async () => {
    const { result } = renderHookWithProviders(() => useProduct(NaN))
    await advance(60_000)

    expect(sentRequests()).toHaveLength(0)
    expect(result.current.failure).toEqual({ kind: 'notFound' })
  })

  it('없는 상품이면 다시 부르지도 console에 남기지도 않는다', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWith(DETAIL, async () => PRODUCT_NOT_FOUND)
    const { result } = renderHookWithProviders(() => useProduct(1))
    await advance(60_000)

    expect(sentRequests()).toHaveLength(1)
    expect(result.current.failure).toEqual({ kind: 'notFound' })
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
  })

  it('10초 동안 답이 없으면 실패로 보고 3번 다시 부른 뒤 실패를 건넨다', async () => {
    handleWith(DETAIL, async () => NO_ANSWER)
    const { result } = renderHookWithProviders(() => useProduct(1))
    await advance(48_999)
    expect(sentRequests()).toHaveLength(4)
    expect(result.current.failure).toBeNull()

    await advance(1)
    expect(result.current.failure).toEqual({ kind: 'failed' })
  })

  it('저절로 하는 재조회가 실패하면 앞서 받은 값이 있어도 실패이고, reload는 받은 값을 비운다', async () => {
    answerWith(DETAIL, productDetailAnswer(detailOf(1)))
    const { result } = renderHookWithProviders(() => useProduct(1))
    await advance(0)
    handleWith(DETAIL, async () => SERVER_ERROR)
    act(() => void result.current.refetch())
    await advance(8_999)
    expect(result.current.failure).toBeNull()
    expect(result.current.data).toEqual(detailOf(1))
    await advance(1)
    expect(result.current.failure).toEqual({ kind: 'failed' })

    act(() => result.current.reload())
    await advance(0)
    expect(result.current.failure).toBeNull()
    expect(result.current.data).toBeUndefined()
    expect(result.current.isPending).toBe(true)
  })
})

describe('useProductsByIds', () => {
  const DETAIL_1 = '/products/1'
  const DETAIL_2 = '/products/2'

  const answerBoth = () => {
    handleWith(DETAIL_1, async () => productDetailAnswer(detailOf(1)))
    handleWith(DETAIL_2, async () => productDetailAnswer(detailOf(2)))
  }

  it('상품 번호의 순서대로 상품을 건네고 상품마다 상품 상세와 같은 cache에 둔다', async () => {
    answerBoth()
    const { result, queryClient } = renderHookWithProviders(() => useProductsByIds([2, 1]))
    expect(result.current.isPending).toBe(true)
    expect(result.current.isFetching).toBe(true)
    expect(result.current.products).toBeUndefined()

    await advance(0)

    expect(result.current.isPending).toBe(false)
    expect(result.current.isFetching).toBe(false)
    expect(result.current.products).toEqual([detailOf(2), detailOf(1)])
    expect(queryClient.getQueryData(['product', 1])).toEqual(detailOf(1))
    expect(queryClient.getQueryData(['product', 2])).toEqual(detailOf(2))
  })

  it('화면을 다시 열면 앞서 받은 상품도 새로 부른다', async () => {
    answerBoth()
    const first = renderHookWithProviders(() => useProductsByIds([1]))
    await advance(0)
    first.unmount()

    const { result } = renderHookWithProviders(() => useProductsByIds([1, 2]), { queryClient: first.queryClient })
    await advance(0)

    expect(sentRequests()).toHaveLength(3)
    expect(result.current.products).toEqual([detailOf(1), detailOf(2)])
  })

  it('하나라도 없는 상품이면 다시 부르지 않고 없는 상품이라고 건넨다', async () => {
    answerBoth()
    handleWith(DETAIL_2, async () => PRODUCT_NOT_FOUND)
    const { result } = renderHookWithProviders(() => useProductsByIds([1, 2]))

    await advance(60_000)

    expect(sentRequests()).toHaveLength(2)
    expect(result.current.isNotFound).toBe(true)
    expect(result.current.isError).toBe(true)
    expect(result.current.otherError).toBeNull()
    expect(result.current.products).toBeUndefined()
  })

  it.each([true, false])('조회가 실패하면 3초 간격으로 3번 다시 부르고 그래도 실패하면 불러오지 못했다고 건넨다 (온라인: %s)', async (isOnline) => {
    onlineManager.setOnline(isOnline)
    try {
      handleWith(DETAIL_1, async () => SERVER_ERROR)
      const { result } = renderHookWithProviders(() => useProductsByIds([1]))

      await advance(8_999)
      expect(sentRequests()).toHaveLength(3)
      expect(result.current.isError).toBe(false)
      await advance(1)

      expect(sentRequests()).toHaveLength(4)
      expect(result.current.isError).toBe(true)
      expect(result.current.isNotFound).toBe(false)
      expect(result.current.otherError).toBeNull()
    } finally {
      onlineManager.setOnline(true)
    }
  })

  it('하나라도 계약 밖의 응답이면 다시 부르지 않고 그 오류를 건네며 console에 남긴다', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    answerBoth()
    handleWith(DETAIL_2, async () => productDetailAnswer(detailOf(2, { price: 0 })))
    const { result } = renderHookWithProviders(() => useProductsByIds([1, 2]))
    await advance(60_000)

    expect(sentRequests()).toHaveLength(2)
    expect(result.current.isError).toBe(true)
    expect(result.current.isNotFound).toBe(false)
    expect(result.current.otherError).toMatchObject({ failure: { kind: 'other' } })
    expect(logged).toHaveBeenCalledTimes(1)
    logged.mockRestore()
  })

  it('다시 부르면 앞서 받은 상품을 둔 채 상품마다 새로 조회해 바뀐 가격을 건넨다', async () => {
    answerBoth()
    const { result } = renderHookWithProviders(() => useProductsByIds([1, 2]))
    await advance(0)

    let answerLate!: (answer: Answer) => void
    handleWith(DETAIL_1, () => new Promise((resolve) => (answerLate = resolve)))
    act(() => void result.current.refetch())
    await advance(0)
    expect(result.current.isFetching).toBe(true)
    expect(result.current.products).toEqual([detailOf(1), detailOf(2)])

    answerLate(productDetailAnswer(detailOf(1, { price: 11_000 })))
    await advance(0)

    expect(sentRequests()).toHaveLength(4)
    expect(result.current.isFetching).toBe(false)
    expect(result.current.products?.map((product) => product.price)).toEqual([11_000, 2_000])
  })
})
