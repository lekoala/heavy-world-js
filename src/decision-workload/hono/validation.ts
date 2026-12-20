import * as v from 'valibot';
import type { OrderInput, OrderStatus, ValidationResult } from '../shared/types';
import { normalizeOrderCandidate } from '../shared/order-candidate';
import { parseRawItemsText } from '../shared/order-form';

const referencePattern = /^ORD-[0-9]{6}$/;
const skuPattern = /^SKU-[0-9]{6}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const validationMessages = {
  reference: 'reference must match ORD-000000',
  customerName: 'customerName must contain between 2 and 80 characters',
  customerEmail: 'customerEmail must be a valid email shape',
  items: 'items must contain between 1 and 5 rows',
  sku: 'sku must match SKU-000000',
  quantity: 'quantity must be an integer from 1 through 100',
  unitPriceCents: 'unitPriceCents must be an integer from 0 through 10000000',
} as const;

function integerInput(message: string, minimum: number, maximum: number) {
  return v.pipe(
    v.unknown(),
    v.transform((value) => {
      if (typeof value === 'number') {
        return value;
      }
      if (typeof value !== 'string') {
        return Number.NaN;
      }
      const trimmed = value.trim();
      return /^-?[0-9]+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : Number.NaN;
    }),
    v.check((value) => Number.isSafeInteger(value) && value >= minimum && value <= maximum, message),
  );
}

const quantitySchema = integerInput(validationMessages.quantity, 1, 100);
const unitPriceSchema = integerInput(validationMessages.unitPriceCents, 0, 10_000_000);

const itemSchema = v.object({
  sku: v.pipe(v.string(), v.trim(), v.regex(skuPattern, validationMessages.sku)),
  quantity: quantitySchema,
  unitPriceCents: unitPriceSchema,
});

export const orderInputSchema = v.object({
  reference: v.pipe(v.string(), v.trim(), v.regex(referencePattern, validationMessages.reference)),
  customerName: v.pipe(v.string(), v.trim(), v.minLength(2, validationMessages.customerName), v.maxLength(80, validationMessages.customerName)),
  customerEmail: v.pipe(v.string(), v.trim(), v.regex(emailPattern, validationMessages.customerEmail)),
  items: v.pipe(v.array(itemSchema), v.minLength(1, validationMessages.items), v.maxLength(5, validationMessages.items)),
});


function pathKey(entry: unknown): unknown {
  return entry && typeof entry === 'object' && 'key' in entry ? (entry as { key?: unknown }).key : entry;
}

function issueMessage(issue: { message: string; path?: readonly unknown[] | undefined }): string {
  const keys = (issue.path ?? []).map(pathKey);
  if (keys[0] === 'items' && typeof keys[1] === 'number' && typeof keys[2] === 'string') {
    return `items[${keys[1]}].${issue.message}`;
  }
  return issue.message;
}

export async function validateOrderInput(candidate: unknown): Promise<ValidationResult> {
  const normalized = normalizeOrderCandidate(candidate);
  const rowCountInvalid = normalized.items.length < 1 || normalized.items.length > 5;
  const validationInput = rowCountInvalid ? { ...normalized, items: [] } : normalized;
  const result = await orderInputSchema['~standard'].validate(validationInput);
  if (result.issues) {
    return { value: null, errors: [...new Set(result.issues.map(issueMessage))] };
  }
  return { value: result.value as OrderInput, errors: [] };
}

export function orderInputFromForm(form: FormData): unknown {
  const itemsText = typeof form.get('itemsText') === 'string' ? String(form.get('itemsText')) : '';
  return {
    reference: form.get('reference'),
    customerName: form.get('customerName'),
    customerEmail: form.get('customerEmail'),
    items: parseRawItemsText(itemsText),
  };
}

export function parseStatusFilter(value: string | null): OrderStatus | undefined {
  return value === 'draft' || value === 'submitted' || value === 'confirmed' ? value : undefined;
}
