export const ADMIN_PRODUCTS_PATH = '/admin/products'
export const NEW_ADMIN_PRODUCT_PATH = `${ADMIN_PRODUCTS_PATH}/new`

export const adminProductPath = (productId: number) => `${ADMIN_PRODUCTS_PATH}/${productId}`

export const ADMIN_REFUNDS_PATH = '/admin/refunds'

export const adminRefundsPath = (page: number) =>
  page === 1 ? ADMIN_REFUNDS_PATH : `${ADMIN_REFUNDS_PATH}?page=${page}`
