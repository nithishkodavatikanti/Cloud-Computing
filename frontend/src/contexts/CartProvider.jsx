import { useEffect, useMemo, useState } from 'react'
import { CartContext } from './CartContext.jsx'
import { calculateTotals } from '../utils/cart.js'

const STORAGE_KEY = 'cloudshop_cart'

const isValidItem = (item) =>
  item &&
  item.id !== undefined &&
  typeof item.price === 'number' &&
  typeof item.stock === 'number' &&
  Number.isInteger(item.quantity) &&
  item.quantity > 0

// Reads the saved cart from the browser. Anything unreadable is ignored.
function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    return Array.isArray(saved) ? saved.filter(isValidItem) : []
  } catch {
    return []
  }
}

// Holds the cart for the whole app and saves it in the browser, so it survives a page reload.
// A cart item is a small copy of the product: { id, name, price, category, image, stock, quantity }.
export function CartProvider({ children }) {
  const [items, setItems] = useState(loadCart)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    } catch {
      // Storage can be blocked by the browser. The cart still works until the page is reloaded.
    }
  }, [items])

  const value = useMemo(
    () => ({
      items,
      totals: calculateTotals(items),

      // Adds a product. The quantity never goes above the stock.
      // Returns { added, quantity }: how many were really added and the new quantity in the cart.
      addItem(product, quantity = 1) {
        const existing = items.find((item) => item.id === product.id)
        const current = existing ? existing.quantity : 0
        const next = Math.min(product.stock, current + quantity)
        const added = next - current
        if (added <= 0) return { added: 0, quantity: current }

        if (existing) {
          setItems(items.map((item) => (item.id === product.id ? { ...item, quantity: next, stock: product.stock } : item)))
        } else {
          setItems([
            ...items,
            {
              id: product.id,
              name: product.name,
              price: product.price,
              category: product.category,
              image: product.image,
              stock: product.stock,
              quantity: next,
            },
          ])
        }
        return { added, quantity: next }
      },

      // Sets a quantity between 1 and the stock.
      setQuantity(id, quantity) {
        setItems((current) =>
          current.map((item) => (item.id === id ? { ...item, quantity: Math.min(item.stock, Math.max(1, quantity)) } : item))
        )
      },

      removeItem(id) {
        setItems((current) => current.filter((item) => item.id !== id))
      },

      clearCart() {
        setItems([])
      },
    }),
    [items]
  )

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}