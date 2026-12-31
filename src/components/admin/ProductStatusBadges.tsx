import type { AdminProduct, ProductStatus } from '../../api/admin/products'
import Badge from '../ui/Badge'

const STATUS_BADGES = {
  ON_SALE: { label: '판매 중', variant: 'success' },
  SOLD_OUT: { label: '품절', variant: 'danger' },
  STOPPED: { label: '판매 중지', variant: 'default' },
} as const satisfies Record<ProductStatus, unknown>

/** 운영자가 고른 판매 상태다. 판매 중인데 재고가 없어 구매자에게 품절로 보이면 그것도 함께 보인다. */
export default function ProductStatusBadges({ status, soldOut }: Pick<AdminProduct, 'status' | 'soldOut'>) {
  const { label, variant } = STATUS_BADGES[status]

  return (
    <>
      <Badge variant={variant}>{label}</Badge>
      {status === 'ON_SALE' && soldOut && <Badge variant="danger">품절로 보임</Badge>}
    </>
  )
}
