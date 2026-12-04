import { createBrowserRouter } from 'react-router-dom'
import PrivateRoute from './guards/PrivateRoute'
import AdminRoute from './guards/AdminRoute'
import ProductListPage from '../pages/products/ProductListPage'
import ProductDetailPage from '../pages/products/ProductDetailPage'
import LoginPage from '../pages/auth/LoginPage'
import SignupPage from '../pages/auth/SignupPage'
import OrdersPage from '../pages/orders/OrdersPage'
import PaymentPage from '../pages/payments/PaymentPage'
import PaymentResultPage from '../pages/payments/PaymentResultPage'
import AdminProductsPage from '../pages/admin/AdminProductsPage'
import AdminStocksPage from '../pages/admin/AdminStocksPage'
import NotFoundPage from '../pages/NotFoundPage'

const router = createBrowserRouter([
  { path: '/', element: <ProductListPage /> },
  { path: '/products/:productId', element: <ProductDetailPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/signup', element: <SignupPage /> },
  {
    element: <PrivateRoute />,
    children: [
      { path: '/orders', element: <OrdersPage /> },
      { path: '/orders/:orderId/payment', element: <PaymentPage /> },
      { path: '/orders/:orderId/payments/:paymentNumber', element: <PaymentResultPage /> },
    ],
  },
  {
    element: <AdminRoute />,
    children: [
      { path: '/admin/products', element: <AdminProductsPage /> },
      { path: '/admin/stocks', element: <AdminStocksPage /> },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
])

export default router
