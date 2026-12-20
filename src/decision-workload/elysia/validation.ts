import { t } from 'elysia';
import { Type } from '@sinclair/typebox';
import type { OrderStatus } from '../shared/types';

const orderValidationMessages = {
  reference: 'reference must match ORD-000000',
  customerName: 'customerName must contain between 2 and 80 characters',
  customerEmail: 'customerEmail must be a valid email shape',
  items: 'items must contain between 1 and 5 rows',
  sku: 'sku must match SKU-000000',
  quantity: 'quantity must be an integer from 1 through 100',
  unitPriceCents: 'unitPriceCents must be an integer from 0 through 10000000',
} as const;

function trimmedPattern(pattern: string, error: string) {
  return t.Transform(t.String({ pattern, error }))
    .Decode((value) => value.trim())
    .Encode((value) => value);
}

const integerOptions = {
  minimum: 1,
  maximum: 100,
  error: orderValidationMessages.quantity,
} as const;

const unitPriceOptions = {
  minimum: 0,
  maximum: 10_000_000,
  error: orderValidationMessages.unitPriceCents,
} as const;

export const orderItemSchema = t.Object({
  sku: trimmedPattern('^\\s*SKU-[0-9]{6}\\s*$', orderValidationMessages.sku),
  quantity: Type.Integer(integerOptions),
  unitPriceCents: Type.Integer(unitPriceOptions),
});

export const orderBodySchema = t.Object({
  reference: trimmedPattern('^\\s*ORD-[0-9]{6}\\s*$', orderValidationMessages.reference),
  customerName: trimmedPattern('^\\s*\\S[\\s\\S]{0,78}\\S\\s*$', orderValidationMessages.customerName),
  customerEmail: trimmedPattern('^\\s*[^@\\s]+@[^@\\s]+\\.[^@\\s]+\\s*$', orderValidationMessages.customerEmail),
  items: t.Array(orderItemSchema, {
    minItems: 1,
    maxItems: 5,
    error: orderValidationMessages.items,
  }),
});


export function validationMessages(error: unknown): string[] {
  const validationError = error as {
    all?: Array<{ message?: string; path?: string; summary?: string; schema?: { error?: unknown } }>;
  };
  const messages: string[] = [];
  for (const issue of validationError.all ?? []) {
    const custom = issue.schema?.error;
    const message = typeof custom === 'string' ? custom : issue.summary ?? issue.message ?? 'invalid input';
    const segments = (issue.path ?? '').split('/').filter(Boolean);
    if (segments[0] === 'items') {
      if (segments.length === 2) {
        messages.push(...[orderValidationMessages.sku, orderValidationMessages.quantity, orderValidationMessages.unitPriceCents].map((itemMessage) => `items[${segments[1]}].${itemMessage}`));
        continue;
      }
      if (segments.length >= 3) {
        messages.push(`items[${segments[1]}].${orderValidationMessages[segments[2] as keyof typeof orderValidationMessages] ?? message}`);
        continue;
      }
    }
    messages.push(message);
  }
  return [...new Set(messages)];
}


export function parseStatusFilter(value: string | null): OrderStatus | undefined {
  return value === 'draft' || value === 'submitted' || value === 'confirmed' ? value : undefined;
}
