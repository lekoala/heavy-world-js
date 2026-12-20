import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDecisionApp as createNativeApp } from '../src/decision-workload/native/app';
import { validateOrderInput as validateNativeOrderInput } from '../src/decision-workload/native/validation';
import { createDecisionApp as createIttyApp } from '../src/decision-workload/itty-routing/app';
import { validateOrderInput as validateTypeBoxOrderInput } from '../src/decision-workload/typebox-validation/validation';
import { ordersPage as renderSharedOrdersPage } from '../src/decision-workload/shared/views';
import { ordersPage as renderKitaOrdersPage } from '../src/decision-workload/kita-rendering/views';
import { OrderStore as SqlOrderStore } from '../src/decision-workload/shared/store';
import { OrderStore as DrizzleOrderStore } from '../src/decision-workload/drizzle-persistence/store';
import type { OrderInput, OrderRecord, OrderScope, OrderStatus, SessionRecord, ValidationResult } from '../src/decision-workload/shared/types';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ci = process.argv.includes('--ci');
const artifactArgument = process.argv.includes('--artifact')
  ? process.argv[process.argv.indexOf('--artifact') + 1]
  : join(root, `benchmarks/results/${ci ? 'ci-' : ''}decision-workload-d2-boundary-diagnostics.json`);
if (!artifactArgument) {
  throw new Error('artifact path is required');
}
const artifactPath = artifactArgument;

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function percentile(values: number[], fraction: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))]!;
}

interface PairSummary {
  iterationsPerBlock: number;
  blockCount: number;
  warmupIterations: number;
  blockMeansUs: number[];
  medianUs: number;
  p95BlockMeanUs: number;
  minBlockMeanUs: number;
  maxBlockMeanUs: number;
}

interface PairResult {
  operation: string;
  executionOrder: string[];
  native: PairSummary;
  variant: PairSummary;
  medianDeltaUs: number;
  medianRatio: number;
}

async function measureBlock(operation: () => unknown | Promise<unknown>, iterations: number): Promise<number> {
  const started = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    await operation();
  }
  return ((performance.now() - started) * 1000) / iterations;
}

async function measurePair(
  operation: string,
  nativeOperation: () => unknown | Promise<unknown>,
  variantOperation: () => unknown | Promise<unknown>,
  iterationsPerBlock: number,
  blockCount: number,
  warmupIterations: number,
): Promise<PairResult> {
  for (let index = 0; index < warmupIterations; index += 1) {
    if (index % 2 === 0) {
      await nativeOperation();
      await variantOperation();
    } else {
      await variantOperation();
      await nativeOperation();
    }
  }
  const blockMeans = {
    native: [] as number[],
    variant: [] as number[],
  };
  const executionOrder: string[] = [];
  for (let block = 0; block < blockCount; block += 1) {
    const nativeFirst = block % 2 === 0;
    executionOrder.push(nativeFirst ? 'native-first' : 'variant-first');
    if (nativeFirst) {
      blockMeans.native.push(await measureBlock(nativeOperation, iterationsPerBlock));
      blockMeans.variant.push(await measureBlock(variantOperation, iterationsPerBlock));
    } else {
      blockMeans.variant.push(await measureBlock(variantOperation, iterationsPerBlock));
      blockMeans.native.push(await measureBlock(nativeOperation, iterationsPerBlock));
    }
  }
  function summarize(samples: number[]): PairSummary {
    return {
      iterationsPerBlock,
      blockCount,
      warmupIterations,
      blockMeansUs: samples,
      medianUs: median(samples),
      p95BlockMeanUs: percentile(samples, 0.95),
      minBlockMeanUs: Math.min(...samples),
      maxBlockMeanUs: Math.max(...samples),
    };
  }
  const native = summarize(blockMeans.native);
  const variant = summarize(blockMeans.variant);
  return {
    operation,
    executionOrder,
    native,
    variant,
    medianDeltaUs: variant.medianUs - native.medianUs,
    medianRatio: variant.medianUs / native.medianUs,
  };
}

