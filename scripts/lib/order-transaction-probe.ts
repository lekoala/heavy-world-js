import assert from 'node:assert/strict';

export interface OrderTransactionAtomicityProbe {
  insertParentThenFailingItem(scope: { userId: number; role: 'admin' | 'agent' }): { failedAfterParentInsertion: boolean } | Promise<{ failedAfterParentInsertion: boolean }>;
  countOrdersAndItems(): { orders: number; items: number } | Promise<{ orders: number; items: number }>;
  close(): void | Promise<void>;
}

export async function assertOrderTransactionRollback(probe: OrderTransactionAtomicityProbe): Promise<void> {
  const before = await probe.countOrdersAndItems();
  const outcome = await probe.insertParentThenFailingItem({ userId: 1, role: 'admin' });
  assert.equal(outcome.failedAfterParentInsertion, true, 'the probe must fail at item insertion after parent insertion');
  const after = await probe.countOrdersAndItems();
  assert.deepEqual(after, before, 'a failed item insert must roll back the parent order');
}
