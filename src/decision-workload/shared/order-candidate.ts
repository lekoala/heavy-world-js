export interface OrderCandidateShape {
  reference: string;
  customerName: string;
  customerEmail: string;
  items: Array<{ sku: string; quantity: unknown; unitPriceCents: unknown }>;
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringCandidate(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function normalizeOrderCandidate(candidate: unknown): OrderCandidateShape {
  const input = objectRecord(candidate);
  const rawItems = Array.isArray(input.items) ? input.items : [];
  return {
    reference: stringCandidate(input.reference),
    customerName: stringCandidate(input.customerName),
    customerEmail: stringCandidate(input.customerEmail),
    items: rawItems.map((entry) => {
      const item = objectRecord(entry);
      return {
        sku: stringCandidate(item.sku),
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
      };
    }),
  };
}
