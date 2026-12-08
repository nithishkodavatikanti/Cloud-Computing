import { Link } from 'react-router-dom'
import ProductImage from './ProductImage.jsx'
import { formatPrice } from '../utils/format.js'
import { LOW_STOCK } from '../utils/stock.js'

// One product in a grid. The whole card links to the product details page.
export default function ProductCard({ product }) {
  const soldOut = product.stock <= 0
  const lowStock = !soldOut && product.stock <= LOW_STOCK

  return (
    <Link
      to={`/products/${product.id}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
    >
      <div className="relative">
        <ProductImage product={product} className="aspect-4/3 w-full" />
        {soldOut && (
          <span className="absolute left-3 top-3 rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white">
            Out of stock
          </span>
        )}
        {lowStock && (
          <span className="absolute left-3 top-3 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
            Only {product.stock} left
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{product.category}</span>
        <h3 className="line-clamp-2 font-semibold text-slate-900">{product.name}</h3>
        <p className="mt-auto pt-2 text-lg font-bold text-slate-900">{formatPrice(product.price)}</p>
      </div>
    </Link>
  )
}