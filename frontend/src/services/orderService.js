// Data access layer for orders (same idea as productService.js).
//
//   VITE_USE_MOCK_DATA=true (default) -> orders are saved in this browser (localStorage)
//   VITE_USE_MOCK_DATA=false          -> real backend through apiClient.js
//
// The exact request and response format for the real backend is agreed with the backend team
// (see the API contract in Stage 6). The backend works out WHO is asking from the Cognito token
// and should work out prices itself from the product ids.
import { apiGet, apiPost, apiPut } from './apiClient.js'

// VITE_USE_MOCK_ORDERS decides alone when it is set. If it is missing, VITE_USE_MOCK_DATA decides.
// (The team backend has no order endpoints yet, so orders can stay demo while products are real.)
const USE_MOCK = (import.meta.env.VITE_USE_MOCK_ORDERS ?? import.meta.env.VITE_USE_MOCK_DATA) !== 'false'
const STORAGE_KEY = 'cloudshop_orders'
const wait = (ms = 600) => new Promise((resolve) => setTimeout(resolve, ms)) // fake network delay

function readOrders() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

function notFound() {
  const error = new Error('Order not found')
  error.status = 404
  return error
}

// Creates an order from the cart.
//   items:           cart items  [{ id, name, price, quantity, ... }]
//   shippingAddress: { fullName, email, street, postalCode, city, country }
//   paymentMethod:   'card' | 'paypal' | 'transfer'
//   totals:          { subtotal, shipping, total } from calculateTotals()
//   userId:          the logged-in user's id (demo mode only; the real backend reads it from the token)
//   idempotencyKey:  same key for a retry of the same order, so the backend never creates it twice
export async function createOrder({ items, shippingAddress, paymentMethod, totals, userId, idempotencyKey }) {
  if (!USE_MOCK) {
    return apiPost(
      '/orders',
      {
        items: items.map((item) => ({ productId: item.id, quantity: item.quantity })),
        shippingAddress,
        paymentMethod,
      },
      idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    )
  }

  await wait()
  const orders = readOrders()
  const number = String(orders.length + 1).padStart(5, '0')
  const order = {
    id: `CS-${new Date().getFullYear()}-${number}`,
    status: 'Processing',
    userId, // lets the account pages show only this person's orders
    createdAt: new Date().toISOString(),
    items: items.map((item) => ({ productId: item.id, name: item.name, price: item.price, quantity: item.quantity })),
    shippingAddress,
    paymentMethod,
    subtotal: totals.subtotal,
    shipping: totals.shipping,
    total: totals.total,
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify([order, ...orders]))
  return order
}

// One order. Customers can only open their own orders, admins can open any.
// Like a real backend, an order that belongs to someone else is reported as "not found".
export async function getOrderById(id, { userId, isAdmin } = {}) {
  if (!USE_MOCK) return apiGet(`/orders/${id}`)

  await wait(300)
  const order = readOrders().find((item) => item.id === id)
  if (!order || !(isAdmin || (userId && order.userId === userId))) throw notFound()
  return order
}

// The orders of one customer, newest first.
export async function getOrders({ userId } = {}) {
  if (!USE_MOCK) return apiGet('/orders')

  await wait(300)
  return readOrders().filter((order) => order.userId && order.userId === userId)
}

// ---- Admin functions (Stage 5B) ----

// Every order of every customer, newest first.
export async function getAllOrders() {
  if (!USE_MOCK) return apiGet('/admin/orders')
  await wait(300)
  return readOrders()
}

// Moves an order to a new status (Processing, Shipped, Delivered or Cancelled).
export async function updateOrderStatus(id, status) {
  if (!USE_MOCK) return apiPut(`/orders/${id}/status`, { status })
  await wait(300)
  const orders = readOrders()
  const index = orders.findIndex((order) => order.id === id)
  if (index === -1) throw notFound()
  orders[index] = { ...orders[index], status }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(orders))
  return orders[index]
}
