import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import FormField from '../../components/FormField.jsx'
import { useAsync } from '../../hooks/useAsync.js'
import { createProduct, getCategories, getProductById, updateProduct } from '../../services/productService.js'
import { fieldClass } from '../../utils/formStyles.js'

function validate(values) {
  const errors = {}
  if (!values.name.trim()) errors.name = 'Enter a product name.'
  if (!values.category.trim()) errors.category = 'Enter a category.'
  if (!values.description.trim()) errors.description = 'Enter a description.'
  const price = Number(values.price)
  if (values.price === '' || Number.isNaN(price) || price <= 0) errors.price = 'Enter a price above 0.'
  const stock = Number(values.stock)
  if (values.stock === '' || !Number.isInteger(stock) || stock < 0) errors.stock = 'Enter a whole number, 0 or more.'
  return errors
}

function ProductForm({ product }) {
  const navigate = useNavigate()
  const categories = useAsync(() => getCategories(), [])
  const [values, setValues] = useState({
    name: product?.name ?? '',
    category: product?.category ?? '',
    description: product?.description ?? '',
    price: product ? String(product.price) : '',
    stock: product ? String(product.stock) : '',
  })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')

  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }))

  const handleSubmit = async (event) => {
    event.preventDefault()
    const found = validate(values)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setSaving(true)
    setFailure('')
    try {
      if (product) await updateProduct(product.id, values)
      else await createProduct(values)
      navigate('/admin/products')
    } catch {
      setFailure('The product could not be saved. Please try again.')
      setSaving(false)
    }
  }

  const describe = (key) => (errors[key] ? `${key}-error` : undefined)

  return (
    <form onSubmit={handleSubmit} noValidate className="max-w-2xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
      <FormField id="name" label="Name" error={errors.name}>
        <input id="name" value={values.name} onChange={set('name')} aria-describedby={describe('name')} className={fieldClass(!!errors.name)} />
      </FormField>

      <FormField id="category" label="Category" error={errors.category}>
        <input
          id="category"
          list="category-options"
          value={values.category}
          onChange={set('category')}
          aria-describedby={describe('category')}
          className={fieldClass(!!errors.category)}
        />
        <datalist id="category-options">
          {(categories.data || []).map((c) => <option key={c.name} value={c.name} />)}
        </datalist>
      </FormField>

      <FormField id="description" label="Description" error={errors.description}>
        <textarea
          id="description"
          rows={4}
          value={values.description}
          onChange={set('description')}
          aria-describedby={describe('description')}
          className={`${fieldClass(!!errors.description)} h-auto py-3`}
        />
      </FormField>

      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="price" label="Price (€)" error={errors.price}>
          <input id="price" type="number" step="0.01" min="0" inputMode="decimal" value={values.price} onChange={set('price')} aria-describedby={describe('price')} className={fieldClass(!!errors.price)} />
        </FormField>
        <FormField id="stock" label="Stock" error={errors.stock}>
          <input id="stock" type="number" step="1" min="0" inputMode="numeric" value={values.stock} onChange={set('stock')} aria-describedby={describe('stock')} className={fieldClass(!!errors.stock)} />
        </FormField>
      </div>

      {failure && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{failure}</p>}

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex h-12 items-center rounded-lg bg-brand-600 px-6 font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {saving ? 'Saving...' : product ? 'Save changes' : 'Add product'}
        </button>
        <Link to="/admin/products" className="inline-flex h-12 items-center rounded-lg border border-slate-300 bg-white px-6 font-semibold text-slate-800 hover:bg-slate-50">
          Cancel
        </Link>
      </div>
    </form>
  )
}

// One page for both "Add product" (/admin/products/new) and "Edit" (/admin/products/:id/edit).
export default function AdminProductFormPage() {
  const { id } = useParams()
  const { data: product, loading, error } = useAsync(() => (id ? getProductById(id) : Promise.resolve(null)), [id])

  return (
    <div>
      <h2 className="mb-4 text-xl font-bold text-slate-900">{id ? 'Edit product' : 'Add product'}</h2>
      {loading && <p className="text-slate-600" aria-live="polite">Loading product...</p>}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">
          {error.status === 404 ? 'This product does not exist.' : 'The product could not be loaded.'}
        </p>
      )}
      {!loading && !error && <ProductForm key={id || 'new'} product={product} />}
    </div>
  )
}
