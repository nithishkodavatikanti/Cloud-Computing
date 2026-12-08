import { Routes, Route } from 'react-router-dom'
import MainLayout from '../layouts/MainLayout.jsx'
import RequireAuth from '../components/RequireAuth.jsx'
import HomePage from '../pages/HomePage.jsx'
import ProductListPage from '../pages/ProductListPage.jsx'
import ProductDetailPage from '../pages/ProductDetailPage.jsx'
import CartPage from '../pages/CartPage.jsx'
import CheckoutPage from '../pages/CheckoutPage.jsx'
import OrderConfirmationPage from '../pages/OrderConfirmationPage.jsx'
import OrderDetailPage from '../pages/OrderDetailPage.jsx'
import OrderHistoryPage from '../pages/OrderHistoryPage.jsx'
import ProfilePage from '../pages/ProfilePage.jsx'
import LoginPage from '../pages/LoginPage.jsx'
import RegisterPage from '../pages/RegisterPage.jsx'
import ConfirmEmailPage from '../pages/ConfirmEmailPage.jsx'
import ForgotPasswordPage from '../pages/ForgotPasswordPage.jsx'
import ResetPasswordPage from '../pages/ResetPasswordPage.jsx'
import AdminLayout from '../components/AdminLayout.jsx'
import AdminDashboardPage from '../pages/admin/AdminDashboardPage.jsx'
import AdminProductsPage from '../pages/admin/AdminProductsPage.jsx'
import AdminProductFormPage from '../pages/admin/AdminProductFormPage.jsx'
import AdminOrdersPage from '../pages/admin/AdminOrdersPage.jsx'
import AdminInventoryPage from '../pages/admin/AdminInventoryPage.jsx'
import AdminStatusPage from '../pages/admin/AdminStatusPage.jsx'
import AdminOrderDetailPage from '../pages/admin/AdminOrderDetailPage.jsx'
import PlaceholderPage from '../pages/PlaceholderPage.jsx'
import NotFoundPage from '../pages/NotFoundPage.jsx'

// All the pages of the website and their addresses.
export default function AppRoutes() {
  return (
    <Routes>
      {/* Administrators only. This area has its own layout, without the shop navbar and footer. */}
      <Route element={<RequireAuth role="admin" />}>
        <Route path="admin" element={<AdminLayout />}>
          <Route index element={<AdminDashboardPage />} />
          <Route path="products" element={<AdminProductsPage />} />
          <Route path="products/new" element={<AdminProductFormPage />} />
          <Route path="products/:id/edit" element={<AdminProductFormPage />} />
          <Route path="orders" element={<AdminOrdersPage />} />
          <Route path="orders/:orderId" element={<AdminOrderDetailPage />} />
          <Route path="inventory" element={<AdminInventoryPage />} />
          <Route path="status" element={<AdminStatusPage />} />
        </Route>
      </Route>

      <Route element={<MainLayout />}>
        {/* Public pages */}
        <Route index element={<HomePage />} />
        <Route path="products" element={<ProductListPage />} />
        <Route path="products/:id" element={<ProductDetailPage />} />
        <Route path="cart" element={<CartPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="confirm-email" element={<ConfirmEmailPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />

        {/* Pages for logged-in users */}
        <Route element={<RequireAuth />}>
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="order-confirmation/:orderId" element={<OrderConfirmationPage />} />
          <Route path="account" element={<ProfilePage />} />
          <Route path="account/orders" element={<OrderHistoryPage />} />
          <Route path="account/orders/:orderId" element={<OrderDetailPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}