import { lazy } from 'react'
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
import NotFoundPage from '../pages/NotFoundPage'
import ErrorPage from '../pages/ErrorPage'
import AuthRoot from '../components/auth/AuthRoot'
import { LOGIN_PATH, SIGNUP_PATH } from '../components/auth/returnTo'
import { CART_PATH } from '../components/cart/paths'
import { ORDER_SHEET_PATH } from '../components/order/orderSheet'
import { AdminErrorPage, AdminLoading } from './AdminLoading'
import { AdminLoadError } from './adminLoadError'

/** 관리자 화면은 처음 그릴 때 내려받는다. 하나로 묶어, 한 번 내려받으면 다른 관리자 화면은 기다리지 않는다. */
// eslint-disable-next-line react-refresh/only-export-components -- 경로 표라서 고치면 어차피 페이지를 다시 연다.
const AdminPage = lazy(async () => {
  const pages = await import('../pages/admin').catch((error: unknown) => {
    throw new AdminLoadError(error)
  })
  return {
    default: ({ name }: { name: keyof typeof pages }) => {
      const Page = pages[name]
      return <Page />
    },
  }
})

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
              {
                element: <AdminLoading />,
                errorElement: <AdminErrorPage />,
                children: [
                  { path: '/admin/products', element: <AdminPage name="AdminProductsPage" /> },
                  { path: '/admin/products/new', element: <AdminPage name="AdminProductCreatePage" /> },
                  { path: '/admin/products/:productId', element: <AdminPage name="AdminProductDetailPage" /> },
                  { path: '/admin/refunds', element: <AdminPage name="AdminRefundsPage" /> },
                ],
              },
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
