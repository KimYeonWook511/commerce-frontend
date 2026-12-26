import type { Answer } from './authServer'

export const GET_CART = { method: 'GET', path: '/cart' }
export const ADD_CART_ITEM = { method: 'POST', path: '/cart/items' }
export const CHANGE_CART_ITEM_QUANTITY = { method: 'PATCH', path: /^\/cart\/items\/\d+$/ }
export const REMOVE_CART_ITEMS = { method: 'DELETE', path: '/cart/items' }

const STATUS_OF_CODE: Record<string, number> = {
  INVALID_REQUEST: 400,
  CART_QUANTITY_OUT_OF_RANGE: 400,
  UNAUTHORIZED: 401,
  CART_ITEM_NOT_FOUND: 404,
  INTERNAL_ERROR: 500,
}

/** 거부와 서버 오류다. 표에 없는 `code`는 409다. */
export const cartErrorAnswer = (code: string): Answer => ({
  status: STATUS_OF_CODE[code] ?? 409,
  body: { code, message: '요청 실패', data: null },
})

const success = (status: number, data: unknown): Answer => ({ status, body: { code: 'SUCCESS', message: '성공', data } })

export const cartAnswer = (cart: unknown) => success(200, cart)
export const addedCartItemAnswer = (change: unknown) => success(201, change)
export const changedCartItemAnswer = (change: unknown) => success(200, change)
export const removedCartItemsAnswer = (count: unknown) => success(200, count)
