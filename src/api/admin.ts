import apiClient from './client'

export interface CreateProductRequest {
  name: string
  price: number
  description: string
}

export interface UpdateProductRequest {
  name?: string
  price?: number
  description?: string
}

export const createProduct = async (body: CreateProductRequest) => {
  const res = await apiClient.post('/admin/products', body)
  return res.data.data
}

export const updateProduct = async (productId: number, body: UpdateProductRequest) => {
  const res = await apiClient.patch(`/admin/products/${productId}`, body)
  return res.data.data
}

export const deleteProduct = async (productId: number) => {
  await apiClient.delete(`/admin/products/${productId}`)
}

export const createStock = async (productId: number, quantity: number) => {
  const res = await apiClient.post(`/admin/products/${productId}/stock`, { quantity })
  return res.data.data
}

export const increaseStock = async (productId: number, quantity: number) => {
  const res = await apiClient.post(`/admin/products/${productId}/stock/increase`, { quantity })
  return res.data.data
}

export const decreaseStock = async (productId: number, quantity: number) => {
  const res = await apiClient.post(`/admin/products/${productId}/stock/decrease`, { quantity })
  return res.data.data
}

export const getStockHistories = async (productId: number) => {
  const res = await apiClient.get(`/admin/products/${productId}/stock/histories`)
  return res.data.data
}
