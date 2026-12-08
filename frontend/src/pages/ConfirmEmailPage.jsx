import { Link, useParams } from 'react-router-dom'
import OrderDetails from '../components/OrderDetails.jsx'
import { CheckCircleIcon } from '../components/icons.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useAsync } from '../hooks/useAsync.js'
import { getOrderById } from '../services/orderService.js'

// Shown right after an order was placed.
export default function OrderConfirmationPage() {
  const { orderId } = useParams()
  const { user, isAdmin } = useAuth()
  const { data: order, loading, error } = useAsync(() => getOrderById(orderId, { userId: user.id, isAdmin }), [orderId])

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6" aria-live="polite">
        <p className="text-slate-600">Loading your order…</p>
      </div>
    )
  }

  if (error) {
    const notFound = error.status === 404
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
        <h1 className="text-2xl font-bold text-slate-900">{notFound ? 'Order not found' : 'Something went wrong'}</h1>
        <p className="mt-2 text-slate-600">
          {notFound ? 'We could not find an order with this number.' : 'Your order could not be loaded. Please try again later.'}
        </p>
        <Link to="/" className="mt-6 inline-block rounded-lg bg-brand-600 px-5 py-2.5 font-semibold text-white hover:bg-brand-700">
          Back to home
        </Link>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="text-center">
        <CheckCircleIcon className="mx-auto h-16 w-16 text-emerald-600" />
        <h1 className="mt-4 text-3xl font-bold text-slate-900">Thank you for your order!</h1>
        <p className="mt-2 text-slate-600">Your order has been placed.</p>
      </div>

      <div className="mt-8">
        <OrderDetails order={order} />
      </div>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to="/products" className="inline-flex h-12 items-center rounded-lg bg-brand-600 px-6 font-semibold text-white hover:bg-brand-700">
          Continue shopping
        </Link>
        <Link
          to="/account/orders"
          className="inline-flex h-12 items-center rounded-lg border border-slate-300 bg-white px-6 font-semibold text-slate-800 hover:bg-slate-50"
        >
          View my orders
        </Link>
      </div>
    </div>
  )
}