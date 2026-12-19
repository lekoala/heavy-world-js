export interface LineItem {
  readonly id: number;
  readonly sku: string;
  readonly unitPriceMinor: number;
  readonly quantity: number;
  readonly paid: boolean;
}

export interface WorkloadSummary {
  readonly itemCount: number;
  readonly paidCount: number;
  readonly quantity: number;
  readonly totalMinor: number;
  readonly checksumHex: string;
}

export function positiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive safe integer`);
  }
  return parsed;
}

export function nonNegativeIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative safe integer`);
  }
  return parsed;
}

export function buildItems(itemCount: number): LineItem[] {
  const items: LineItem[] = [];
  for (let index = 0; index < itemCount; index += 1) {
    items.push({
      id: index + 1,
      sku: `SKU-${String(index % 97).padStart(2, '0')}`,
      unitPriceMinor: 100 + ((index * 37) % 2500),
      quantity: 1 + (index % 7),
      paid: index % 5 !== 0,
    });
  }
  return items;
}

export function summarizeItems(items: readonly LineItem[]): WorkloadSummary {
  let paidCount = 0;
  let quantity = 0;
  let totalMinor = 0;
  let checksum = 0;

  for (const item of items) {
    const lineTotal = item.unitPriceMinor * item.quantity;
    totalMinor += lineTotal;
    quantity += item.quantity;
    if (item.paid) {
      paidCount += 1;
    }
    checksum = (
      checksum +
      Math.imul(lineTotal, 31) +
      Math.imul(item.id, 17) +
      item.sku.length
    ) >>> 0;
  }

  return {
    itemCount: items.length,
    paidCount,
    quantity,
    totalMinor,
    checksumHex: checksum.toString(16).padStart(8, '0'),
  };
}

export function serializeItems(items: readonly LineItem[]): string {
  return JSON.stringify(items);
}

function numberField(record: Record<string, unknown>, name: string): number {
  const value = record[name];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a safe integer`);
  }
  return value;
}

export function summarizeSerializedItemsGuarded(serialized: string): WorkloadSummary {
  const parsed: unknown = JSON.parse(serialized);
  if (!Array.isArray(parsed)) {
    throw new Error('serialized input must be an array');
  }

  let paidCount = 0;
  let quantity = 0;
  let totalMinor = 0;
  let checksum = 0;

  for (const value of parsed) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error('line item must be an object');
    }
    const record = value as Record<string, unknown>;
    const id = numberField(record, 'id');
    const sku = record.sku;
    const unitPriceMinor = numberField(record, 'unitPriceMinor');
    const itemQuantity = numberField(record, 'quantity');
    const paid = record.paid;
    if (typeof sku !== 'string') {
      throw new Error('sku must be a string');
    }
    if (typeof paid !== 'boolean') {
      throw new Error('paid must be a boolean');
    }

    const lineTotal = unitPriceMinor * itemQuantity;
    totalMinor += lineTotal;
    quantity += itemQuantity;
    if (paid) {
      paidCount += 1;
    }
    checksum = (
      checksum +
      Math.imul(lineTotal, 31) +
      Math.imul(id, 17) +
      sku.length
    ) >>> 0;
  }

  return {
    itemCount: parsed.length,
    paidCount,
    quantity,
    totalMinor,
    checksumHex: checksum.toString(16).padStart(8, '0'),
  };
}

export function serializedInputFixture(itemCount: number, corrupt: boolean): string {
  const items = buildItems(itemCount);
  if (!corrupt) {
    return serializeItems(items);
  }
  const corrupted = items.map((item) => ({ ...item })) as Array<Record<string, unknown>>;
  const first = corrupted[0];
  if (first !== undefined) {
    first.quantity = '1';
  }
  return JSON.stringify(corrupted);
}

export function parseSerializedItems(serialized: string): LineItem[] {
  const parsed: unknown = JSON.parse(serialized);
  if (!Array.isArray(parsed)) {
    throw new Error('serialized input must be an array');
  }

  const items: LineItem[] = [];
  for (const value of parsed) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error('line item must be an object');
    }
    const record = value as Record<string, unknown>;
    const id = numberField(record, 'id');
    const sku = record.sku;
    const unitPriceMinor = numberField(record, 'unitPriceMinor');
    const itemQuantity = numberField(record, 'quantity');
    const paid = record.paid;
    if (typeof sku !== 'string') {
      throw new Error('sku must be a string');
    }
    if (typeof paid !== 'boolean') {
      throw new Error('paid must be a boolean');
    }
    items.push({
      id,
      sku,
      unitPriceMinor,
      quantity: itemQuantity,
      paid,
    });
  }
  return items;
}

export function summarizeSerializedItemsNormalized(serialized: string): WorkloadSummary {
  return summarizeItems(parseSerializedItems(serialized));
}

export function canonicalCliPayload(itemCount: number) {
  const result = summarizeItems(buildItems(itemCount));
  return {
    kind: 'cli-typed-v1',
    itemCount,
    result,
  };
}

export function canonicalHttpPayload(itemCount: number) {
  const result = summarizeItems(buildItems(itemCount));
  return {
    kind: 'http-summary-v1',
    itemCount,
    result,
  };
}
