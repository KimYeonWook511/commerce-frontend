import { createBrowserRouter, type RouteObject } from 'react-router-dom'
import PrivateRoute from './guards/PrivateRoute'
import AdminRoute from './guards/AdminRoute'
import GuestRoute from './guards/GuestRoute'
import ProductListPage from '../pages/products/ProductListPage'
import ProductDetailPage from '../pages/products/ProductDetailPage'
import LoginPage from '../pages/auth/LoginPage'
import SignupPage from '../pages/auth/SignupPage'
import CartPage from '../pages/cart/CartPage'
import OrdersPage from '../pages/orders/OrdersPage'
import OrderDetailPage from '../pages/orders/OrderDetailPage'
import CancelResultPage from '../pages/orders/CancelResultPage'
import OrderSheetPage from '../pages/orders/OrderSheetPage'
import PaymentPage from '../pages/payments/PaymentPage'
import PaymentResultPage from '../pages/payments/PaymentResultPage'
import AdminProductCreatePage from '../pages/admin/AdminProductCreatePage'
import AdminProductDetailPage from '../pages/admin/AdminProductDetailPage'
import AdminProductsPage from '../pages/admin/AdminProductsPage'
import AdminStocksPage from '../pages/admin/AdminStocksPage'
import NotFoundPage from '../pages/NotFoundPage'
import ErrorPage from '../pages/ErrorPage'
import AuthRoot from '../components/auth/AuthRoot'
import { LOGIN_PATH, SIGNUP_PATH } from '../components/auth/returnTo'
import { CART_PATH } from '../components/cart/paths'
import { ORDER_SHEET_PATH } from '../components/order/orderSheet'

/** 화면을 그리다 난 오류는 안쪽 route의 오류 화면이 받는다. 그동안에도 `AuthRoot`는 남아 로그인을 다시 확인하지 않는다. */
export const routes: RouteObject[] = [
  {
    element: <AuthRoot />,
    children: [
      {
        errorElement: <ErrorPage />,
        children: [
          { path: '/', element: <ProductListPage /> },
          { path: '/products/:productId', element: <ProductDetailPage /> },
          {
            element: <GuestRoute />,
            children: [
              { path: LOGIN_PATH, element: <LoginPage /> },
              { path: SIGNUP_PATH, element: <SignupPage /> },
            ],
          },
          {
            element: <PrivateRoute />,
            children: [
              { path: CART_PATH, element: <CartPage /> },
              { path: '/orders', element: <OrdersPage /> },
              { path: '/orders/:orderId', element: <OrderDetailPage /> },
              { path: '/orders/:orderId/cancel-result', element: <CancelResultPage /> },
              { path: ORDER_SHEET_PATH, element: <OrderSheetPage /> },
              { path: '/orders/:orderId/payment', element: <PaymentPage /> },
              { path: '/orders/:orderId/payments/:paymentNumber', element: <PaymentResultPage /> },
            ],
          },
          {
            element: <AdminRoute />,
            children: [
              { path: '/admin/products', element: <AdminProductsPage /> },
              { path: '/admin/products/new', element: <AdminProductCreatePage /> },
              { path: '/admin/products/:productId', element: <AdminProductDetailPage /> },
              { path: '/admin/stocks', element: <AdminStocksPage /> },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]

const router = createBrowserRouter(routes)

export default router
