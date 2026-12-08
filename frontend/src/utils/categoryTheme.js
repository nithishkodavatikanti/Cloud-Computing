// Background and icon colors for each category (used for product images and category cards).
const THEMES = {
  Electronics: 'bg-linear-to-br from-indigo-100 to-sky-200 text-indigo-700',
  'Home & Kitchen': 'bg-linear-to-br from-amber-100 to-orange-200 text-amber-800',
  Fashion: 'bg-linear-to-br from-rose-100 to-pink-200 text-rose-700',
  'Sports & Outdoors': 'bg-linear-to-br from-emerald-100 to-teal-200 text-emerald-800',
  Books: 'bg-linear-to-br from-violet-100 to-purple-200 text-violet-800',
}
const DEFAULT_THEME = 'bg-linear-to-br from-slate-100 to-slate-200 text-slate-700'

export const categoryTheme = (category) => THEMES[category] || DEFAULT_THEME