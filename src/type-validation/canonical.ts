export function canonicalize(value: unknown): string {
  if (value === undefined) {
    return 'undefined';
  }
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'number') {
    if (Number.isNaN(value)) {
      return 'number:nan';
    }
    if (value === Infinity) {
      return 'number:infinity';
    }
    if (value === -Infinity) {
      return 'number:-infinity';
    }
    return `number:${String(value)}`;
  }
  if (typeof value === 'string') {
    return `string:${JSON.stringify(value)}`;
  }
  if (typeof value === 'boolean') {
    return `boolean:${String(value)}`;
  }
  if (typeof value === 'bigint') {
    return `bigint:${String(value)}`;
  }
  if (Array.isArray(value)) {
    return `array:[${value.map((entry) => canonicalize(entry)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`);
    return `object:{${entries.join(',')}}`;
  }
  return `${typeof value}:unsupported`;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
