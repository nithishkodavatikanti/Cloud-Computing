import { FREE_SHIPPING_THRESHOLD } from './format.js'

// Shipping costs this much, unless the order reaches the free-shipping amount.
export const SHIPPING_FEE = 4.9

// Work in cents so prices like 24.99 x 3 never produce rounding errors.
const toCents = (value) => Math.round(value * 100)

// Turns the list of cart items into the numbers shown in the cart and at checkout.
export function calculateTotals(items) {
  const itemCount = items.reduce((count, item) => count + item.quantity, 0)
  const subtotalCents = items.reduce((sum, item) => sum + toCents(item.price) * item.quantity, 0)
  const freeShipping = subtotalCents >= toCents(FREE_SHIPPING_THRESHOLD)
  const shippingCents = itemCount === 0 || freeShipping ? 0 : toCents(SHIPPING_FEE)
  const missingCents = itemCount === 0 || freeShipping ? 0 : toCents(FREE_SHIPPING_THRESHOLD) - subtotalCents

  return {
    itemCount,
    subtotal: subtotalCents / 100,
    shipping: shippingCents / 100,
    total: (subtotalCents + shippingCents) / 100,
    amountToFreeShipping: missingCents / 100,
  }
}