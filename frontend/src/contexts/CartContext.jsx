import { createContext } from 'react'

// The shared cart. Components read it with the useCart() hook.
export const CartContext = createContext(null)