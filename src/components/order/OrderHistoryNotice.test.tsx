import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import OrderHistoryNotice from './OrderHistoryNotice'

describe('주문 내역 구분 안내', () => {
  it('확인 중인 주문은 결제 결과를 확인하고 있다고 안내한다', () => {
    render(<OrderHistoryNotice status="PENDING" />)

    expect(screen.getByText('결제 결과를 확인하고 있습니다.')).toBeTruthy()
  })

  it('결제 불성립인 주문은 결제가 성립하지 않았고 빠져나간 금액을 돌려준다고 안내한다', () => {
    render(<OrderHistoryNotice status="REJECTED" />)

    expect(screen.getByText('결제가 성립하지 않았습니다. 빠져나간 금액은 돌려드립니다.')).toBeTruthy()
  })

  it.each(['PAID', 'CANCELED'] as const)('%s인 주문에는 안내가 없다', (status) => {
    const { container } = render(<OrderHistoryNotice status={status} />)

    expect(container.textContent).toBe('')
  })
})
