// Flash-sale test (k6): BUYERS people try to buy the same product at once.
//
// setup()    sets the product's stock to exactly STOCK (admin token)
// default()  one purchase attempt per iteration, as fast as possible
// teardown() checks that exactly STOCK orders succeeded and stock is 0
//
// Passes only if: every answer is 201 (bought) or 409 (sold out), nothing
// oversold, p95 latency under P95_MS. Run it with scripts/flash-sale.sh.
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const URL = __ENV.URL || 'http://nginx:80';
const PRODUCT = __ENV.PRODUCT || 'Field Automatic Watch';
const STOCK = Number(__ENV.STOCK || 100);
const BUYERS = Number(__ENV.BUYERS || 50000);
const VUS = Number(__ENV.VUS || 2000);
const P95_MS = Number(__ENV.P95_MS || 2000);
const ADMIN_TOKEN = __ENV.ADMIN_TOKEN || 'demo:flash-admin:admin';
const TOKEN = __ENV.TOKEN || ''; // AWS: one real customer token; local: one demo user per buyer

const bought = new Counter('orders_bought');
const soldOut = new Counter('orders_sold_out');
const wrong = new Counter('orders_unexpected');

http.setResponseCallback(http.expectedStatuses(200, 201, 409));

export const options = {
  scenarios: {
    flash_sale: { executor: 'shared-iterations', vus: VUS, iterations: BUYERS, maxDuration: '5m' },
  },
  thresholds: {
    orders_unexpected: ['count==0'],
    orders_bought: [`count==${STOCK}`],
    http_req_failed: ['rate==0'],
    'http_req_duration{name:order}': [`p(95)<${P95_MS}`],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const json = (token) => ({ headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });

export function setup() {
  const list = http.get(`${URL}/products?search=${encodeURIComponent(PRODUCT)}&page_size=5`).json('items');
  const p = list.find((x) => x.name === PRODUCT);
  const body = { name: p.name, description: p.description, price: p.price, category: p.category, featured: p.featured, stock: STOCK };
  const r = http.put(`${URL}/products/${p.id}`, JSON.stringify(body), json(ADMIN_TOKEN));
  if (r.status !== 200) throw new Error(`could not set stock: ${r.status} ${r.body}`);
  console.log(`${BUYERS} buyers, ${VUS} at once, for ${STOCK} x "${PRODUCT}" (id ${p.id})`);
  return { id: p.id };
}

export default function (data) {
  const order = {
    items: [{ productId: data.id, quantity: 1 }],
    shippingAddress: {
      fullName: 'Flash Buyer', email: 'buyer@example.com', street: 'Teststrasse 1',
      postalCode: '10115', city: 'Berlin', country: 'Germany',
    },
    paymentMethod: 'card',
  };
  const token = TOKEN || `demo:buyer-${__VU}-${__ITER}:customer`;
  const r = http.post(`${URL}/orders`, JSON.stringify(order), { ...json(token), tags: { name: 'order' } });
  if (r.status === 201) bought.add(1);
  else if (r.status === 409) soldOut.add(1);
  else wrong.add(1);
}

export function teardown(data) {
  const stock = http.get(`${URL}/products/${data.id}`).json('stock');
  console.log(`final stock: ${stock} (must be 0)`);
  check(stock, { 'nothing oversold, stock is 0': (s) => s === 0 });
}
