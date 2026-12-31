export const ADMIN_PRODUCTS_PATH = '/admin/products'
export const NEW_ADMIN_PRODUCT_PATH = `${ADMIN_PRODUCTS_PATH}/new`

export const adminProductPath = (productId: number) => `${ADMIN_PRODUCTS_PATH}/${productId}`
