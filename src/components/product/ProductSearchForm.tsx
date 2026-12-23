import { useForm } from 'react-hook-form'
import Button from '../ui/Button'
import Input from '../ui/Input'

interface ProductSearchFormProps {
  /** 주소의 검색어. 바뀌면 칸도 바뀐다 */
  keyword: string
  /** 검색어가 거부된 이유 */
  error?: string
  onSearch: (keyword: string) => void
}

export default function ProductSearchForm({ keyword, error, onSearch }: ProductSearchFormProps) {
  const { register, handleSubmit } = useForm({ defaultValues: { keyword }, values: { keyword } })

  return (
    <form
      role="search"
      onSubmit={(event) => void handleSubmit((values) => onSearch(values.keyword))(event)}
      className="flex flex-1 items-start gap-2"
    >
      <div className="min-w-0 flex-1">
        <Input
          type="text"
          enterKeyHint="search"
          aria-label="검색어"
          placeholder="상품 이름으로 찾기"
          error={error}
          {...register('keyword')}
        />
      </div>
      <Button type="submit" className="shrink-0">
        검색
      </Button>
    </form>
  )
}
