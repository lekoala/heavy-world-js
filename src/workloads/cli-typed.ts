import { canonicalCliPayload, positiveIntegerEnv } from '../shared/order-workload';

const itemCount = positiveIntegerEnv('AOT_ITEM_COUNT', 20_000);
const payload = canonicalCliPayload(itemCount);
process.stdout.write(`${JSON.stringify(payload)}\n`);
