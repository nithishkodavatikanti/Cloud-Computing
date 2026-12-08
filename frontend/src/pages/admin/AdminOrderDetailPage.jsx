import { Link, useParams } from 'react-router-dom'
import OrderDetails from '../../components/OrderDetails.jsx'
import { useAuth } from '../../hooks/useAuth.js'
import { useAsync } from '../../hooks/useAsync.js'
import { getOrderById } from '../../services/orderService.js'

// One order, opened by an administrator from the orders list or the dashboard.
export default function AdminOrderDetailPage() {
  const { orderId } = useParams()
  const { user, isAdmin } = useAuth()
  const { data: order, loading, error } = useAsync(() => getOrderById(orderId, { userId: user.id, isAdmin }), [orderId])

  return (
    <div className="max-w-3xl">
      <Link to="/admin/orders" className="text-sm font-semibold text-brand-700 hover:underline">
        ← Back to all orders
      </Link>

      {loading && <p className="mt-6 text-slate-600" aria-live="polite">Loading order...</p>}

      {error && (
        <p role="alert" className="mt-6 rounded-lg bg-red-50 p-4 text-red-700">
          {error.status === 404 ? 'This order does not exist.' : 'The order could not be loaded.'}
        </p>
      )}

      {order && (
        <>
          <h2 className="mt-4 text-2xl font-bold text-slate-900">Order {order.id}</h2>
          <div className="mt-4">
            <OrderDetails order={order} />
          </div>
        </>
      )}
    </div>
  )
}
