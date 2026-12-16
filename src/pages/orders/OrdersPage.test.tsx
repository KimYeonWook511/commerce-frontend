import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockOrder, resetMockOrders } from '../../mocks/orders'
import { approveMockPayment, createMockPaymentKey, startMockPayment } from '../../mocks/payments'
import { findMockProduct, resetMockProducts } from '../../mocks/products'
import { useAuthStore } from '../../store/authStore'
import { renderWithProviders } from '../../test/render'
import OrdersPage from './OrdersPage'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const BUYER = 'buyer@example.com'
const OTHER_BUYER = 'other@example.com'

const signIn = (email: string) => useAuthStore.setState({ user: { email, role: 'USER' } })

const stockOf = (productId: number) => findMockProduct(productId)?.stockQuantity

/** 레더 첼시 부츠 1개, 139,000원을 주문하고 결제를 완료한다. */
async function payForBoots(email: string) {
  const { orderId } = await createMockOrder(
    email,
    { items: [{ productId: 8, quantity: 1 }], expectedAmount: 139000, orderSource: 'DIRECT' },
    'order-key',
  )
  const start = await startMockPayment(email, { orderId, provider: 'TOSSPAYMENTS' }, 'payment-key')
  await approveMockPayment(email, start.paymentNumber, { paymentKey: createMockPaymentKey('SUCCEEDED'), amount: start.amount })
}

beforeEach(() => {
  resetMockOrders()
  resetMockProducts()
  signIn(BUYER)
})

describe('주문 내역', () => {
  it('결제한 자기 주문과 처음부터 있는 주문이 구분과 함께 보이고, 한 탭에서 회원이 바뀌면 앞 회원의 주문이 보이지 않는다', async () => {
    await payForBoots(BUYER)
    renderWithProviders(<OrdersPage />)

    expect(await screen.findByText('레더 첼시 부츠')).toBeTruthy()
    expect(screen.getByText('총 139,000원')).toBeTruthy()
    expect(screen.getAllByText('결제 완료')).toHaveLength(4)
    expect(screen.getByText('전부 취소')).toBeTruthy()
    expect(screen.getByText('결제 불성립')).toBeTruthy()
    expect(screen.getByText('울 블렌드 크루넥 니트')).toBeTruthy()
    expect(screen.getAllByText('외 1건')).toHaveLength(2)

    act(() => signIn(OTHER_BUYER))

    await waitFor(() => expect(screen.queryByText('레더 첼시 부츠')).toBeNull())
    expect(await screen.findAllByText('결제 완료')).toHaveLength(3)
  })

  it('결제 완료 주문을 취소하면 전부 취소로 보이고 처음부터 있는 주문은 재고가 바뀌지 않는다', async () => {
    renderWithProviders(<OrdersPage />)
    const [latest] = await screen.findAllByRole('button', { name: '주문 취소' })

    fireEvent.click(latest)

    await waitFor(() => expect(screen.getAllByText('전부 취소')).toHaveLength(2))
    expect(screen.getAllByText('결제 완료')).toHaveLength(2)
    expect(stockOf(4)).toBe(35)
    expect(stockOf(6)).toBe(25)
  })
})
