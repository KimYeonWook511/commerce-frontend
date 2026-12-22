import { beforeEach, describe, expect, it } from 'vitest'
import { isNotFoundResponse } from '../api/errors'
import {
  addMockProduct,
  changeMockProduct,
  findMockProduct,
  getMockProduct,
  getMockProducts,
  resetMockProducts,
} from './products'

beforeEach(() => {
  resetMockProducts()
})

const notFoundError = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => e,
  )

describe('상품 조회', () => {
  it('복사본을 돌려줘 받은 값을 고쳐도 mock 상품이 바뀌지 않는다', async () => {
    const product = await getMockProduct(1)
    product.price = 1
    product.stockQuantity = 0

    expect(findMockProduct(1)).toMatchObject({ price: 29000, stockQuantity: 50 })
    expect(product).not.toHaveProperty('deleted')
  })

  it('판매 중지·품절 상품은 그대로 보이고 삭제된 상품은 없는 상품이다', async () => {
    changeMockProduct(1, { status: 'STOPPED' })
    changeMockProduct(2, { status: 'SOLD_OUT' })
    changeMockProduct(3, { deleted: true })

    expect(await getMockProduct(1)).toMatchObject({ status: 'STOPPED' })
    expect(await getMockProduct(2)).toMatchObject({ status: 'SOLD_OUT' })
    expect(isNotFoundResponse(await notFoundError(getMockProduct(3)))).toBe(true)
    expect(isNotFoundResponse(await notFoundError(getMockProduct(999)))).toBe(true)
  })
})

describe('상품 목록', () => {
  it('삭제되지 않은 상품의 복사본이다', () => {
    changeMockProduct(3, { deleted: true })
    const list = getMockProducts()
    list[0].price = 1

    expect(list.map((p) => p.productId)).toEqual([1, 2, 4, 5, 6, 7, 8])
    expect(findMockProduct(1)?.price).toBe(29000)
  })
})

describe('상품 더하기', () => {
  it('더한 상품은 조회와 목록에 보이고, 처음 상태로 되돌리면 없어진다', async () => {
    addMockProduct({ ...(await getMockProduct(1)), productId: 101, name: '더한 티셔츠' })
    expect(await getMockProduct(101)).toMatchObject({ productId: 101, name: '더한 티셔츠' })
    expect(getMockProducts()).toHaveLength(9)

    resetMockProducts()
    expect(findMockProduct(101)).toBeUndefined()
    expect(getMockProducts()).toHaveLength(8)
  })
})

describe('상품 상태 바꾸기', () => {
  it('이름·재고 수량·판매 상태·가격을 바꾸고 재고 정보를 없앨 수 있으며, 처음 상태로 되돌릴 수 있다', async () => {
    changeMockProduct(1, { name: '바뀐 티셔츠', price: 30000, status: 'SOLD_OUT', stockQuantity: undefined })
    expect(await getMockProduct(1)).toMatchObject({
      name: '바뀐 티셔츠',
      price: 30000,
      status: 'SOLD_OUT',
      stockQuantity: undefined,
    })

    resetMockProducts()
    expect(await getMockProduct(1)).toMatchObject({ name: '오버핏 코튼 티셔츠', price: 29000, status: 'ON_SALE', stockQuantity: 50 })
  })

  it('삭제된 상품의 이름도 바꿀 수 있다', () => {
    changeMockProduct(3, { deleted: true })
    changeMockProduct(3, { name: '바뀐 팬츠' })

    expect(findMockProduct(3)).toMatchObject({ name: '바뀐 팬츠', deleted: true })
  })
})
