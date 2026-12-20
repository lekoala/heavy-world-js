import type { ValidationFormName, ValidationScaleName } from './types';

export const scaleForms: Record<ValidationScaleName, ValidationFormName[]> = {
  small: ['order'],
  medium: ['order', 'customer', 'product'],
  large: ['order', 'customer', 'product', 'shipment', 'refund', 'invoice'],
};

export const messages = {
  orderReference: 'reference must match ORD-000000',
  customerReference: 'reference must match CUS-000000',
  shipmentReference: 'reference must match SHP-000000',
  refundReference: 'reference must match RFD-000000',
  invoiceReference: 'reference must match INV-000000',
  displayName: 'displayName must contain between 2 and 80 characters',
  customerName: 'customerName must contain between 2 and 80 characters',
  carrierName: 'carrierName must contain between 2 and 40 characters',
  reason: 'reason must contain between 2 and 120 characters',
  email: 'email must be a valid email shape',
  sku: 'sku must match SKU-000000',
  quantity: 'quantity must be an integer from 1 through 100',
  unitPriceCents: 'unitPriceCents must be an integer from 0 through 10000000',
  amountCents: 'amountCents must be an integer from 1 through 10000000',
  creditLimitCents: 'creditLimitCents must be an integer from 0 through 1000000',
  stockQuantity: 'stockQuantity must be an integer from 0 through 100000',
  weightGrams: 'weightGrams must be an integer from 1 through 200000',
  dueInDays: 'dueInDays must be an integer from 0 through 365',
  itemsRows: 'items must contain between 1 and 5 rows',
  tagsRows: 'tags must contain between 0 and 5 rows',
  categoriesRows: 'categories must contain between 1 and 4 rows',
  packagesRows: 'packages must contain between 1 and 10 rows',
  refundLinesRows: 'lines must contain between 1 and 5 rows',
  invoiceLinesRows: 'lines must contain between 1 and 10 rows',
  tagCode: 'code must match TAG-0000',
  categoryCode: 'code must match CAT-AAA',
  packageLabel: 'label must match PKG-000000',
} as const;

export const validInputs = {
  order: {
    reference: 'ORD-123456',
    customerName: 'Ada Lovelace',
    customerEmail: 'ada@example.com',
    items: [
      { sku: 'SKU-000001', quantity: 2, unitPriceCents: 1299 },
      { sku: 'SKU-000002', quantity: 1, unitPriceCents: 899 },
    ],
  },
  customer: {
    reference: 'CUS-123456',
    displayName: 'Ada Lovelace',
    contactEmail: 'ada@example.com',
    creditLimitCents: 50_000,
    tags: [{ code: 'TAG-VIP1' }, { code: 'TAG-EU22' }],
  },
  product: {
    sku: 'SKU-123456',
    displayName: 'Heavy hammer',
    unitPriceCents: 4999,
    stockQuantity: 12,
    categories: [{ code: 'CAT-TOO' }, { code: 'CAT-HRD' }],
  },
  shipment: {
    reference: 'SHP-123456',
    orderReference: 'ORD-123456',
    carrierName: 'Carrier',
    packages: [
      { label: 'PKG-000001', weightGrams: 1200 },
      { label: 'PKG-000002', weightGrams: 800 },
    ],
  },
  refund: {
    reference: 'RFD-123456',
    orderReference: 'ORD-123456',
    reason: 'Damaged item',
    lines: [
      { sku: 'SKU-000001', quantity: 1, amountCents: 1299 },
      { sku: 'SKU-000002', quantity: 1, amountCents: 899 },
    ],
  },
  invoice: {
    reference: 'INV-123456',
    customerReference: 'CUS-123456',
    billingEmail: 'billing@example.com',
    dueInDays: 30,
    lines: [
      { sku: 'SKU-000001', quantity: 2, unitPriceCents: 1299 },
      { sku: 'SKU-000002', quantity: 1, unitPriceCents: 899 },
    ],
  },
} as const;

export interface InvalidCase {
  id: string;
  form: ValidationFormName;
  input: unknown;
  errors: string[];
}

function invalidCase(id: string, form: ValidationFormName, mutate: (input: any) => void, errors: string[]): InvalidCase {
  const input = structuredClone(validInputs[form]);
  mutate(input);
  return { id, form, input, errors };
}

