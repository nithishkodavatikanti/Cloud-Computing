// A "- 1 +" control. Reused on the product page and, later, in the cart.
export default function QuantitySelector({ value, onChange, min = 1, max = 99, disabled = false }) {
  const buttonClass =
    'flex h-11 w-11 items-center justify-center text-xl text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent'

  return (
    <div role="group" aria-label="Quantity" className="inline-flex items-center overflow-hidden rounded-lg border border-slate-300 bg-white">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={disabled || value <= min}
        aria-label="Decrease quantity"
        className={buttonClass}
      >
        −
      </button>
      <span className="w-12 text-center font-semibold" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={disabled || value >= max}
        aria-label="Increase quantity"
        className={buttonClass}
      >
        +
      </button>
    </div>
  )
}