import { useEffect, useState } from 'react'
import { Link, NavLink, useNavigate, useSearchParams } from 'react-router-dom'
import { CartIcon, CloseIcon, CloudIcon, MenuIcon, SearchIcon, UserIcon } from './icons.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useCart } from '../hooks/useCart.js'

const navLinkClass = ({ isActive }) =>
  `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
    isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`

function SearchForm({ className = '' }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const urlSearch = searchParams.get('search') || ''
  const [query, setQuery] = useState(urlSearch)

  // Keep the box in step with the address (e.g. after "Clear search" on the Shop page)
  useEffect(() => {
    setQuery(urlSearch)
  }, [urlSearch])

  const handleSubmit = (event) => {
    event.preventDefault()
    const term = query.trim()
    navigate(term ? `/products?search=${encodeURIComponent(term)}` : '/products')
  }

  return (
    <form role="search" onSubmit={handleSubmit} className={`relative ${className}`}>
      <label htmlFor="site-search" className="sr-only">
        Search products
      </label>
      <input
        id="site-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search products"
        className="h-11 w-full rounded-lg border border-slate-300 bg-slate-50 pl-4 pr-12 text-sm placeholder:text-slate-500 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/30"
      />
      <button
        type="submit"
        aria-label="Search"
        className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-200 hover:text-slate-900"
      >
        <SearchIcon className="h-5 w-5" />
      </button>
    </form>
  )
}

export default function Navbar() {
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const { totals } = useCart()
  const { user, isAuthenticated, isAdmin, logout } = useAuth()
  const cartCount = totals.itemCount

  const handleSignOut = async () => {
    await logout()
    setMenuOpen(false)
    navigate('/')
  }

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center gap-2 text-xl font-bold text-brand-700">
          <CloudIcon className="h-7 w-7 text-brand-600" />
          CloudShop
        </Link>

        <nav aria-label="Main" className="ml-4 hidden items-center gap-1 md:flex">
          <NavLink to="/" end className={navLinkClass}>
            Home
          </NavLink>
          <NavLink to="/products" className={navLinkClass}>
            Shop
          </NavLink>
        </nav>

        <SearchForm className="mx-auto hidden w-full max-w-md md:block" />

        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <Link
            to="/cart"
            aria-label={`Cart, ${cartCount} items`}
            className="relative flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
          >
            <CartIcon />
            {cartCount > 0 && (
              <span className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1 text-xs font-semibold text-white">
                {cartCount}
              </span>
            )}
          </Link>

          {isAuthenticated ? (
            <>
              {isAdmin && (
                <Link
                  to="/admin"
                  className="hidden h-11 items-center rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 md:flex"
                >
                  Admin
                </Link>
              )}
              <Link
                to="/account/orders"
                className="hidden h-11 items-center rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 md:flex"
              >
                My orders
              </Link>
              <Link
                to="/account"
                className="hidden h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 lg:flex"
              >
                <UserIcon className="h-5 w-5" />
                {user.name.split(' ')[0]}
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                className="hidden h-11 items-center rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 sm:flex"
              >
                Sign out
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="hidden h-11 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 sm:flex"
            >
              <UserIcon className="h-5 w-5" />
              Sign in
            </Link>
          )}

          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 md:hidden"
          >
            {menuOpen ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </div>

      {/* Mobile: search bar and menu */}
      <div className="px-4 pb-3 md:hidden">
        <SearchForm />
      </div>
      {menuOpen && (
        <nav aria-label="Mobile" className="border-t border-slate-200 px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            <NavLink to="/" end className={navLinkClass} onClick={() => setMenuOpen(false)}>
              Home
            </NavLink>
            <NavLink to="/products" className={navLinkClass} onClick={() => setMenuOpen(false)}>
              Shop
            </NavLink>
            {isAuthenticated ? (
              <>
                {isAdmin && (
                  <NavLink to="/admin" className={navLinkClass} onClick={() => setMenuOpen(false)}>
                    Admin
                  </NavLink>
                )}
                <NavLink to="/account/orders" className={navLinkClass} onClick={() => setMenuOpen(false)}>
                  My orders
                </NavLink>
                <NavLink to="/account" end className={navLinkClass} onClick={() => setMenuOpen(false)}>
                  My account
                </NavLink>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                >
                  Sign out
                </button>
                <p className="px-3 pt-2 text-xs text-slate-500">Signed in as {user.email}</p>
              </>
            ) : (
              <NavLink to="/login" className={navLinkClass} onClick={() => setMenuOpen(false)}>
                Sign in
              </NavLink>
            )}
          </div>
        </nav>
      )}
    </header>
  )
}