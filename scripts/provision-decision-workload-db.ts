import { OrderStore } from '../src/decision-workload/shared/store';

const dbPath = process.argv[2];
if (!dbPath) {
  throw new Error('usage: bun scripts/provision-decision-workload-db.ts <database-path> [seeded-agent-order-count]');
}
const orderCount = Number(process.argv[3] ?? 0);
if (!Number.isSafeInteger(orderCount) || orderCount < 0) {
  throw new Error('order count must be a non-negative safe integer');
}
const store = new OrderStore(dbPath);
for (let index = 0; index < orderCount; index += 1) {
  store.createOrder({ userId: 2, role: 'agent' }, {
    reference: `ORD-${100000 + index}`,
    customerName: `Seeded Customer ${index % 17}`,
    customerEmail: `seeded${index}@example.com`,
    items: [{ sku: `SKU-${String(1 + (index % 9)).padStart(6, '0')}`, quantity: 1 + (index % 3), unitPriceCents: 900 + (index % 11) * 100 }],
  });
}
store.close();
