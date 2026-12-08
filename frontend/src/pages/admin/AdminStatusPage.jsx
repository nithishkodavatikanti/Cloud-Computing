import { useCallback, useEffect, useState } from 'react'
import { checkSystemStatus } from '../../services/healthService.js'

const REFRESH_SECONDS = 30
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium' })

// The backend's /health answers 200 even when a part is down, and says so in the body
// (database: "degraded", redis: "unavailable"). Treat that as a warning, not as healthy.
function parts(body) {
  if (!body || typeof body !== 'object') return []
  return ['database', 'redis'].filter((key) => typeof body[key] === 'string').map((key) => ({ key, value: body[key] }))
}

function describe(result) {
  if (result.ok && parts(result.body).some((part) => part.value !== 'ok')) {
    return { label: 'Degraded', style: 'bg-amber-100 text-amber-900' }
  }
  if (result.ok) return { label: 'Healthy', style: 'bg-emerald-100 text-emerald-900' }
  if (result.status === 0) return { label: 'Not reachable', style: 'bg-red-100 text-red-900' }
  return { label: `Problem (${result.status})`, style: 'bg-amber-100 text-amber-900' }
}

export default function AdminStatusPage() {
  const [results, setResults] = useState(null)
  const [checking, setChecking] = useState(false)
  const [checkedAt, setCheckedAt] = useState(null)
  const [auto, setAuto] = useState(true)

  const runChecks = useCallback(async () => {
    setChecking(true)
    try {
      setResults(await checkSystemStatus())
      setCheckedAt(new Date())
    } finally {
      setChecking(false)
    }
  }, [])

  // Check once when the page opens, then again every REFRESH_SECONDS while "auto" is on.
  useEffect(() => {
    runChecks()
    if (!auto) return undefined
    const timer = setInterval(runChecks, REFRESH_SECONDS * 1000)
    return () => clearInterval(timer)
  }, [auto, runChecks])

  const allOk = results?.every((r) => r.ok && parts(r.body).every((part) => part.value === 'ok'))

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-lg font-semibold text-slate-900">
          {!results ? 'Checking...' : allOk ? 'All systems are working.' : 'Something needs attention.'}
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="h-5 w-5" />
            Refresh every {REFRESH_SECONDS} seconds
          </label>
          <button
            type="button"
            onClick={runChecks}
            disabled={checking}
            className="h-11 rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {checking ? 'Checking...' : 'Check now'}
          </button>
        </div>
      </div>
      {checkedAt && <p className="mt-1 text-sm text-slate-600">Last checked at {timeFormat.format(checkedAt)}</p>}

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {(results || []).map((result) => {
          const state = describe(result)
          return (
            <section key={result.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{result.name}</h2>
                  <p className="text-sm text-slate-600">{result.hint}</p>
                </div>
                <span className={`inline-flex shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${state.style}`}>{state.label}</span>
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-slate-600">Address</dt><dd className="font-medium text-slate-900">{result.path}</dd></div>
                <div><dt className="text-slate-600">HTTP code</dt><dd className="font-medium text-slate-900">{result.status || 'none'}</dd></div>
                <div><dt className="text-slate-600">Response time</dt><dd className="font-medium text-slate-900">{result.ms} ms</dd></div>
              </dl>
              {parts(result.body).length > 0 && (
                <ul className="mt-4 flex flex-wrap gap-2 text-sm">
                  {parts(result.body).map((part) => (
                    <li key={part.key} className={`rounded-full px-3 py-1 font-medium ${part.value === 'ok' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
                      {part.key}: {part.value}
                    </li>
                  ))}
                </ul>
              )}
              {result.body && (
                <pre className="mt-4 max-h-40 overflow-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-800">
                  {typeof result.body === 'string' ? result.body : JSON.stringify(result.body, null, 2)}
                </pre>
              )}
              {result.status === 0 && (
                <p className="mt-4 text-sm text-slate-700">
                  The server did not answer. Check that the backend is running and that VITE_API_URL in .env is correct.
                </p>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
