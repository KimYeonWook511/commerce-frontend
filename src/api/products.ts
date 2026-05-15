import apiClient from './client'

export interface Product {
  productId: number
  name: string
  price: number
  description: string
  status: string
  stockQuantity?: number
}

export const getProducts = async (): Promise<Product[]> => {
  const res = await apiClient.get('/products')
  return res.data.data
}

export const getProduct = async (productId: number): Promise<Product> => {
  const res = await apiClient.get(`/products/${productId}`)
  return res.data.data
}
