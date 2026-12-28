// The only place that talks to the backend over HTTP.
// The base URL comes from .env (VITE_API_URL), so nothing is hard-coded.
//
// When someone is logged in, their Cognito ACCESS token is added to every request as
//   Authorization: Bearer <access token>
// The backend (app/auth.py) checks that token to know who is calling and whether they are an admin.
import { getAccessToken } from './authService.js'

const BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

async function buildHeaders(extra = {}) {
  const headers = { Accept: 'application/json', ...extra }
  try {
    const token = await getAccessToken()
    if (token) headers.Authorization = `Bearer ${token}`
  } catch {
    // No token available (for example Cognito is not configured): continue without one.
    // Public endpoints such as the product list still work.
  }
  return headers
}

// GET request. `params` become the query string.
export async function apiGet(path, { params } = {}) {
  const query = new URLSearchParams()
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, value)
  })
  const queryString = query.toString()
  const url = `${BASE_URL}${path}${queryString ? `?${queryString}` : ''}`

  const response = await fetch(url, { headers: await buildHeaders() })
  if (!response.ok) throw new ApiError(`Request failed (${response.status})`, response.status)
  return response.json()
}

// POST request with a JSON body.
export async function apiPost(path, body, extraHeaders = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: await buildHeaders({ 'Content-Type': 'application/json', ...extraHeaders }),
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const error = new ApiError(`Request failed (${response.status})`, response.status)
    error.detail = (await response.json().catch(() => null))?.detail
    throw error
  }
  return response.json()
}

// PUT request with a JSON body.
export async function apiPut(path, body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'PUT',
    headers: await buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new ApiError(`Request failed (${response.status})`, response.status)
  return response.json()
}

// DELETE request. Many backends answer with no body, so that is allowed.
export async function apiDelete(path) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'DELETE',
    headers: await buildHeaders(),
  })
  if (!response.ok) throw new ApiError(`Request failed (${response.status})`, response.status)
  return response.status === 204 ? null : response.json().catch(() => null)
}

// Calls an endpoint and REPORTS the outcome instead of throwing, for the status page.
// Returns { ok, status, ms, body } (status 0 = the server could not be reached).
export async function apiProbe(path) {
  const started = performance.now()
  try {
    const response = await fetch(`${BASE_URL}${path}`, { headers: { Accept: 'application/json' } })
    const text = await response.text()
    let body = text
    try {
      body = JSON.parse(text)
    } catch {
      // not JSON: keep the plain text
    }
    return { ok: response.ok, status: response.status, ms: Math.round(performance.now() - started), body }
  } catch {
    return { ok: false, status: 0, ms: Math.round(performance.now() - started), body: null }
  }
}
