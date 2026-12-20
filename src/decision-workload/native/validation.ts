import type { OrderInput, OrderItemInput, OrderStatus, ValidationResult } from './types';

const referencePattern = /^ORD-[0-9]{6}$/;
const skuPattern = /^SKU-[0-9]{6}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return value;
  }
  if (typeof value === 'string' && /^-?[0-9]+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function validateItems(items: OrderItemInput[], errors: string[]): void {
  if (items.length < 1 || items.length > 5) {
    errors.push('items must contain between 1 and 5 rows');
    return;
  }
  items.forEach((item, index) => {
    if (!skuPattern.test(item.sku)) {
      errors.push(`items[${index}].sku must match SKU-000000`);
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
      errors.push(`items[${index}].quantity must be an integer from 1 through 100`);
    }
    if (!Number.isInteger(item.unitPriceCents) || item.unitPriceCents < 0 || item.unitPriceCents > 10_000_000) {
      errors.push(`items[${index}].unitPriceCents must be an integer from 0 through 10000000`);
    }
  });
}

export function validateOrderInput(candidate: unknown): ValidationResult {
  const input = candidate && typeof candidate === 'object' ? candidate as Record<string, unknown> : {};
  const errors: string[] = [];
  const reference = asString(input.reference);
  const customerName = asString(input.customerName);
  const customerEmail = asString(input.customerEmail);
  if (!referencePattern.test(reference)) {
    errors.push('reference must match ORD-000000');
  }
  if (customerName.length < 2 || customerName.length > 80) {
    errors.push('customerName must contain between 2 and 80 characters');
  }
  if (!emailPattern.test(customerEmail)) {
    errors.push('customerEmail must be a valid email shape');
  }
  const rawItems = Array.isArray(input.items) ? input.items : [];
  const items: OrderItemInput[] = rawItems.map((entry) => {
    const item = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
    return {
      sku: asString(item.sku),
      quantity: asInteger(item.quantity) ?? -1,
      unitPriceCents: asInteger(item.unitPriceCents) ?? -1,
    };
  });
  validateItems(items, errors);
  if (errors.length > 0) {
    return { value: null, errors };
  }
  return {
    value: { reference, customerName, customerEmail, items },
    errors: [],
  };
}

export function parseItemsText(value: string): OrderItemInput[] {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const [sku = '', quantity = '', unitPriceCents = ''] = line.split(',').map((part) => part.trim());
    return {
      sku,
      quantity: asInteger(quantity) ?? -1,
      unitPriceCents: asInteger(unitPriceCents) ?? -1,
    };
  });
}

export function orderInputFromForm(form: FormData): unknown {
  return {
    reference: form.get('reference'),
    customerName: form.get('customerName'),
    customerEmail: form.get('customerEmail'),
    items: parseItemsText(asString(form.get('itemsText'))),
  };
}

export function parseStatusFilter(value: string | null): OrderStatus | undefined {
  return value === 'draft' || value === 'submitted' || value === 'confirmed' ? value : undefined;
}
