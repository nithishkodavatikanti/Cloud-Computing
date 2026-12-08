// Prices are shown in euros, German style (e.g. "129,99 €").
// Change LOCALE or CURRENCY here to change every price in the app.
const LOCALE = 'de-DE'
const CURRENCY = 'EUR'

// Free shipping starts at this order value (home page, footer and, later, the cart)
export const FREE_SHIPPING_THRESHOLD = 50

const priceFormat = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: CURRENCY })
const wholePriceFormat = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: CURRENCY,
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

// 129.99 -> "129,99 €"
export function formatPrice(value) {
  return priceFormat.format(value)
}

// 50 -> "50 €" (no cents, for round amounts inside sentences)
export function formatWholePrice(value) {
  return wholePriceFormat.format(value)
}