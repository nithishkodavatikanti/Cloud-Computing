import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import Navbar from '../components/Navbar.jsx'
import Footer from '../components/Footer.jsx'
import { useAuth } from '../hooks/useAuth.js'

// The frame around every normal (shop) page: navbar on top, footer at the bottom.
// <Outlet /> is where the current page is shown.
export default function MainLayout() {
  const { pathname } = useLocation()
  const { isAdmin } = useAuth()

  // Start at the top of the page after every navigation
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  // An administrator only works in the admin portal, never in the shop
  if (isAdmin) return <Navigate to="/admin" replace />

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  )
}