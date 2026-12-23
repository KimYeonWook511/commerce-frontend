import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import PaymentResultNotice, { type PaymentResultView } from './PaymentResultNotice'

const VIEWS: PaymentResultView[] = [
  { kind: 'confirming' },
  { kind: 'pgUnavailable' },
  { kind: 'notProcessed' },
  { kind: 'unconfirmed' },
  { kind: 'succeeded' },
  { kind: 'pending' },
  { kind: 'failed', failureReason: '카드사에서 승인을 거절했습니다.' },
  { kind: 'failed' },
  { kind: 'rejected', refundAmount: 29000 },
  { kind: 'closed' },
  { kind: 'ready' },
  { kind: 'notFound' },
  { kind: 'notPayable' },
  { kind: 'invalid' },
  { kind: 'loadFailed' },
]

/** 숫자와 함께 적은 시간 단위다. 확정되는 때를 약속하는 문구는 이 모양이 된다. */
const TIME_PROMISE = /\d+\s*(초|분|시간|일)/

describe('결제 결과 화면 문구', () => {
  it.each(VIEWS.flatMap((view) => [false, true].map((resendFailed) => [view.kind, view, resendFailed] as const)))(
    '%s 상태의 문구에 결과가 확정되는 시간이 없다 (다시 보내기 실패: %s)',
    (_, view, resendFailed) => {
      const { container } = renderWithProviders(
        <PaymentResultNotice view={view} onResend={vi.fn()} resendFailed={resendFailed} reorder={null} />,
      )

      expect(container.textContent).not.toBe('')
      expect(container.textContent).not.toMatch(TIME_PROMISE)
    },
  )
})
