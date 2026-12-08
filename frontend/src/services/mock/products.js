// Demo product data used while the backend does not exist yet.
// The fields match the backend's product (id, name, description, price, stock, category)
// plus three frontend-only fields: image, featured, bestSeller.
// `image` is empty for now. Later it will hold the S3 image URL.
export const mockProducts = [
  { id: 1, name: 'Wireless Noise-Cancelling Headphones', description: 'Over-ear Bluetooth headphones with active noise cancellation and 30 hours of battery life.', price: 129.99, stock: 45, category: 'Electronics', featured: true, bestSeller: true, image: '' },
  { id: 2, name: '27" 4K Monitor', description: 'Ultra-sharp 4K IPS display with thin bezels, HDR support and a height-adjustable stand.', price: 349.0, stock: 18, category: 'Electronics', featured: true, bestSeller: false, image: '' },
  { id: 3, name: 'Mechanical Keyboard', description: 'Compact hot-swappable keyboard with tactile switches and per-key backlighting.', price: 89.5, stock: 60, category: 'Electronics', featured: false, bestSeller: true, image: '' },
  { id: 4, name: 'Portable Bluetooth Speaker', description: 'Waterproof pocket speaker with deep bass and 12 hours of playtime.', price: 59.99, stock: 0, category: 'Electronics', featured: false, bestSeller: false, image: '' },
  { id: 5, name: 'Insulated Steel Water Bottle', description: 'Double-wall 750 ml bottle that keeps drinks cold for 24 hours or hot for 12.', price: 24.99, stock: 120, category: 'Home & Kitchen', featured: false, bestSeller: true, image: '' },
  { id: 6, name: 'Programmable Coffee Maker', description: '12-cup drip coffee maker with a 24-hour timer and a reusable filter.', price: 79.0, stock: 32, category: 'Home & Kitchen', featured: true, bestSeller: false, image: '' },
  { id: 7, name: 'Non-Stick Cookware Set', description: 'Ten-piece set with a PFOA-free coating, suitable for all hobs including induction.', price: 119.0, stock: 14, category: 'Home & Kitchen', featured: false, bestSeller: false, image: '' },
  { id: 8, name: 'Classic Denim Jacket', description: 'Mid-weight denim jacket with a relaxed fit and brushed-metal buttons.', price: 74.9, stock: 40, category: 'Fashion', featured: true, bestSeller: false, image: '' },
  { id: 9, name: 'Leather Crossbody Bag', description: 'Genuine leather bag with an adjustable strap and two zip compartments.', price: 95.0, stock: 22, category: 'Fashion', featured: false, bestSeller: true, image: '' },
  { id: 10, name: 'Lightweight Running Sneakers', description: 'Breathable mesh sneakers with a cushioned sole for daily runs.', price: 109.0, stock: 55, category: 'Fashion', featured: false, bestSeller: true, image: '' },
  { id: 11, name: 'Non-Slip Yoga Mat', description: 'Eco-friendly 6 mm mat with a grippy surface and a carry strap.', price: 29.99, stock: 90, category: 'Sports & Outdoors', featured: false, bestSeller: false, image: '' },
  { id: 12, name: 'Adjustable Dumbbell Set', description: 'Space-saving dumbbells adjustable from 2 kg to 24 kg in seconds.', price: 149.0, stock: 12, category: 'Sports & Outdoors', featured: true, bestSeller: false, image: '' },
  { id: 13, name: 'Hiking Backpack 35L', description: 'Water-resistant daypack with a ventilated back panel and rain cover.', price: 65.5, stock: 38, category: 'Sports & Outdoors', featured: false, bestSeller: false, image: '' },
  { id: 14, name: 'Cloud Computing Essentials', description: 'A practical introduction to servers, storage, networking and deployment on the cloud.', price: 39.99, stock: 70, category: 'Books', featured: true, bestSeller: false, image: '' },
  { id: 15, name: 'Learning React: A Practical Guide', description: 'Build real interfaces step by step with components, state and routing.', price: 44.5, stock: 65, category: 'Books', featured: false, bestSeller: true, image: '' },
  { id: 16, name: 'The Art of Everyday Cooking', description: 'More than 120 quick, healthy recipes for busy weeknights.', price: 27.0, stock: 85, category: 'Books', featured: false, bestSeller: false, image: '' },
]