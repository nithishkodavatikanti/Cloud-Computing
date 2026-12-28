import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import ProductImage from '../components/ProductImage.jsx'
import ProductSection from '../components/ProductSection.jsx'
import QuantitySelector from '../components/QuantitySelector.jsx'
import Reviews from '../components/Reviews.jsx'
import { useCart } from '../hooks/useCart.js'
import { ReturnIcon, TruckIcon } from '../components/icons.jsx'
import { FREE_SHIPPING_THRESHOLD, formatPrice, formatWholePrice } from '../utils/format.js'
import { LOW_STOCK } from '../utils/stock.js'
import { getProductById, getRelatedProducts } from '../services/productService.js'
import { useAsync } from '../hooks/useAsync.js'
import { trackEvent } from '../services/reviewService.js'

function DetailSkeleton() {
  return (
    <div className="grid animate-pulse gap-8 lg:grid-cols-2 lg:gap-12" aria-hidden="true">
      <div className="aspect-square rounded-2xl bg-slate-200" />
      <div className="space-y-4">
        <div className="h-4 w-1/4 rounded bg-slate-200" />
        <div className="h-8 w-3/4 rounded bg-slate-200" />
        <div className="h-8 w-1/3 rounded bg-slate-200" />
        <div className="h-24 rounded bg-slate-200" />
        <div className="h-12 w-1/2 rounded bg-slate-200" />
      </div>
    </div>
  )
}

function ProductDetails({ id }) {
  const { data: product, loading, error } = useAsync(() => getProductById(id), [id])
  const [quantity, setQuantity] = useState(1)
  const [message, setMessage] = useState('')
  const { addItem } = useCart()
  const productId = product?.id

  useEffect(() => {
    if (productId) trackEvent(productId, 'view') // counted in Cassandra for the admin analytics
  }, [productId])

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <DetailSkeleton />
      </div>
    )
  }

  if (error) {
    const notFound = error.status === 404
    return (
      <div className="mx-auto max-w-7xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <h1 className="text-2xl font-bold text-slate-900">{notFound ? 'Product not found' : 'Something went wrong'}</h1>
        <p className="mt-2 text-slate-600">
          {notFound ? 'This product does not exist or is no longer available.' : 'The product could not be loaded. Please try again later.'}
        </p>
        <Link to="/products" className="mt-6 inline-block rounded-lg bg-brand-600 px-5 py-2.5 font-semibold text-white hover:bg-brand-700">
          Back to shop
        </Link>
      </div>
    )
  }

  const soldOut = product.stock <= 0
  const lowStock = !soldOut && product.stock <= LOW_STOCK
  const categoryLink = `/products?category=${encodeURIComponent(product.category)}`

  return (
    <>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="mb-6 text-sm text-slate-600">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link to="/" className="hover:underline">Home</Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link to="/products" className="hover:underline">Shop</Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link to={categoryLink} className="hover:underline">{product.category}</Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="font-medium text-slate-900">{product.name}</li>
          </ol>
        </nav>

        <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
          <ProductImage product={product} className="aspect-square w-full rounded-2xl" iconClassName="h-24 w-24" />

          <div>
            <Link to={categoryLink} className="text-sm font-semibold uppercase tracking-wide text-brand-700 hover:underline">
              {product.category}
            </Link>
            <h1 className="mt-2 text-3xl font-bold text-slate-900">{product.name}</h1>
            <p className="mt-4 text-3xl font-bold text-slate-900">{formatPrice(product.price)}</p>

            <p className={`mt-3 font-medium ${soldOut ? 'text-red-700' : lowStock ? 'text-amber-800' : 'text-emerald-700'}`}>
              {soldOut ? 'Out of stock' : lowStock ? `Only ${product.stock} left in stock` : `In stock (${product.stock} available)`}
            </p>

            <p className="mt-6 leading-relaxed text-slate-700">{product.description}</p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <QuantitySelector value={quantity} onChange={setQuantity} max={product.stock} disabled={soldOut} />
              <button
                type="button"
                disabled={soldOut}
                onClick={() => {
                  const result = addItem(product, quantity)
                  if (result.added > 0) trackEvent(product.id, 'add_to_cart')
                  setMessage(
                    result.added > 0
                      ? `Added ${result.added} × ${product.name} to your cart.`
                      : `The maximum available quantity (${product.stock}) is already in your cart.`
                  )
                }}
                className="h-12 flex-1 rounded-lg bg-brand-600 px-6 font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-300 sm:flex-none sm:px-10"
              >
                {soldOut ? 'Out of stock' : 'Add to cart'}
              </button>
            </div>
            {message && (
              <p role="status" className="mt-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-900">
                {message}{' '}
                <Link to="/cart" className="font-semibold underline">
                  View cart
                </Link>
              </p>
            )}

            <ul className="mt-8 space-y-3 border-t border-slate-200 pt-6 text-sm text-slate-700">
              <li className="flex items-center gap-3">
                <TruckIcon className="h-5 w-5 text-brand-600" />
                Free shipping on orders over {formatWholePrice(FREE_SHIPPING_THRESHOLD)}
              </li>
              <li className="flex items-center gap-3">
                <ReturnIcon className="h-5 w-5 text-brand-600" />
                30-day returns
              </li>
            </ul>
          </div>
        </div>
      </div>

      <Reviews productId={product.id} />

      <ProductSection
        key={product.id}
        title="Similar products"
        subtitle="Found by comparing product descriptions (embeddings)"
        fetcher={() => getRelatedProducts(product, 4)}
        viewAllTo={categoryLink}
      />
    </>
  )
}

export default function ProductDetailPage() {
  const { id } = useParams()
  // key={id}: opening another product starts fresh (quantity back to 1, message cleared)
  return <ProductDetails key={id} id={id} />
}