const orderInput: OrderInput = {
  reference: 'ORD-123456',
  customerName: 'Benchmark Customer',
  customerEmail: 'benchmark@example.com',
  items: [
    { sku: 'SKU-000001', quantity: 2, unitPriceCents: 1299 },
    { sku: 'SKU-000002', quantity: 1, unitPriceCents: 899 },
  ],
};

const session: SessionRecord = {
  id: 'session-fixture',
  userId: 2,
  username: 'agent',
  role: 'agent',
  csrfToken: 'csrf-fixture',
  createdAt: new Date(0).toISOString(),
};

function fixtureOrders(count: number): OrderRecord[] {
  return Array.from({ length: count }, (_, index) => {
    const id = count - index;
    const status: OrderStatus = index % 3 === 0 ? 'draft' : index % 3 === 1 ? 'submitted' : 'confirmed';
    return {
      id,
      reference: `ORD-${String(id).padStart(6, '0')}`,
      customerName: `Customer ${id}`,
      customerEmail: `customer${id}@example.com`,
      status,
      ownerId: 2,
      ownerUsername: 'agent',
      totalCents: 3797,
      createdAt: new Date(1_700_000_000_000 + id * 1000).toISOString(),
      updatedAt: new Date(1_700_000_100_000 + id * 1000).toISOString(),
      items: orderInput.items,
    };
  });
}

function reference(sequence: number): string {
  return `ORD-${String(sequence).padStart(6, '0')}`;
}

async function measureRouting() {
  const nativeApp = createNativeApp(':memory:');
  const ittyApp = createIttyApp(':memory:');
  try {
    async function measure(app: { fetch: (request: Request) => Promise<Response> }) {
      const response = await app.fetch(new Request('http://decision-workload.test/health'));
      const body = await response.text();
      if (response.status !== 200 || !body.includes('"ok":true')) {
        throw new Error(`unexpected health response ${response.status}`);
      }
    }
    return await measurePair(
      'GET /health through application fetch without network or persistence work',
      () => measure(nativeApp),
      () => measure(ittyApp),
      ci ? 250 : 500,
      8,
      ci ? 100 : 250,
    );
  } finally {
    nativeApp.close();
    ittyApp.close();
  }
}

async function measureValidation() {
  const invalidInput: OrderInput = {
    ...orderInput,
    reference: 'bad-reference',
    items: [{ sku: 'SKU-000001', quantity: 2.5, unitPriceCents: 1299 }],
  };
  const nativeInvalidErrors = validateNativeOrderInput(invalidInput).errors;
  const typeboxInvalidErrors = validateTypeBoxOrderInput(invalidInput).errors;
  if (JSON.stringify(nativeInvalidErrors) !== JSON.stringify(typeboxInvalidErrors)) {
    throw new Error('invalid validation fixtures do not produce the same canonical diagnostics');
  }
  async function measureValid(validate: (candidate: unknown) => unknown) {
    const result = validate(orderInput) as { value: OrderInput | null };
    if (!result.value) {
      throw new Error('valid validation fixture was rejected');
    }
  }
  async function measureInvalid(validate: (candidate: unknown) => unknown) {
    const result = validate(invalidInput) as ValidationResult;
    if (result.errors.length !== 2) {
      throw new Error('invalid validation fixture did not produce the expected diagnostics');
    }
  }
  const valid = await measurePair(
    'valid order input validation in-process',
    () => measureValid(validateNativeOrderInput),
    () => measureValid(validateTypeBoxOrderInput),
    ci ? 1000 : 2000,
    8,
    ci ? 250 : 500,
  );
  const invalid = await measurePair(
    'invalid order input validation with canonical diagnostics in-process',
    () => measureInvalid(validateNativeOrderInput),
    () => measureInvalid(validateTypeBoxOrderInput),
    ci ? 1000 : 2000,
    8,
    ci ? 250 : 500,
  );
  return { valid, invalid };
}

async function measureRendering() {
  const orders = fixtureOrders(50);
  async function measure(render: (session: SessionRecord, orders: OrderRecord[], filters: { status?: OrderStatus; query?: string }) => string) {
    const html = render(session, orders, {});
    if (!html.includes('<h1>Orders</h1>')) {
      throw new Error('rendering fixture did not produce the orders heading');
    }
  }
  return measurePair(
    '50-order HTML list rendering in-process',
    () => measure(renderSharedOrdersPage),
    () => measure(renderKitaOrdersPage),
    ci ? 250 : 500,
    8,
    ci ? 100 : 250,
  );
}

