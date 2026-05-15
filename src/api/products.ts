import apiClient from './client'

export interface Product {
  productId: number
  name: string
  price: number
  description: string
  status: string
  stockQuantity?: number
  imageUrl: string
  category: '상의' | '하의' | '아우터' | '가방' | '신발'
  sizes: string[]
}

export const getProducts = async (): Promise<Product[]> => {
  const res = await apiClient.get('/products')
  return res.data.data
}

export const getProduct = async (productId: number): Promise<Product> => {
  const res = await apiClient.get(`/products/${productId}`)
  return res.data.data
}
