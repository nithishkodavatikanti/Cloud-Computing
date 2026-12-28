// Reviews (MongoDB), rating summaries (Redis) and product events (Cassandra).
// In demo mode (VITE_USE_MOCK_DATA=true) there are no reviews and events are not sent.
import { apiGet, apiPost } from './apiClient.js'

const USE_MOCK = import.meta.env.VITE_USE_MOCK_DATA !== 'false'
const BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

// Returns { items: [...reviews], rating: { average, count } }
export async function getReviews(productId) {
  if (USE_MOCK) return { items: [], rating: { average: null, count: 0 } }
  return apiGet(`/products/${productId}/reviews`)
}

// review: { rating (1-5), title, body, pros: [], cons: [], author }
export async function addReview(productId, review) {
  return apiPost(`/products/${productId}/reviews`, review)
}

// Fire and forget: a lost event must never bother the shopper.
export function trackEvent(productId, type) {
  if (USE_MOCK) return
  fetch(`${BASE_URL}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId, type }),
    keepalive: true,
  }).catch(() => {})
}