interface StoreProbe {
  listOrders(scope: OrderScope, filters: { status?: OrderStatus | undefined; query?: string | undefined }, limit?: number | null): OrderRecord[];
  createOrder(scope: OrderScope, input: OrderInput): OrderRecord;
  findUser(username: string): { id: number; role: 'admin' | 'agent' } | null;
  close(): void;
}

async function measurePersistence() {
  const sqlStore: StoreProbe = new SqlOrderStore(':memory:');
  const drizzleStore: StoreProbe = new DrizzleOrderStore(':memory:');
  try {
    const stores = { native: sqlStore, variant: drizzleStore };
    const scopes = Object.fromEntries(Object.entries(stores).map(([key, store]) => {
      const user = store.findUser('agent');
      if (!user) {
        throw new Error('seeded agent user missing');
      }
      return [key, { userId: user.id, role: user.role }];
    })) as { native: OrderScope; variant: OrderScope };
    for (const [key, store] of Object.entries(stores)) {
      const scope = scopes[key as keyof typeof scopes];
      for (let index = 1; index <= 50; index += 1) {
        store.createOrder(scope, { ...orderInput, reference: reference(index) });
      }
    }
    const list = await measurePair(
      '50-order scoped list with batched item lookup through direct store calls in memory',
      () => {
        const orders = stores.native.listOrders(scopes.native, {}, 100);
        if (orders.length !== 50) {
          throw new Error(`unexpected native order count ${orders.length}`);
        }
      },
      () => {
        const orders = stores.variant.listOrders(scopes.variant, {}, 100);
        if (orders.length !== 50) {
          throw new Error(`unexpected variant order count ${orders.length}`);
        }
      },
      ci ? 60 : 120,
      8,
      ci ? 15 : 30,
    );
    const sequences = { native: 1000, variant: 1000 };
    const create = await measurePair(
      'single-order transactional creation through direct store calls in memory',
      () => {
        sequences.native += 1;
        stores.native.createOrder(scopes.native, { ...orderInput, reference: reference(sequences.native) });
      },
      () => {
        sequences.variant += 1;
        stores.variant.createOrder(scopes.variant, { ...orderInput, reference: reference(sequences.variant) });
      },
      ci ? 60 : 120,
      8,
      ci ? 10 : 20,
    );
    return { list, create };
  } finally {
    sqlStore.close();
    drizzleStore.close();
  }
}

const artifact = {
  schemaVersion: 1,
  artifact: 'decision-workload-d2-boundary-diagnostics',
  generatedAt: new Date().toISOString(),
  profile: ci ? 'ci' : 'full',
  runtime: {
    bunVersion: Bun.version,
    bunProcessVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    logicalCpus: cpus().length,
  },
  measurementNote: 'in-process interleaved boundary mechanism diagnostics using alternating native-first/variant-first blocks; they isolate library mechanism cost more directly than the sequential end-to-end artifacts, but they are microbenchmarks rather than deployed application capacity evidence; rendering compares the same logical fixture rather than byte-identical markup, and persistence preserves behavior rather than identical SQL statement decomposition (Drizzle uses idiomatic multi-row item insertion)',
  correctness: {
    routing: 'every measured application fetch must return the health payload',
    validation: 'valid fixtures must validate, invalid fixtures must produce exactly two canonical diagnostics, and native/TypeBox invalid diagnostics are compared for equality before measurement',
    rendering: 'every measured render must produce the orders heading for the same logical 50-order fixture',
    persistence: 'list fixtures must return exactly 50 orders; creation fixtures mutate independent in-memory stores with the same sequence of valid inputs',
  },
  boundaries: {
    routing: await measureRouting(),
    validation: await measureValidation(),
    rendering: await measureRendering(),
    persistence: await measurePersistence(),
  },
};

writeFileSync(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`);
console.log(`wrote ${artifactPath}`);
