import { useId } from 'react'
import { useMockOrderOptions } from '../../hooks/useOrders'

type Options = ReturnType<typeof useMockOrderOptions>
type PaymentDeadlineId = Options['paymentDeadlines'][number]['id']
type OrderOutcomeId = Options['orderOutcomes'][number]['id']

/** 데모에서 주문 만료와 주문 생성의 거부를 일으키는 mock 전용 설정이다. 서버를 연결할 때 지운다. */
export default function MockOrderSettings() {
  const { paymentDeadlines, orderOutcomes, selected, select } = useMockOrderOptions()
  const deadlineId = useId()
  const outcomeId = useId()

  return (
    <fieldset className="flex flex-col gap-3 rounded-(--radius-md) border border-dashed border-(--color-border) p-4">
      <legend className="px-1 text-xs text-(--color-muted)">mock 설정</legend>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={deadlineId} className="text-xs text-(--color-muted)">
          결제 기한
        </label>
        <select
          id={deadlineId}
          value={selected.paymentDeadline}
          onChange={(event) => select({ paymentDeadline: event.target.value as PaymentDeadlineId })}
          className="rounded-(--radius-md) border border-(--color-border) px-3 py-2 text-sm"
        >
          {paymentDeadlines.map((deadline) => (
            <option key={deadline.id} value={deadline.id}>
              {deadline.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={outcomeId} className="text-xs text-(--color-muted)">
          주문 결과
        </label>
        <select
          id={outcomeId}
          value={selected.orderOutcome}
          onChange={(event) => select({ orderOutcome: event.target.value as OrderOutcomeId })}
          className="rounded-(--radius-md) border border-(--color-border) px-3 py-2 text-sm"
        >
          {orderOutcomes.map((outcome) => (
            <option key={outcome.id} value={outcome.id}>
              {outcome.label}
            </option>
          ))}
        </select>
      </div>
    </fieldset>
  )
}
