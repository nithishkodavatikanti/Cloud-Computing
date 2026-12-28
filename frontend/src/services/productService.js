// Data access layer for products. Pages and components only call these functions,
// so replacing the demo data with the real backend never requires UI changes.
//
//   VITE_USE_MOCK_DATA=true (default) -> local demo data from services/mock
//   VITE_USE_MOCK_DATA=false          -> real backend through apiClient.js
import { apiGet, apiPost, apiPut, apiDelete } from './apiClient.js'
import { mockProducts } from './mock/products.js'

const USE_MOCK = import.meta.env.VITE_USE_MOCK_DATA !== 'false'
const wait = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms)) // fake network delay

export const SORT_OPTIONS = [
  { value: 'featured', label: 'Featured' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
  { value: 'name-asc', label: 'Name: A to Z' },
]

// Loads the whole catalog from the backend, 100 products per request (the backend maximum).
async function fetchAllProducts() {
  const all = []
  for (let page = 1; page <= 50; page += 1) {
    const data = await apiGet('/products', { params: { page, page_size: 100 } })
    all.push(...data.items)
    if (!data.has_next) break
  }
  return all
}

// Returns { items, total, page, pageSize, hasNext }
export async function getProducts({ search = '', category = '', sort = 'featured', page = 1, pageSize = 12 } = {}) {
  if (!USE_MOCK) {
    // The backend searches, filters, sorts and paginates (page_size is at most 100).
    const data = await apiGet('/products', {
      params: { search: search.trim(), category, sort, page, page_size: pageSize },
    })
    return { items: data.items, total: data.total, page: data.page, pageSize: data.page_size, hasNext: data.has_next }
  }

  await wait()
  let list = [...mockProducts]

  if (category) list = list.filter((p) => p.category.toLowerCase() === category.toLowerCase())

  const term = search.trim().toLowerCase()
  if (term) {
    list = list.filter((p) => `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(term))
  }

  if (sort === 'price-asc') list.sort((a, b) => a.price - b.price)
  else if (sort === 'price-desc') list.sort((a, b) => b.price - a.price)
  else if (sort === 'name-asc') list.sort((a, b) => a.name.localeCompare(b.name))
  else list.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured))) // featured first

  const start = (page - 1) * pageSize
  return { items: list.slice(start, start + pageSize), total: list.length, page, pageSize, hasNext: start + pageSize < list.length }
}

export async function getProductById(id) {
  if (!USE_MOCK) return apiGet(`/products/${id}`)

  await wait()
  const product = mockProducts.find((p) => p.id === Number(id))
  if (!product) {
    const error = new Error('Product not found')
    error.status = 404
    throw error
  }
  return product
}

// Returns [{ name, count }]
export async function getCategories() {
  let products = mockProducts
  if (!USE_MOCK) products = await fetchAllProducts()
  else await wait(150)

  const counts = {}
  products.forEach((p) => {
    counts[p.category] = (counts[p.category] || 0) + 1
  })
  return Object.entries(counts).map(([name, count]) => ({ name, count }))
}

export async function getFeaturedProducts(limit = 4) {
  if (!USE_MOCK) return (await getProducts({ pageSize: 24 })).items.filter((p) => p.featured).slice(0, limit)
  await wait()
  return mockProducts.filter((p) => p.featured).slice(0, limit)
}

export async function getBestSellers(limit = 4) {
  // The backend has no sales ranking yet: show in-stock items that are not already featured
  if (!USE_MOCK) return (await getProducts({ pageSize: 24 })).items.filter((p) => !p.featured && p.stock > 0).slice(0, limit)
  await wait()
  return mockProducts.filter((p) => p.bestSeller).slice(0, limit)
}

// Other products from the same category, for the "Related products" section
export async function getRelatedProducts(product, limit = 4) {
  if (!USE_MOCK) {
    // Nearest neighbours by embedding (pgvector); the backend falls back to the same category.
    try {
      return (await apiGet(`/products/${product.id}/similar`, { params: { limit } })).items
    } catch {
      return (await getProducts({ category: product.category, pageSize: limit + 1 })).items.filter((p) => p.id !== product.id).slice(0, limit)
    }
  }
  await wait()
  return mockProducts.filter((p) => p.category === product.category && p.id !== product.id).slice(0, limit)
}

// ---- Admin functions (Stage 5B) ----
// In demo mode these change the in-memory list, so changes are lost when you reload the page.

function cleanProduct(values) {
  return {
    name: values.name.trim(),
    category: values.category.trim(),
    description: values.description.trim(),
    price: Number(values.price),
    stock: Math.floor(Number(values.stock)),
  }
}

function productNotFound() {
  const error = new Error('Product not found')
  error.status = 404
  return error
}

export async function createProduct(values) {
  const data = cleanProduct(values)
  if (!USE_MOCK) return apiPost('/products', data)
  await wait()
  const id = Math.max(0, ...mockProducts.map((p) => p.id)) + 1
  const product = { featured: false, bestSeller: false, image: '', ...data, id }
  mockProducts.push(product)
  return product
}

export async function updateProduct(id, values) {
  const data = cleanProduct(values)
  if (!USE_MOCK) return apiPut(`/products/${id}`, data)
  await wait()
  const product = mockProducts.find((p) => p.id === Number(id))
  if (!product) throw productNotFound()
  Object.assign(product, data)
  return product
}

export async function deleteProduct(id) {
  if (!USE_MOCK) return apiDelete(`/products/${id}`)
  await wait()
  const index = mockProducts.findIndex((p) => p.id === Number(id))
  if (index === -1) throw productNotFound()
  mockProducts.splice(index, 1)
}

// Adds `quantity` units to the stock of a product.
export async function restockProduct(id, quantity) {
  if (!USE_MOCK) return apiPost(`/products/${id}/restock`, { quantity })
  await wait()
  const product = mockProducts.find((p) => p.id === Number(id))
  if (!product) throw productNotFound()
  product.stock += quantity
  return product
}
