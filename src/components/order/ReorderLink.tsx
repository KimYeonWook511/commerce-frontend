import { Link } from 'react-router-dom'
import { ORDER_SHEET_PATH, type OrderSheetState } from './orderSheet'

/** 결제할 수 없게 된 주문의 상품·수량·주문 경로로 채운 주문서를 연다. */
export default function ReorderLink({ reorder }: { reorder: OrderSheetState }) {
  return (
    <Link to={ORDER_SHEET_PATH} state={reorder} className="font-medium underline">
      다시 주문하기
    </Link>
  )
}
