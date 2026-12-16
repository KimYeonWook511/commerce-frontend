import { describe, expect, it } from 'vitest'
import { formatOrderedAt, formatWon } from './orderHistoryFormat'

describe('주문 내역 값의 표기', () => {
  it('주문한 때를 이 기기의 시간대로 연.월.일 시:분으로 쓴다', () => {
    const orderedAt = new Date(2026, 0, 5, 9, 7, 30).toISOString()

    expect(formatOrderedAt(orderedAt)).toBe('2026.01.05 09:07')
  })

  it('시간대가 다른 시각도 이 기기의 시간대로 바꿔 쓴다', () => {
    const orderedAt = '2026-11-18T10:05:00+09:00'
    const local = new Date(orderedAt)
    const pad = (n: number) => String(n).padStart(2, '0')

    expect(formatOrderedAt(orderedAt)).toBe(
      `${local.getFullYear()}.${pad(local.getMonth() + 1)}.${pad(local.getDate())} ${pad(local.getHours())}:${pad(local.getMinutes())}`,
    )
  })

  it('금액을 세 자리마다 쉼표를 넣고 원을 붙여 쓴다', () => {
    expect(formatWon(12000)).toBe('12,000원')
    expect(formatWon(1390000)).toBe('1,390,000원')
    expect(formatWon(500)).toBe('500원')
  })
})
