import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockOrder, resetMockOrders } from '../../mocks/orders'
import { findMockProduct, resetMockProducts } from '../../mocks/products'
import { useAuthStore } from '../../store/authStore'
import { renderWithProviders } from '../../test/render'
import OrdersPage from './OrdersPage'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'

const signIn = (email: string) => useAuthStore.setState({ user: { email, role: 'USER' } })

const stockOf = (productId: number) => findMockProduct(productId)?.stockQuantity

/** 린넨 와이드 팬츠 1개, 69,000원 */
const orderLinenPants = (email: string) =>
  createMockOrder(email, { items: [{ productId: 4, quantity: 1 }], expectedAmount: 69000, orderSource: 'DIRECT' }, 'order-key')

beforeEach(() => {
  resetMockOrders()
  resetMockProducts()
  signIn(BUYER)
})

describe('주문 내역', () => {
  it('자기 주문과 처음부터 있는 결제 완료 주문 두 건이 보이고, 한 탭에서 회원이 바뀌면 앞 회원의 주문이 보이지 않는다', async () => {
    await orderLinenPants(BUYER)
    renderWithProviders(<OrdersPage />)

    expect(await screen.findByText('린넨 와이드 팬츠')).toBeTruthy()
    expect(screen.getByText('결제 전')).toBeTruthy()
    expect(screen.getByText('총 69,000원')).toBeTruthy()
    expect(screen.getAllByText('결제완료')).toHaveLength(2)
    expect(screen.getByText('오버핏 코튼 티셔츠')).toBeTruthy()
    expect(screen.getByText('울 블렌드 크루넥 니트')).toBeTruthy()
    expect(screen.getByText('외 1건')).toBeTruthy()

    act(() => signIn(OTHER_BUYER))

    await waitFor(() => expect(screen.queryByText('린넨 와이드 팬츠')).toBeNull())
    expect(await screen.findAllByText('결제완료')).toHaveLength(2)
    expect(screen.queryByText('결제 전')).toBeNull()
  })

  it('결제 완료 주문을 취소하면 취소로 보이고 재고는 바뀌지 않는다', async () => {
    renderWithProviders(<OrdersPage />)
    const [latest] = await screen.findAllByRole('button', { name: '주문 취소' })

    fireEvent.click(latest)

    expect(await screen.findByText('취소됨')).toBeTruthy()
    expect(screen.getAllByText('결제완료')).toHaveLength(1)
    expect(stockOf(1)).toBe(50)
    expect(stockOf(2)).toBe(30)
    expect(stockOf(3)).toBe(40)
  })
})
