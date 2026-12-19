export interface OrderCustomer {
  email: string;
  age: number;
}

export interface OrderLineItem {
  sku: string;
  quantity: number;
  unitPriceMinor: number;
  paid: boolean;
}

export interface OrderPayload {
  reference: string;
  customer: OrderCustomer;
  items: OrderLineItem[];
  coupon?: string | null;
  note?: string;
}

export type InputDomain = 'json' | 'javascript-object';

export interface CorpusCase {
  id: string;
  category: 'positive' | 'negative';
  probes: string[];
  input: unknown;
  inputDomain: InputDomain;
  expectedAccepted: boolean;
}

export const targetContract = {
  id: 'order-payload-contract-v1',
  shape: {
    reference: 'required string matching ^ORD-[0-9]{6}$',
    customer: 'required exact object with email and age',
    'customer.email': 'required string matching ^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$',
    'customer.age': 'required integer from 18 through 120',
    items: 'required array of 1 through 20 exact line-item objects',
    'items[].sku': 'required string matching ^SKU-[0-9]{2}$',
    'items[].quantity': 'required integer from 1 through 99',
    'items[].unitPriceMinor': 'required integer from 0 through 1000000',
    'items[].paid': 'required boolean',
    coupon: 'optional exact key; absent, string or null is valid; present undefined is invalid',
    note: 'optional exact key; absent or a string of at most 200 UTF-16 code units is valid; present undefined is invalid',
  },
  semantics: {
    unknownProperties: 'reject at root, customer and line-item objects',
    coercion: 'none',
    transformations: 'none',
    defaults: 'none',
    mutation: 'validation must not mutate its input',
    outputValue: 'when accepted, output must be deeply equal to the input; object identity is measured but not prescribed',
    errors: 'error count, path representation, codes and messages are recorded but are not prescribed by the target contract',
  },
} as const;

function validMinimal(): OrderPayload {
  return {
    reference: 'ORD-000042',
    customer: {
      email: 'buyer@example.test',
      age: 42,
    },
    items: [
      {
        sku: 'SKU-01',
        quantity: 2,
        unitPriceMinor: 1299,
        paid: true,
      },
    ],
  };
}

function validComplete(): OrderPayload {
  return {
    ...validMinimal(),
    coupon: 'SPRING',
    note: 'Leave at reception',
    items: [
      {
        sku: 'SKU-01',
        quantity: 2,
        unitPriceMinor: 1299,
        paid: true,
      },
      {
        sku: 'SKU-02',
        quantity: 1,
        unitPriceMinor: 4999,
        paid: false,
      },
    ],
  };
}

function mutateValid(patch: (value: Record<string, unknown>) => void): Record<string, unknown> {
  const value = validMinimal() as unknown as Record<string, unknown>;
  patch(value);
  return value;
}

function mutateComplete(patch: (value: Record<string, unknown>) => void): Record<string, unknown> {
  const value = validComplete() as unknown as Record<string, unknown>;
  patch(value);
  return value;
}

function customerOf(value: Record<string, unknown>): Record<string, unknown> {
  return value.customer as Record<string, unknown>;
}

function firstItemOf(value: Record<string, unknown>): Record<string, unknown> {
  return (value.items as unknown[])[0] as Record<string, unknown>;
}

type CorpusSeed = Omit<CorpusCase, 'inputDomain'>;

function isJsonCompatible(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every((entry) => isJsonCompatible(entry));
  }
  if (typeof value === 'object' && value !== null) {
    const prototype = Object.getPrototypeOf(value) as object | null;
    if (prototype !== Object.prototype && prototype !== null) {
      return false;
    }
    return Object.values(value).every((entry) => isJsonCompatible(entry));
  }
  return false;
}

