export const fieldClass = (hasError) =>
  `h-12 w-full rounded-lg border bg-white px-4 text-base text-slate-900 focus:outline-none focus:ring-2 ${
    hasError
      ? 'border-red-600 focus:border-red-600 focus:ring-red-600/30'
      : 'border-slate-300 focus:border-brand-500 focus:ring-brand-500/30'
  }`