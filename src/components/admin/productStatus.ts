import type { ProductStatus } from '../../api/admin/products'

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  ON_SALE: '판매 중',
  SOLD_OUT: '품절',
  STOPPED: '판매 중지',
}
