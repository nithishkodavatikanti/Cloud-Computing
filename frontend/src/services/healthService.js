// Data access layer for the system status page.
//
//   VITE_USE_MOCK_DATA=true (default) -> simulated "everything is fine" answers
//   VITE_USE_MOCK_DATA=false          -> asks the real backend (GET /health and GET /ready)
import { apiProbe } from './apiClient.js'

const USE_MOCK = import.meta.env.VITE_USE_MOCK_DATA !== 'false'
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const CHECKS = [
  { id: 'health', name: 'API health', path: '/health', hint: 'Is the backend process running?' },
  { id: 'ready', name: 'API readiness', path: '/ready', hint: 'Can the backend reach what it needs (for example the database)?' },
]

// Returns [{ id, name, path, hint, ok, status, ms, body }]
export async function checkSystemStatus() {
  if (USE_MOCK) {
    await wait(400)
    return CHECKS.map((check, index) => ({
      ...check,
      ok: true,
      status: 200,
      ms: 40 + index * 25 + Math.round(Math.random() * 30),
      body: { status: 'ok', database: 'ok', redis: 'ok', version: 'demo', environment: 'demo', note: 'Demo data. No real backend is being checked.' },
    }))
  }
  return Promise.all(CHECKS.map(async (check) => ({ ...check, ...(await apiProbe(check.path)) })))
}