export const invalidCases: InvalidCase[] = [
  invalidCase('order-reference', 'order', (input) => { input.reference = 'bad'; }, [messages.orderReference]),
  invalidCase('order-customer-name', 'order', (input) => { input.customerName = 'A'; }, [messages.customerName]),
  invalidCase('order-customer-email', 'order', (input) => { input.customerEmail = true; }, ['customerEmail must be a valid email shape']),
  invalidCase('order-item-count', 'order', (input) => { input.items = []; }, [messages.itemsRows]),
  invalidCase('order-item-sku', 'order', (input) => { input.items[0].sku = 'bad'; }, [`items[0].${messages.sku}`]),
  invalidCase('order-item-quantity', 'order', (input) => { input.items[1].quantity = 1.5; }, [`items[1].${messages.quantity}`]),
  invalidCase('order-item-price', 'order', (input) => { input.items[0].unitPriceCents = -1; }, [`items[0].${messages.unitPriceCents}`]),
  invalidCase('order-multiple-fields', 'order', (input) => {
    input.reference = 'bad';
    input.customerName = 'A';
    input.items[0].sku = 'bad';
    input.items[1].quantity = 0;
  }, [
    messages.orderReference,
    messages.customerName,
    `items[0].${messages.sku}`,
    `items[1].${messages.quantity}`,
  ]),
  invalidCase('order-row-count-precedence', 'order', (input) => {
    input.reference = 'bad';
    input.items = [
      { sku: 'bad', quantity: 0, unitPriceCents: -1 },
      ...input.items,
      ...input.items,
      ...input.items,
    ];
  }, [messages.orderReference, messages.itemsRows]),

  invalidCase('customer-reference', 'customer', (input) => { input.reference = 'bad'; }, [messages.customerReference]),
  invalidCase('customer-display-name', 'customer', (input) => { input.displayName = null; }, [messages.displayName]),
  invalidCase('customer-email', 'customer', (input) => { input.contactEmail = 'bad'; }, ['contactEmail must be a valid email shape']),
  invalidCase('customer-credit-limit', 'customer', (input) => { input.creditLimitCents = 1_000_001; }, [messages.creditLimitCents]),
  invalidCase('customer-tag-count', 'customer', (input) => { input.tags = Array.from({ length: 6 }, (_, index) => ({ code: `TAG-A00${index}` })); }, [messages.tagsRows]),
  invalidCase('customer-tags-type', 'customer', (input) => { input.tags = null; }, [messages.tagsRows]),
  invalidCase('customer-tag-code', 'customer', (input) => { input.tags[1].code = 'bad'; }, [`tags[1].${messages.tagCode}`]),
  invalidCase('customer-tag-count-precedence', 'customer', (input) => {
    input.tags = [...input.tags, ...input.tags, ...input.tags, { code: 'bad' }];
  }, [messages.tagsRows]),

  invalidCase('product-sku', 'product', (input) => { input.sku = 'bad'; }, [messages.sku]),
  invalidCase('product-display-name', 'product', (input) => { input.displayName = 'x'.repeat(81); }, [messages.displayName]),
  invalidCase('product-price', 'product', (input) => { input.unitPriceCents = 1.5; }, [messages.unitPriceCents]),
  invalidCase('product-stock', 'product', (input) => { input.stockQuantity = 100001; }, [messages.stockQuantity]),
  invalidCase('product-category-count', 'product', (input) => { input.categories = []; }, [messages.categoriesRows]),
  invalidCase('product-category-code', 'product', (input) => { input.categories[0].code = 'bad'; }, [`categories[0].${messages.categoryCode}`]),

  invalidCase('shipment-reference', 'shipment', (input) => { input.reference = 'bad'; }, [messages.shipmentReference]),
  invalidCase('shipment-order-reference', 'shipment', (input) => { input.orderReference = 'bad'; }, [`orderReference must match ORD-000000`]),
  invalidCase('shipment-carrier', 'shipment', (input) => { input.carrierName = 'x'.repeat(41); }, [messages.carrierName]),
  invalidCase('shipment-package-count', 'shipment', (input) => { input.packages = []; }, [messages.packagesRows]),
  invalidCase('shipment-package-label', 'shipment', (input) => { input.packages[0].label = 'bad'; }, [`packages[0].${messages.packageLabel}`]),
  invalidCase('shipment-package-weight', 'shipment', (input) => { input.packages[1].weightGrams = 0; }, [`packages[1].${messages.weightGrams}`]),

  invalidCase('refund-reference', 'refund', (input) => { input.reference = 'bad'; }, [messages.refundReference]),
  invalidCase('refund-order-reference', 'refund', (input) => { input.orderReference = 'bad'; }, [`orderReference must match ORD-000000`]),
  invalidCase('refund-reason', 'refund', (input) => { input.reason = 'x'; }, [messages.reason]),
  invalidCase('refund-line-count', 'refund', (input) => { input.lines = []; }, [messages.refundLinesRows]),
  invalidCase('refund-line-sku', 'refund', (input) => { input.lines[0].sku = 'bad'; }, [`lines[0].${messages.sku}`]),
  invalidCase('refund-line-amount', 'refund', (input) => { input.lines[1].amountCents = 0; }, [`lines[1].${messages.amountCents}`]),

  invalidCase('invoice-reference', 'invoice', (input) => { input.reference = 'bad'; }, [messages.invoiceReference]),
  invalidCase('invoice-customer-reference', 'invoice', (input) => { input.customerReference = 'bad'; }, [`customerReference must match CUS-000000`]),
  invalidCase('invoice-email', 'invoice', (input) => { input.billingEmail = 1; }, ['billingEmail must be a valid email shape']),
  invalidCase('invoice-due-days', 'invoice', (input) => { input.dueInDays = 366; }, [messages.dueInDays]),
  invalidCase('invoice-line-count', 'invoice', (input) => { input.lines = []; }, [messages.invoiceLinesRows]),
  invalidCase('invoice-line-price', 'invoice', (input) => { input.lines[0].unitPriceCents = 10_000_001; }, [`lines[0].${messages.unitPriceCents}`]),
];
