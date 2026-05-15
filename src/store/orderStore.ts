import { create } from 'zustand'

export interface MockOrderItem {
  productId: number
  productName: string
  size: string
  quantity: number
  price: number
}

export interface MockOrder {
  orderId: string
  items: MockOrderItem[]
  totalPrice: number
  status: 'PAID' | 'CANCELLED'
  createdAt: string
}

interface OrderState {
  orders: MockOrder[]
  addOrder: (items: MockOrderItem[]) => void
  cancelOrder: (orderId: string) => void
}

export const useOrderStore = create<OrderState>((set) => ({
  orders: [],

  addOrder: (items) => {
    const totalPrice = items.reduce((sum, item) => sum + item.price * item.quantity, 0)
    const order: MockOrder = {
      orderId: crypto.randomUUID(),
      items,
      totalPrice,
      status: 'PAID',
      createdAt: new Date().toISOString(),
    }
    set((state) => ({ orders: [order, ...state.orders] }))
  },

  cancelOrder: (orderId) => {
    set((state) => ({
      orders: state.orders.map((o) =>
        o.orderId === orderId ? { ...o, status: 'CANCELLED' } : o,
      ),
    }))
  },
}))
