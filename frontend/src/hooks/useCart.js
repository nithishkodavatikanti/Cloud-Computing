import { useContext } from 'react'
import { CartContext } from '../contexts/CartContext.jsx'

// Gives any component access to the cart: { items, totals, addItem, setQuantity, removeItem, clearCart }
export function useCart() {
  const cart = useContext(CartContext)
  if (!cart) throw new Error('useCart must be used inside <CartProvider>')
  return cart
}