import { Link } from 'react-router-dom'
import { CloudIcon } from './icons.jsx'
import { getCategories } from '../services/productService.js'
import { useAsync } from '../hooks/useAsync.js'
import { useAuth } from '../hooks/useAuth.js'
import { FREE_SHIPPING_THRESHOLD, formatWholePrice } from '../utils/format.js'

const linkClass = 'text-sm text-slate-300 hover:text-white'

export default function Footer() {
  const categories = useAsync(() => getCategories(), [])
  const { isAuthenticated } = useAuth()

  return (
    <footer className="mt-16 bg-slate-900 text-slate-300">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8">
        <div>
          <Link to="/" className="flex items-center gap-2 text-xl font-bold text-white">
            <CloudIcon className="h-7 w-7 text-brand-500" />
            CloudShop
          </Link>
          <p className="mt-3 max-w-xs text-sm">
            Quality products for work, home and play. Built as a cloud computing university project.
          </p>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-white">Shop</h2>
          <ul className="mt-3 space-y-2">
            <li>
              <Link to="/products" className={linkClass}>
                All products
              </Link>
            </li>
            {categories.data?.map((category) => (
              <li key={category.name}>
                <Link to={`/products?category=${encodeURIComponent(category.name)}`} className={linkClass}>
                  {category.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-white">Account</h2>
          <ul className="mt-3 space-y-2">
            <li>
              {isAuthenticated ? (
                <Link to="/account" className={linkClass}>
                  My account
                </Link>
              ) : (
                <Link to="/login" className={linkClass}>
                  Sign in
                </Link>
              )}
            </li>
            <li>
              <Link to="/cart" className={linkClass}>
                Shopping cart
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-white">Customer care</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>Free shipping on orders over {formatWholePrice(FREE_SHIPPING_THRESHOLD)}</li>
            <li>30-day returns</li>
            <li>Secure checkout</li>
          </ul>
        </div>
      </div>

      <div className="border-t border-slate-800 py-5 text-center text-sm text-slate-400">
        © {new Date().getFullYear()} CloudShop. Demo store for a university project.
      </div>
    </footer>
  )
}