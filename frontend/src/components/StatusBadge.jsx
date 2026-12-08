const STYLES = {
  Processing: 'bg-blue-100 text-blue-900',
  Shipped: 'bg-indigo-100 text-indigo-900',
  Delivered: 'bg-emerald-100 text-emerald-900',
  Cancelled: 'bg-red-100 text-red-900',
}

// A small colored label for an order status.
export default function StatusBadge({ status }) {
  return (
    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${STYLES[status] || 'bg-slate-100 text-slate-800'}`}>
      {status}
    </span>
  )
}