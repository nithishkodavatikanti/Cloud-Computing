import { useState } from 'react'
import { fieldClass } from '../utils/formStyles.js'

// A password box with a Show / Hide button.
export default function PasswordInput({ id, value, onChange, onBlur, hasError, autoComplete, describedBy }) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="relative">
      <input
        id={id}
        name={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        autoComplete={autoComplete}
        aria-invalid={hasError}
        aria-describedby={describedBy}
        className={`${fieldClass(hasError)} pr-20`}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        className="absolute right-1 top-1 h-10 rounded-md px-3 text-sm font-semibold text-brand-700 hover:bg-slate-100"
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  )
}