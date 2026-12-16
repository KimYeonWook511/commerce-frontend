import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { type OrderHistoryStatus } from '../../api/orders'
import OrderHistoryBadge from './OrderHistoryBadge'

describe('주문 내역 구분 배지', () => {
  it.each<[OrderHistoryStatus, string, string]>([
    ['PENDING', '확인 중', 'text-(--color-muted)'],
    ['PAID', '결제 완료', 'text-green-700'],
    ['CANCELED', '전부 취소', 'text-red-600'],
    ['REJECTED', '결제 불성립', 'text-red-600'],
  ])('%s는 %s로 보인다', (status, label, colorClass) => {
    render(<OrderHistoryBadge status={status} />)

    expect(screen.getByText(label).className).toContain(colorClass)
  })
})
