import { OrderStore } from '../src/decision-workload/native/store';

const dbPath = process.argv[2];
if (!dbPath) {
  throw new Error('usage: bun scripts/provision-decision-workload-db.ts <database-path>');
}
const store = new OrderStore(dbPath);
store.close();
