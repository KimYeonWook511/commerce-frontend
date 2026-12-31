import { Link } from 'react-router-dom'
import { ADMIN_PRODUCTS_PATH } from './paths'

/** 적은 값이 남도록 목록을 새 탭으로 연다. 보던 조건으로 열면 찾는 상품이 걸러질 수 있어 조건 없이 연다. */
export default function UnknownResultNotice({ message }: { message: string }) {
  return (
    <>
      <p>{message}</p>
      <Link to={ADMIN_PRODUCTS_PATH} target="_blank" className="mt-2 inline-block font-medium underline">
        상품 목록 열기
      </Link>
    </>
  )
}
