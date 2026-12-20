import assert from 'node:assert/strict';
import { OrderStore, StoreError } from '../src/decision-workload/native/store';

const dbPath = process.argv[2];
assert.ok(dbPath, 'database path is required');
const store = new OrderStore(dbPath);
try {
  const before = store.countOrdersAndItems();
  try {
    store.createOrder({ userId: 1, role: 'admin' }, {
      reference: 'ORD-999999',
      customerName: 'Rollback Check',
      customerEmail: 'rollback@example.com',
      items: [{ sku: 'SKU-000001', quantity: 0, unitPriceCents: 100 }],
    });
    assert.fail('invalid item should violate the order_items quantity constraint');
  } catch (error) {
    assert.ok(!(error instanceof StoreError), `expected a raw SQL constraint failure, got ${error}`);
  }
  const after = store.countOrdersAndItems();
  assert.deepEqual(after, before, 'a failed item insert must roll back the parent order');
  console.log('order transaction rollback passed');
} finally {
  store.close();
}
