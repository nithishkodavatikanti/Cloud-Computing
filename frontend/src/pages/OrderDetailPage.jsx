import { Link, useParams } from 'react-router-dom'
import OrderDetails from '../components/OrderDetails.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useAsync } from '../hooks/useAsync.js'
import { getOrderById } from '../services/orderService.js'

// One past order, opened from the order history.
export default function OrderDetailPage() {
  const { orderId } = useParams()
  const { user, isAdmin } = useAuth()
  const { data: order, loading, error } = useAsync(() => getOrderById(orderId, { userId: user.id, isAdmin }), [orderId])

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Link to="/account/orders" className="text-sm font-semibold text-brand-700 hover:underline">
        ← Back to my orders
      </Link>

      {loading && (
        <p className="mt-8 text-center text-slate-600" aria-live="polite">
          Loading order…
        </p>
      )}

      {error && (
        <div className="mt-10 text-center">
          <h1 className="text-2xl font-bold text-slate-900">{error.status === 404 ? 'Order not found' : 'Something went wrong'}</h1>
          <p className="mt-2 text-slate-600">
            {error.status === 404 ? 'We could not find an order with this number.' : 'The order could not be loaded. Please try again later.'}
          </p>
        </div>
      )}

      {order && (
        <>
          <h1 className="mt-4 text-3xl font-bold text-slate-900">Order {order.id}</h1>
          <div className="mt-6">
            <OrderDetails order={order} />
          </div>
        </>
      )}
    </div>
  )
}