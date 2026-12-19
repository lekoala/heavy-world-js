import {
  positiveIntegerEnv,
  serializedInputFixture,
  summarizeSerializedItemsNormalized,
} from '../shared/order-workload';

const itemCount = positiveIntegerEnv('AOT_ITEM_COUNT', 20_000);
const serialized = serializedInputFixture(itemCount, process.env.AOT_CORRUPT_INPUT === '1');
const result = summarizeSerializedItemsNormalized(serialized);
const payload = {
  kind: 'cli-normalized-v1',
  itemCount,
  result,
};
process.stdout.write(`${JSON.stringify(payload)}\n`);
