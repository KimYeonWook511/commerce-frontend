import { useEffect, useRef, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import {
  PRODUCT_STATUSES,
  type AdminProduct,
  type AdminProductInput,
  type ProductStatus,
} from '../../api/admin/products'
import { CHECK_INPUT_MESSAGE, isBlank } from '../auth/authForm'
import Button from '../ui/Button'
import Input from '../ui/Input'
import Select from '../ui/Select'
import Textarea from '../ui/Textarea'
import { PRODUCT_STATUS_LABELS } from './productStatus'
import type { SaveResult } from './useChangeResult'

interface ProductFormValues {
  name: string
  price: string
  /** 고르지 않았으면 빈 문자열이다 */
  status: ProductStatus | ''
  description: string
  imageUrl: string
}

/** 화면에 놓인 순서다. */
const FIELDS = ['name', 'price', 'status', 'description', 'imageUrl'] as const satisfies (keyof ProductFormValues)[]

const EMPTY_VALUES: ProductFormValues = { name: '', price: '', status: '', description: '', imageUrl: '' }

const toValues = ({ name, price, status, description, imageUrl }: AdminProduct): ProductFormValues => ({
  name,
  price: String(price),
  status,
  description: description ?? '',
  imageUrl: imageUrl ?? '',
})

/** 보내기 전 검사를 통과한 값만 받는다. */
const toInput = ({ name, price, status, description, imageUrl }: ProductFormValues): AdminProductInput => ({
  name,
  price: Number(price.trim()),
  status: status as ProductStatus,
  ...(!isBlank(description) && { description }),
  ...(!isBlank(imageUrl) && { imageUrl }),
})

const checkPrice = (value: string) => {
  const price = value.trim()
  if (price === '') return '가격을 입력해 주세요'
  return /^[0-9]+$/.test(price) || '가격은 숫자로만 입력해 주세요'
}

interface ProductFormProps {
  /** 처음에만 읽는다. 그 뒤에 바뀌어도 적던 값을 바꾸지 않는다. 없으면 빈칸으로 시작한다 */
  product?: AdminProduct
  /** 처리하는 동안 모든 칸과 버튼을 막는다 */
  isSending: boolean
  /** 같은 화면의 다른 변경을 처리하는 동안이나, 등록한 뒤 화면이 바뀌기 전에도 막는다 */
  isBlocked?: boolean
  submitLabel: string
  /** 칸을 가리키지 않는 안내 */
  notice: ReactNode
  onNoticeChange: (notice: ReactNode) => void
  /** 화면에 보일 결과가 없으면 `null`을 돌려준다 */
  onSubmit: (input: AdminProductInput) => Promise<SaveResult | null>
}

export default function ProductForm({
  product,
  isSending,
  isBlocked = false,
  submitLabel,
  notice,
  onNoticeChange,
  onSubmit,
}: ProductFormProps) {
  const isDisabled = isSending || isBlocked
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<ProductFormValues>({ defaultValues: product ? toValues(product) : EMPTY_VALUES })

  /** 서버가 거부해 초점을 옮길 칸. 막힌 칸에는 초점이 가지 않아 칸이 다시 열릴 때까지 둔다 */
  const rejectedFieldRef = useRef<keyof ProductFormValues | null>(null)
  useEffect(() => {
    if (isDisabled || rejectedFieldRef.current === null) return
    setFocus(rejectedFieldRef.current)
    rejectedFieldRef.current = null
  })

  const submit = async (values: ProductFormValues) => {
    const result = await onSubmit(toInput(values))
    if (result?.kind === 'succeeded') {
      reset(toValues(result.product))
    } else if (result?.kind === 'rejected') {
      const rejected = FIELDS.filter((field) => result.reasons[field])
      if (rejected.length === 0) {
        onNoticeChange(<p>{CHECK_INPUT_MESSAGE}</p>)
        return
      }
      rejected.forEach((field) => setError(field, { message: result.reasons[field] }))
      rejectedFieldRef.current = rejected[0]
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        onNoticeChange(null)
        void handleSubmit(submit)(event)
      }}
      className="flex flex-col gap-4"
    >
      <Input
        label="상품 이름"
        type="text"
        disabled={isDisabled}
        error={errors.name?.message}
        {...register('name', { validate: (value) => !isBlank(value) || '상품 이름을 입력해 주세요' })}
      />
      <Input
        label="가격(원)"
        type="text"
        inputMode="numeric"
        disabled={isDisabled}
        error={errors.price?.message}
        {...register('price', { validate: checkPrice })}
      />
      <Select
        label="판매 상태"
        disabled={isDisabled}
        error={errors.status?.message}
        {...register('status', { required: '판매 상태를 선택해 주세요' })}
      >
        <option value="">선택해 주세요</option>
        {PRODUCT_STATUSES.map((status) => (
          <option key={status} value={status}>
            {PRODUCT_STATUS_LABELS[status]}
          </option>
        ))}
      </Select>
      <Textarea
        label="설명"
        rows={6}
        disabled={isDisabled}
        error={errors.description?.message}
        {...register('description')}
      />
      <Input
        label="대표 사진 주소"
        type="text"
        inputMode="url"
        disabled={isDisabled}
        error={errors.imageUrl?.message}
        {...register('imageUrl')}
      />
      {notice && (
        <div role="alert" className="rounded-(--radius-md) bg-(--color-surface) p-4 text-sm">
          {notice}
        </div>
      )}
      <Button type="submit" loading={isSending} disabled={isBlocked}>
        {submitLabel}
      </Button>
    </form>
  )
}
