import { useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import type { AdminStockChange, AdminStockRejectionReasons, StockChangeDirection } from '../../api/admin/stocks'
import { contentOf, withTrimmedMemo } from '../../hooks/admin/useAdminStock'
import Button from '../ui/Button'
import ConfirmDialog from '../ui/ConfirmDialog'
import Input from '../ui/Input'
import Select from '../ui/Select'
import {
  CONFIRM_TITLES,
  DIRECTION_LABELS,
  QUANTITY_LABEL,
  STOCK_REASON_LABELS,
  rejectedMessageOf,
} from './stockText'
import type { StockSectionState } from './useStockSection'

interface StockChangeFormValues {
  direction: StockChangeDirection
  reason: AdminStockChange['reason']
  quantity: string
  memo: string
}

const DIRECTIONS = ['increase', 'decrease'] as const satisfies StockChangeDirection[]

/** 고를 수 있는 사유다. 처음 것이 골라진다. */
const REASONS: { [D in StockChangeDirection]: Extract<AdminStockChange, { direction: D }>['reason'][] } = {
  increase: ['INBOUND', 'ADJUSTMENT'],
  decrease: ['DISPOSAL', 'ADJUSTMENT'],
}

/** 서버가 거부한 이유를 보일 칸. 화면에 놓인 순서다 */
const REJECTED_FIELDS = ['quantity', 'memo'] as const satisfies (keyof AdminStockRejectionReasons)[]

const checkQuantity = (value: string) => {
  const quantity = value.trim()
  if (quantity === '') return '변경 수량을 입력해 주세요'
  return /^[0-9]+$/.test(quantity) || '변경 수량은 숫자로만 입력해 주세요'
}

/** 칸에 적힌 변경이다. 변경 수량을 보낼 수 없으면 `null`이다. */
const toChange = ({ direction, reason, quantity, memo }: StockChangeFormValues): AdminStockChange | null => {
  if (checkQuantity(quantity) !== true) return null
  // 사유는 늘리기·줄이기를 바꿀 때마다 그쪽의 것으로 바뀐다.
  return withTrimmedMemo({ direction, reason, quantity: Number(quantity.trim()), memo } as AdminStockChange)
}

function ChangeSummary({ productName, change }: { productName: string; change: AdminStockChange }) {
  const rows = [
    ['사유', STOCK_REASON_LABELS[change.reason]],
    [QUANTITY_LABEL, `${change.quantity.toLocaleString()}개`],
    ...(change.memo ? [['메모', change.memo]] : []),
  ]

  return (
    <>
      <p className="break-words font-medium">{productName}</p>
      <dl className="mt-2 flex flex-col gap-1">
        {rows.map(([name, value]) => (
          <div key={name} className="flex gap-3">
            <dt className="w-16 shrink-0 text-(--color-muted)">{name}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

interface StockChangeFormProps {
  section: StockSectionState
  /** 확인 창과 화면을 떠난 뒤의 알림에 보일 상품 이름 */
  productName: string
  /** 상품을 삭제하는 동안 모든 칸과 버튼을 막는다 */
  isBlocked: boolean
}

/** 늘리기와 줄이기가 칸 한 벌을 함께 쓴다. 답을 기다리는 동안에도 다른 변경을 적어 보낼 수 있게 칸을 막지 않는다. */
export default function StockChangeForm({ section, productName, isBlocked }: StockChangeFormProps) {
  const { change: changeStock, isSending, notices, addRefusal } = section
  const {
    register,
    handleSubmit,
    control,
    getValues,
    setValue,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<StockChangeFormValues>({
    defaultValues: { direction: 'increase', reason: REASONS.increase[0], quantity: '', memo: '' },
  })
  const [direction, reason, quantity, memo] = useWatch({ control, name: ['direction', 'reason', 'quantity', 'memo'] })
  const typed = toChange({ direction, reason, quantity, memo })
  const directionField = register('direction', {
    onChange: () => setValue('reason', REASONS[getValues('direction')][0]),
  })
  const formRef = useRef<HTMLFormElement>(null)
  /** 확인 창을 연 때의 내용. 창이 닫혀 있으면 `null`이다 */
  const [confirming, setConfirming] = useState<AdminStockChange | null>(null)

  /** 상품 정보처럼 이 폼 밖의 칸을 적고 있는지 */
  const isTypingElsewhere = () => {
    const focused = document.activeElement
    return focused?.matches('input, select, textarea') === true && !formRef.current?.contains(focused)
  }

  const send = async (change: AdminStockChange) => {
    const result = await changeStock(change, productName)
    if (!result) return
    const current = toChange(getValues())
    const isStillTyped = current !== null && contentOf(current) === contentOf(change)

    if (result.kind === 'succeeded') {
      if (!isStillTyped) return
      setValue('quantity', '')
      setValue('memo', '')
      return
    }

    const rejected = REJECTED_FIELDS.filter((field) => result.reasons[field])
    if (!isStillTyped || rejected.length === 0) {
      addRefusal(change, result.isEarlierUnknown, rejectedMessageOf(result.reasons))
      return
    }
    addRefusal(change, result.isEarlierUnknown)
    rejected.forEach((field) => setError(field, { message: result.reasons[field] }))
    if (!isTypingElsewhere()) setFocus(rejected[0])
  }

  return (
    <>
      <form
        ref={formRef}
        noValidate
        onSubmit={(event) => void handleSubmit((values) => setConfirming(toChange(values)))(event)}
        className="mt-5 flex flex-col gap-4"
      >
        <fieldset className="flex gap-5">
          <legend className="sr-only">늘리기·줄이기</legend>
          {DIRECTIONS.map((value) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
              <input
                type="radio"
                value={value}
                disabled={isBlocked}
                className="size-4 accent-(--color-primary)"
                {...directionField}
              />
              {DIRECTION_LABELS[value]}
            </label>
          ))}
        </fieldset>
        {/* 고를 수 있는 사유가 바뀐 뒤에도 고른 사유가 보이도록 `value`를 준다. */}
        <Select label="사유" disabled={isBlocked} {...register('reason')} value={reason}>
          {REASONS[direction].map((value) => (
            <option key={value} value={value}>
              {STOCK_REASON_LABELS[value]}
            </option>
          ))}
        </Select>
        <Input
          label={QUANTITY_LABEL}
          type="text"
          inputMode="numeric"
          disabled={isBlocked}
          error={errors.quantity?.message}
          {...register('quantity', { validate: checkQuantity })}
        />
        <Input
          label="메모(선택)"
          type="text"
          disabled={isBlocked}
          error={errors.memo?.message}
          {...register('memo')}
        />
        {notices.map(({ content, message }) => (
          <p
            key={content}
            role="alert"
            className="break-words rounded-(--radius-md) bg-(--color-surface) p-4 text-sm"
          >
            {message}
          </p>
        ))}
        <Button type="submit" loading={typed !== null && isSending(typed)} disabled={isBlocked}>
          {DIRECTION_LABELS[direction]}
        </Button>
      </form>
      {confirming && (
        <ConfirmDialog
          title={CONFIRM_TITLES[confirming.direction]}
          confirmLabel={DIRECTION_LABELS[confirming.direction]}
          onConfirm={() => void send(confirming)}
          onClose={() => setConfirming(null)}
        >
          <ChangeSummary productName={productName} change={confirming} />
        </ConfirmDialog>
      )}
    </>
  )
}
