// Payment methods offered at checkout. This is a demo store: choosing one only records the choice.
export const PAYMENT_METHODS = [
  { id: 'card', label: 'Credit or debit card', description: 'Visa, Mastercard and others' },
  { id: 'paypal', label: 'PayPal', description: 'Pay with your PayPal account' },
  { id: 'transfer', label: 'Bank transfer', description: 'Pay by bank transfer after ordering' },
]

export const paymentLabel = (id) => PAYMENT_METHODS.find((method) => method.id === id)?.label || id

// Countries we ship to
export const COUNTRIES = [
  'Germany',
  'Austria',
  'Switzerland',
  'France',
  'Netherlands',
  'Belgium',
  'Luxembourg',
  'Italy',
  'Spain',
  'Poland',
  'Denmark',
]
export const DEFAULT_COUNTRY = 'Germany'