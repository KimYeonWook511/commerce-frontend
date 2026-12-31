import type { AdminProduct, ProductStatus } from '../../api/admin/products'
import Badge from '../ui/Badge'
import { PRODUCT_STATUS_LABELS } from './productStatus'

const STATUS_VARIANTS = {
  ON_SALE: 'success',
  SOLD_OUT: 'danger',
  STOPPED: 'default',
} as const satisfies Record<ProductStatus, unknown>

/** 운영자가 고른 판매 상태다. 판매 중인데 재고가 없어 구매자에게 품절로 보이면 그것도 함께 보인다. */
export default function ProductStatusBadges({ status, soldOut }: Pick<AdminProduct, 'status' | 'soldOut'>) {
  return (
    <>
      <Badge variant={STATUS_VARIANTS[status]}>{PRODUCT_STATUS_LABELS[status]}</Badge>
      {status === 'ON_SALE' && soldOut && <Badge variant="danger">품절로 보임</Badge>}
    </>
  )
}
