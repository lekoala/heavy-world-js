import { Type } from '@sinclair/typebox';
import { TypeCompiler } from '@sinclair/typebox/compiler';
import { normalizeOrderCandidate } from '../shared/order-candidate';
import { parseRawItemsText } from '../shared/order-form';
import type { OrderInput, OrderItemInput, OrderStatus, ValidationResult } from '../shared/types';

const validationMessages = {
  reference: 'reference must match ORD-000000',
  customerName: 'customerName must contain between 2 and 80 characters',
  customerEmail: 'customerEmail must be a valid email shape',
  items: 'items must contain between 1 and 5 rows',
  sku: 'sku must match SKU-000000',
  quantity: 'quantity must be an integer from 1 through 100',
  unitPriceCents: 'unitPriceCents must be an integer from 0 through 10000000',
} as const;

const orderItemSchema = Type.Object({
  sku: Type.String({ pattern: '^SKU-[0-9]{6}$', error: validationMessages.sku }),
  quantity: Type.Integer({ minimum: 1, maximum: 100, error: validationMessages.quantity }),
  unitPriceCents: Type.Integer({ minimum: 0, maximum: 10_000_000, error: validationMessages.unitPriceCents }),
});

const orderInputSchema = Type.Object({
  reference: Type.String({ pattern: '^ORD-[0-9]{6}$', error: validationMessages.reference }),
  customerName: Type.String({ minLength: 2, maxLength: 80, error: validationMessages.customerName }),
  customerEmail: Type.String({ pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$', error: validationMessages.customerEmail }),
  items: Type.Array(orderItemSchema, { minItems: 1, maxItems: 5, error: validationMessages.items }),
});

const compiledOrderInput = TypeCompiler.Compile(orderInputSchema);

function integerCandidate(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? value : Number.NaN;
  }
  if (typeof value === 'string' && /^-?[0-9]+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isSafeInteger(parsed) ? parsed : Number.NaN;
  }
  return Number.NaN;
}

interface TypeBoxIssue {
  path: string;
  message: string;
  schema?: { error?: unknown };
}

function issueMessage(issue: TypeBoxIssue): string {
  const custom = typeof issue.schema?.error === 'string' ? issue.schema.error : issue.message;
  const segments = issue.path.split('/').filter(Boolean);
  if (segments[0] === 'items' && segments.length >= 3) {
    return `items[${segments[1]}].${custom}`;
  }
  return custom;
}

export function validateOrderInput(candidate: unknown): ValidationResult {
  const normalized = normalizeOrderCandidate(candidate);
  const items: OrderItemInput[] = normalized.items.map((item) => ({
    sku: item.sku.trim(),
    quantity: integerCandidate(item.quantity),
    unitPriceCents: integerCandidate(item.unitPriceCents),
  }));
  const value: OrderInput = {
    reference: normalized.reference.trim(),
    customerName: normalized.customerName.trim(),
    customerEmail: normalized.customerEmail.trim(),
    items,
  };
  const rowCountInvalid = items.length < 1 || items.length > 5;
  const validationInput = rowCountInvalid ? { ...value, items: [] } : value;
  if (!compiledOrderInput.Check(validationInput)) {
    return {
      value: null,
      errors: [...new Set([...compiledOrderInput.Errors(validationInput)].map(issueMessage))],
    };
  }
  return { value, errors: [] };
}

export function orderInputFromForm(form: FormData): unknown {
  const itemsTextValue = form.get('itemsText');
  return {
    reference: form.get('reference'),
    customerName: form.get('customerName'),
    customerEmail: form.get('customerEmail'),
    items: parseRawItemsText(typeof itemsTextValue === 'string' ? itemsTextValue : ''),
  };
}

export function parseStatusFilter(value: string | null): OrderStatus | undefined {
  return value === 'draft' || value === 'submitted' || value === 'confirmed' ? value : undefined;
}