const corpusSeeds: CorpusSeed[] = [
  {
    id: 'valid-minimal',
    category: 'positive',
    probes: ['required-shape', 'optional-absent'],
    input: validMinimal(),
    expectedAccepted: true,
  },
  {
    id: 'valid-complete',
    category: 'positive',
    probes: ['required-shape', 'optional-string', 'multiple-items'],
    input: validComplete(),
    expectedAccepted: true,
  },
  {
    id: 'valid-coupon-null',
    category: 'positive',
    probes: ['nullability'],
    input: { ...validMinimal(), coupon: null },
    expectedAccepted: true,
  },
  {
    id: 'valid-note-length-boundary',
    category: 'positive',
    probes: ['string-length-boundary'],
    input: { ...validMinimal(), note: 'x'.repeat(200) },
    expectedAccepted: true,
  },
  {
    id: 'malformed-null',
    category: 'negative',
    probes: ['malformed-input'],
    input: null,
    expectedAccepted: false,
  },
  {
    id: 'malformed-array',
    category: 'negative',
    probes: ['malformed-input'],
    input: [],
    expectedAccepted: false,
  },
  {
    id: 'malformed-string',
    category: 'negative',
    probes: ['malformed-input'],
    input: 'ORD-000042',
    expectedAccepted: false,
  },
  {
    id: 'missing-reference',
    category: 'negative',
    probes: ['missing-property'],
    input: mutateValid((value) => {
      delete value.reference;
    }),
    expectedAccepted: false,
  },
  {
    id: 'missing-customer',
    category: 'negative',
    probes: ['missing-property', 'nested-structure'],
    input: mutateValid((value) => {
      delete value.customer;
    }),
    expectedAccepted: false,
  },
  {
    id: 'missing-items',
    category: 'negative',
    probes: ['missing-property', 'nested-structure'],
    input: mutateValid((value) => {
      delete value.items;
    }),
    expectedAccepted: false,
  },
  {
    id: 'missing-customer-age',
    category: 'negative',
    probes: ['missing-property', 'nested-structure'],
    input: mutateValid((value) => {
      delete customerOf(value).age;
    }),
    expectedAccepted: false,
  },
  {
    id: 'missing-item-quantity',
    category: 'negative',
    probes: ['missing-property', 'nested-structure'],
    input: mutateValid((value) => {
      delete firstItemOf(value).quantity;
    }),
    expectedAccepted: false,
  },
  {
    id: 'unknown-root-property',
    category: 'negative',
    probes: ['unknown-property'],
    input: mutateValid((value) => {
      value.unexpected = true;
    }),
    expectedAccepted: false,
  },
  {
    id: 'unknown-customer-property',
    category: 'negative',
    probes: ['unknown-property', 'nested-structure'],
    input: mutateValid((value) => {
      customerOf(value).nickname = 'buyer';
    }),
    expectedAccepted: false,
  },
  {
    id: 'unknown-item-property',
    category: 'negative',
    probes: ['unknown-property', 'nested-structure'],
    input: mutateValid((value) => {
      firstItemOf(value).discount = 100;
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-reference-pattern',
    category: 'negative',
    probes: ['string-constraint'],
    input: mutateValid((value) => {
      value.reference = 'ORDER-42';
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-email-pattern',
    category: 'negative',
    probes: ['string-constraint', 'nested-structure'],
    input: mutateValid((value) => {
      customerOf(value).email = 'not-an-email';
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-item-sku-pattern',
    category: 'negative',
    probes: ['string-constraint', 'nested-structure'],
    input: mutateValid((value) => {
      firstItemOf(value).sku = 'sku-01';
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-age-string-coercion-control',
    category: 'negative',
    probes: ['coercion-control', 'numeric-constraint', 'nested-structure'],
    input: mutateValid((value) => {
      customerOf(value).age = '42';
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-age-noninteger',
    category: 'negative',
    probes: ['numeric-constraint', 'nested-structure'],
    input: mutateValid((value) => {
      customerOf(value).age = 42.5;
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-age-below-minimum',
    category: 'negative',
    probes: ['numeric-constraint', 'nested-structure'],
    input: mutateValid((value) => {
      customerOf(value).age = 17;
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-quantity-zero',
    category: 'negative',
    probes: ['numeric-constraint', 'nested-structure'],
    input: mutateValid((value) => {
      firstItemOf(value).quantity = 0;
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-quantity-string-coercion-control',
    category: 'negative',
    probes: ['coercion-control', 'numeric-constraint', 'nested-structure'],
    input: mutateValid((value) => {
      firstItemOf(value).quantity = '2';
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-unit-price-negative',
    category: 'negative',
    probes: ['numeric-constraint', 'nested-structure'],
    input: mutateValid((value) => {
      firstItemOf(value).unitPriceMinor = -1;
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-paid-string-coercion-control',
    category: 'negative',
    probes: ['coercion-control', 'nested-structure'],
    input: mutateValid((value) => {
      firstItemOf(value).paid = 'true';
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-items-empty',
    category: 'negative',
    probes: ['array-constraint'],
    input: mutateValid((value) => {
      value.items = [];
    }),
    expectedAccepted: false,
  },
  {
    id: 'invalid-coupon-undefined-present',
    category: 'negative',
    probes: ['exact-optional-key', 'nullability'],
    input: { ...validMinimal(), coupon: undefined },
    expectedAccepted: false,
  },
  {
    id: 'invalid-note-undefined-present',
    category: 'negative',
    probes: ['exact-optional-key'],
    input: { ...validMinimal(), note: undefined },
    expectedAccepted: false,
  },
  {
    id: 'invalid-coupon-number',
    category: 'negative',
    probes: ['nullability', 'coercion-control'],
    input: { ...validMinimal(), coupon: 42 },
    expectedAccepted: false,
  },
  {
    id: 'valid-note-astral-length-boundary',
    category: 'positive',
    probes: ['string-length-boundary', 'unicode-length-semantics'],
    input: { ...validMinimal(), note: '😀'.repeat(100) },
    expectedAccepted: true,
  },
  {
    id: 'invalid-note-astral-length-boundary',
    category: 'negative',
    probes: ['string-length-boundary', 'unicode-length-semantics'],
    input: { ...validMinimal(), note: '😀'.repeat(101) },
    expectedAccepted: false,
  },
  {
    id: 'invalid-note-too-long',
    category: 'negative',
    probes: ['string-length-boundary'],
    input: mutateComplete((value) => {
      value.note = 'x'.repeat(201);
    }),
    expectedAccepted: false,
  },
];

export const corpusCases: CorpusCase[] = corpusSeeds.map((seed) => ({
  ...seed,
  inputDomain: isJsonCompatible(seed.input) ? 'json' : 'javascript-object',
}));
