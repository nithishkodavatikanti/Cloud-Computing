import { Link } from 'react-router-dom'
import ProductCard from './ProductCard.jsx'
import { useAsync } from '../hooks/useAsync.js'

// Gray placeholder shown while products are loading
export function CardSkeleton() {
  return (
    <div className="animate-pulse overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-hidden="true">
      <div className="aspect-4/3 bg-slate-200" />
      <div className="space-y-3 p-4">
        <div className="h-3 w-1/3 rounded bg-slate-200" />
        <div className="h-4 w-3/4 rounded bg-slate-200" />
        <div className="h-5 w-1/4 rounded bg-slate-200" />
      </div>
    </div>
  )
}

// A titled row of product cards. `fetcher` is a function that returns a list of products.
export default function ProductSection({ title, subtitle, fetcher, viewAllTo }) {
  const { data, loading, error } = useAsync(fetcher, [])

  // Nothing to show (for example, a product with no related products)
  if (!loading && !error && data?.length === 0) return null

  return (
    <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-1 text-slate-600">{subtitle}</p>}
        </div>
        {viewAllTo && (
          <Link to={viewAllTo} className="shrink-0 text-sm font-semibold text-brand-700 hover:underline">
            View all
          </Link>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">
          Could not load products. Please try again later.
        </p>
      )}

      <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
        {loading && Array.from({ length: 4 }, (_, index) => <CardSkeleton key={index} />)}
        {data?.map((product) => <ProductCard key={product.id} product={product} />)}
      </div>
    </section>
  )
}