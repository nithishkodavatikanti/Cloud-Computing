import { CategoryIcon } from './icons.jsx'
import { categoryTheme } from '../utils/categoryTheme.js'

// Shows the product photo. While a product has no image URL (demo data),
// it shows a colored tile with the category icon instead.
// Later, when the backend returns S3 image URLs, this component needs no change.
export default function ProductImage({ product, className = '', iconClassName = 'h-14 w-14' }) {
  if (product.image) {
    return <img src={product.image} alt={product.name} loading="lazy" className={`object-cover ${className}`} />
  }

  return (
    <div aria-hidden="true" className={`flex items-center justify-center ${categoryTheme(product.category)} ${className}`}>
      <CategoryIcon category={product.category} strokeWidth={1.5} className={iconClassName} />
    </div>
  )
}