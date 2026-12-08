import { Link } from 'react-router-dom'
import ProductImage from '../components/ProductImage.jsx'
import QuantitySelector from '../components/QuantitySelector.jsx'
import { CartIcon } from '../components/icons.jsx'
import { useCart } from '../hooks/useCart.js'
import { FREE_SHIPPING_THRESHOLD, formatPrice } from '../utils/format.js'

export default function CartPage() {
  const { items, totals, setQuantity, removeItem, clearCart } = useCart()
  const { itemCount, subtotal, shipping, total, amountToFreeShipping } = totals

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-20 text-center sm:px-6 lg:px-8">
        <CartIcon className="mx-auto h-14 w-14 text-slate-400" />
        <h1 className="mt-6 text-2xl font-bold text-slate-900">Your cart is empty</h1>
        <p className="mt-2 text-slate-600">Looks like you have not added anything yet.</p>
        <Link
          to="/products"
          className="mt-6 inline-flex h-12 items-center rounded-lg bg-brand-600 px-6 font-semibold text-white hover:bg-brand-700"
        >
          Start shopping
        </Link>
      </div>
    )
  }

  const progress = Math.min(100, (subtotal / FREE_SHIPPING_THRESHOLD) * 100)

  const handleClear = () => {
    if (window.confirm('Remove all items from your cart?')) clearCart()
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex items-end justify-between gap-4">
        <h1 className="text-3xl font-bold text-slate-900">Shopping cart</h1>
        <button type="button" onClick={handleClear} className="text-sm font-medium text-slate-600 underline hover:text-slate-900">
          Clear cart
        </button>
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {items.map((item) => (
            <li key={item.id} className="flex gap-4 p-4 sm:p-5">
              <Link to={`/products/${item.id}`} className="shrink-0">
                <ProductImage product={item} className="h-20 w-20 rounded-lg sm:h-24 sm:w-24" iconClassName="h-8 w-8" />
              </Link>

              <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link to={`/products/${item.id}`} className="font-semibold text-slate-900 hover:underline">
                    {item.name}
                  </Link>
                  <p className="text-sm text-slate-600">{formatPrice(item.price)} each</p>
                  {item.quantity >= item.stock && <p className="text-sm text-amber-800">Maximum available quantity</p>}
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    aria-label={`Remove ${item.name} from cart`}
                    className="mt-1 text-sm font-medium text-red-700 hover:underline"
                  >
                    Remove
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <QuantitySelector value={item.quantity} onChange={(quantity) => setQuantity(item.id, quantity)} max={item.stock} />
                  <p className="w-24 text-right font-bold text-slate-900">{formatPrice(item.price * item.quantity)}</p>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-6 lg:sticky lg:top-24">
          <h2 className="text-lg font-bold text-slate-900">Order summary</h2>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-600">
                Subtotal ({itemCount} {itemCount === 1 ? 'item' : 'items'})
              </dt>
              <dd className="font-medium text-slate-900">{formatPrice(subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Shipping</dt>
              <dd className="font-medium text-slate-900">{shipping === 0 ? 'Free' : formatPrice(shipping)}</dd>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-slate-900">
              <dt>Total</dt>
              <dd>{formatPrice(total)}</dd>
            </div>
          </dl>

          <div className="mt-5">
            <p className="text-sm text-slate-700">
              {amountToFreeShipping > 0 ? `Add ${formatPrice(amountToFreeShipping)} more to get free shipping.` : 'You have free shipping!'}
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${progress}%` }} />
            </div>
          </div>

          <Link
            to="/checkout"
            className="mt-6 flex h-12 items-center justify-center rounded-lg bg-brand-600 font-semibold text-white hover:bg-brand-700"
          >
            Proceed to checkout
          </Link>
          <Link to="/products" className="mt-3 flex h-11 items-center justify-center text-sm font-semibold text-brand-700 hover:underline">
            Continue shopping
          </Link>
        </aside>
      </div>
    </div>
  )
}