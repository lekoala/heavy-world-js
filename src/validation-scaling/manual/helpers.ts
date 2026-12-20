export function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function stringCandidate(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function integerCandidate(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : Number.NaN;
}

export function arrayCandidate(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function valid<T>(value: T) {
  return { value, errors: [] };
}

export function invalid(errors: string[]) {
  return { value: null, errors };
}

export function checkPattern(errors: string[], value: string, pattern: RegExp, message: string, prefix = ''): void {
  if (!pattern.test(value)) {
    errors.push(`${prefix}${message}`);
  }
}

export function checkLength(errors: string[], value: string, minimum: number, maximum: number, message: string, prefix = ''): void {
  if (value.length < minimum || value.length > maximum) {
    errors.push(`${prefix}${message}`);
  }
}

export function checkInteger(errors: string[], value: number, minimum: number, maximum: number, message: string, prefix = ''): void {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    errors.push(`${prefix}${message}`);
  }
}
