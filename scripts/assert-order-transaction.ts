import { OrderStore } from '../src/decision-workload/native/store';
import { assertOrderTransactionRollback } from './lib/order-transaction-probe';
import type { OrderTransactionAtomicityProbe } from './lib/order-transaction-probe';

const dbPath = process.argv[2];
if (!dbPath) {
  throw new Error('database path is required');
}
const store = new OrderStore(dbPath);
const probe: OrderTransactionAtomicityProbe = {
  insertParentThenFailingItem: (scope) => {
    try {
      store.createOrder(scope, {
        reference: 'ORD-999999',
        customerName: 'Rollback Check',
        customerEmail: 'rollback@example.com',
        items: [{ sku: 'SKU-000001', quantity: 0, unitPriceCents: 100 }],
      });
      return { failedAfterParentInsertion: false };
    } catch (error) {
      if (error instanceof Error && error.message.includes('CHECK constraint failed') && error.message.includes('quantity')) {
        return { failedAfterParentInsertion: true };
      }
      throw error;
    }
  },
  countOrdersAndItems: () => store.countOrdersAndItems(),
  close: () => store.close(),
};
try {
  await assertOrderTransactionRollback(probe);
  console.log('order transaction rollback passed');
} finally {
  await probe.close();
}
