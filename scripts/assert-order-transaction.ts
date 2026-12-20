import { OrderStore as SqlOrderStore } from '../src/decision-workload/shared/store';
import { OrderStore as DrizzleOrderStore } from '../src/decision-workload/drizzle-persistence/store';
import { assertOrderTransactionRollback } from './lib/order-transaction-probe';
import type { OrderTransactionAtomicityProbe } from './lib/order-transaction-probe';

const storeName = process.argv.find((argument) => argument.startsWith('--store='))?.slice('--store='.length) ?? 'sql';
const dbPath = process.argv.filter((argument, index) => index >= 2 && !argument.startsWith('--'))[0];
if (!dbPath) {
  throw new Error('database path is required');
}
if (!['sql', 'drizzle'].includes(storeName)) {
  throw new Error(`unknown order store probe: ${storeName}`);
}
const store = storeName === 'drizzle' ? new DrizzleOrderStore(dbPath) : new SqlOrderStore(dbPath);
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
  console.log(`order transaction rollback passed for ${storeName}`);
} finally {
  await probe.close();
}
