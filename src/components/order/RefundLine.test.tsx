import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import RefundLine from './RefundLine'

describe('환불 한 줄', () => {
  it('취소 환불의 금액과 진행 중인 상태를 한 줄로 보인다', () => {
    render(<RefundLine kind="cancel" refund={{ amount: 12000, status: 'PENDING' }} />)

    expect(screen.getByText('취소 환불 12,000원 · 환불 진행 중')).toBeTruthy()
  })

  it('불성립 환불의 금액과 완료된 상태를 한 줄로 보인다', () => {
    render(<RefundLine kind="rejected" refund={{ amount: 139000, status: 'SUCCEEDED' }} />)

    expect(screen.getByText('불성립 환불 139,000원 · 환불 완료')).toBeTruthy()
  })
})
