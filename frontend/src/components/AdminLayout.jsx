import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { CloudIcon } from './icons.jsx'
import { useAuth } from '../hooks/useAuth.js'

const tabs = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/products', label: 'Products' },
  { to: '/admin/orders', label: 'Orders' },
  { to: '/admin/inventory', label: 'Inventory' },
  { to: '/admin/status', label: 'System status' },
]

const tabClass = ({ isActive }) =>
  `whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold ${
    isActive
      ? 'border-brand-600 text-brand-700'
      : 'border-transparent text-slate-600 hover:text-slate-900'
  }`

// The frame of the whole admin area. It has its OWN slim header and no shop navbar,
// cart or footer, so an administrator only sees the admin portal.
export default function AdminLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleSignOut = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link to="/admin" className="flex items-center gap-2 text-xl font-bold text-brand-700">
            <CloudIcon className="h-7 w-7 text-brand-600" />
            CloudShop
            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">Admin</span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-slate-700 sm:inline">{user?.name}</span>
            <button
              type="button"
              onClick={handleSignOut}
              className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <h1 className="text-3xl font-bold text-slate-900">Admin portal</h1>
        <nav aria-label="Admin sections" className="mt-4 flex overflow-x-auto border-b border-slate-200">
          {tabs.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.end} className={tabClass}>
              {tab.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-6">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
