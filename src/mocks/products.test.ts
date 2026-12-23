import { beforeEach, describe, expect, it } from 'vitest'
import { addMockProduct, changeMockProduct, findMockProduct, resetMockProducts } from './products'

beforeEach(() => {
  resetMockProducts()
})

describe('상품 더하기', () => {
  it('더한 상품은 번호로 찾을 수 있고, 처음 상태로 되돌리면 없어진다', () => {
    addMockProduct({ ...findMockProduct(1)!, productId: 101, name: '더한 티셔츠' })
    expect(findMockProduct(101)).toMatchObject({ productId: 101, name: '더한 티셔츠' })

    resetMockProducts()
    expect(findMockProduct(101)).toBeUndefined()
  })
})

describe('상품 상태 바꾸기', () => {
  it('이름·재고 수량·판매 상태·가격을 바꾸고 재고 정보를 없앨 수 있으며, 처음 상태로 되돌릴 수 있다', () => {
    changeMockProduct(1, { name: '바뀐 티셔츠', price: 30000, status: 'SOLD_OUT', stockQuantity: undefined })
    expect(findMockProduct(1)).toMatchObject({
      name: '바뀐 티셔츠',
      price: 30000,
      status: 'SOLD_OUT',
      stockQuantity: undefined,
    })

    resetMockProducts()
    expect(findMockProduct(1)).toMatchObject({ name: '오버핏 코튼 티셔츠', price: 29000, status: 'ON_SALE', stockQuantity: 50 })
  })

  it('삭제된 상품의 이름도 바꿀 수 있다', () => {
    changeMockProduct(3, { deleted: true })
    changeMockProduct(3, { name: '바뀐 팬츠' })

    expect(findMockProduct(3)).toMatchObject({ name: '바뀐 팬츠', deleted: true })
  })
})
