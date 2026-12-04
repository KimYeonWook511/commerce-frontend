import { useId, useState } from 'react'
import { useMockCheckout } from '../../hooks/usePayments'
import Button from '../ui/Button'

type Checkout = ReturnType<typeof useMockCheckout>
type PendingOutcomeId = Checkout['pendingOutcomes'][number]['id']

interface MockCheckoutProps {
  orderName: string
  /** 결제 시작 응답의 결제 금액(원) */
  amount: number
  onAuthenticated: (paymentKey: string) => void
  onAuthFailed: () => void
  onClose: () => void
}

/** 결제사 결제창 대신 결과를 골라 보는 모달이다. 방문 기록 항목을 만들지 않아 뒤로 가기는 이 화면을 떠난다. */
export default function MockCheckout({ orderName, amount, onAuthenticated, onAuthFailed, onClose }: MockCheckoutProps) {
  const { cases, pendingOutcomes, createPaymentKey } = useMockCheckout()
  const [pendingOutcome, setPendingOutcome] = useState<PendingOutcomeId>(pendingOutcomes[0].id)
  const titleId = useId()
  const selectId = useId()

  const choose = (caseId: Checkout['cases'][number]['id']) => {
    if (caseId === 'CLOSED') onClose()
    else if (caseId === 'AUTH_FAILED') onAuthFailed()
    else onAuthenticated(createPaymentKey(caseId, pendingOutcome))
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 md:items-center md:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-(--radius-lg) bg-white p-5 md:max-w-md md:rounded-(--radius-lg)"
      >
        <h2 id={titleId} className="text-lg font-bold">
          결제창
        </h2>
        <p className="mt-1 text-xs text-(--color-muted)">mock 결제창입니다. 결제사가 돌려줄 결과를 골라 주세요.</p>

        <dl className="mt-4 flex flex-col gap-1 border-y border-(--color-border) py-3 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-(--color-muted)">상품</dt>
            <dd className="text-right">{orderName}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-(--color-muted)">결제 금액</dt>
            <dd className="font-semibold">{amount.toLocaleString()}원</dd>
          </div>
        </dl>

        <div className="mt-4 flex flex-col gap-1.5">
          <label htmlFor={selectId} className="text-xs text-(--color-muted)">
            확인 중을 고르면 10초 뒤 확정될 결과
          </label>
          <select
            id={selectId}
            value={pendingOutcome}
            onChange={(event) => setPendingOutcome(event.target.value as PendingOutcomeId)}
            className="rounded-(--radius-md) border border-(--color-border) px-3 py-2 text-sm"
          >
            {pendingOutcomes.map((outcome) => (
              <option key={outcome.id} value={outcome.id}>
                {outcome.label}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {cases.map((checkoutCase) => (
            <Button key={checkoutCase.id} variant="secondary" size="sm" onClick={() => choose(checkoutCase.id)}>
              {checkoutCase.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  )
}
