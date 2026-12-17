import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockOrder, resetMockOrders } from '../../mocks/orders'
import { approveMockPayment, getMockPayment, startMockPayment } from '../../mocks/payments'
import { findMockProduct, resetMockProducts } from '../../mocks/products'
import { renderWithProviders } from '../../test/render'
import MockCheckout from './MockCheckout'

const BUYER = 'buyer@example.com'
const ONE_HOUR = 60 * 60_000

beforeEach(() => {
  vi.useFakeTimers()
  resetMockOrders()
  resetMockProducts()
})

afterEach(() => {
  vi.useRealTimers()
})

function renderCheckout() {
  const onAuthenticated = vi.fn<(paymentKey: string) => void>()
  renderWithProviders(
    <MockCheckout orderName="오버핏 코튼 티셔츠" amount={29000} onAuthenticated={onAuthenticated} onAuthFailed={vi.fn()} onClose={vi.fn()} />,
  )
  return { onAuthenticated }
}

const outcomeSelect = () => screen.getByRole<HTMLSelectElement>('combobox', { name: '확인 중을 고른 뒤의 결과' })

describe('mock 결제창의 확인 중 결과 선택', () => {
  it('선택 설명은 확인 중을 고른 뒤의 결과이고, 확정되는 선택지에만 10초를 적고 확정되지 않음에는 시간을 적지 않는다', () => {
    renderCheckout()

    const options = Array.from(outcomeSelect().options).map((option) => option.textContent)
    expect(options).toEqual(['10초 뒤 완료', '10초 뒤 실패', '10초 뒤 받아들이지 않음', '확정되지 않음'])
    expect(screen.queryByText(/확인 중을 고르면/)).toBeNull()
  })

  it('확정되지 않음과 확인 중을 고르면 그 결과를 실은 결제 키로 인증을 마치고, 그 키의 승인 요청은 1시간이 넘게 지나도 확인 중이다', async () => {
    const price = findMockProduct(1)?.price ?? 0
    const { orderId } = await createMockOrder(
      BUYER,
      { items: [{ productId: 1, quantity: 1 }], expectedAmount: price, orderSource: 'DIRECT' },
      'order-key',
    )
    const start = await startMockPayment(BUYER, { orderId, provider: 'TOSSPAYMENTS' }, 'payment-key')
    const { onAuthenticated } = renderCheckout()

    fireEvent.change(outcomeSelect(), { target: { value: 'UNSETTLED' } })
    fireEvent.click(screen.getByRole('button', { name: '확인 중' }))

    expect(onAuthenticated).toHaveBeenCalledTimes(1)
    const [paymentKey] = onAuthenticated.mock.calls[0]
    expect(await approveMockPayment(BUYER, start.paymentNumber, { paymentKey, amount: start.amount })).toMatchObject({
      status: 'PENDING',
    })

    await vi.advanceTimersByTimeAsync(ONE_HOUR + 1_000)
    expect(await getMockPayment(BUYER, start.paymentNumber)).toMatchObject({ status: 'PENDING' })
  })
})
