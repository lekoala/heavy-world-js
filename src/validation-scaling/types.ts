export interface ValidationResult<T = unknown> {
  value: T | null;
  errors: string[];
}

export interface OrderItemInput {
  sku: string;
  quantity: number;
  unitPriceCents: number;
}

export interface OrderValidationInput {
  reference: string;
  customerName: string;
  customerEmail: string;
  items: OrderItemInput[];
}

export interface CustomerTagInput {
  code: string;
}

export interface CustomerValidationInput {
  reference: string;
  displayName: string;
  contactEmail: string;
  creditLimitCents: number;
  tags: CustomerTagInput[];
}

export interface ProductCategoryInput {
  code: string;
}

export interface ProductValidationInput {
  sku: string;
  displayName: string;
  unitPriceCents: number;
  stockQuantity: number;
  categories: ProductCategoryInput[];
}

export interface ShipmentPackageInput {
  label: string;
  weightGrams: number;
}

export interface ShipmentValidationInput {
  reference: string;
  orderReference: string;
  carrierName: string;
  packages: ShipmentPackageInput[];
}

export interface RefundLineInput {
  sku: string;
  quantity: number;
  amountCents: number;
}

export interface RefundValidationInput {
  reference: string;
  orderReference: string;
  reason: string;
  lines: RefundLineInput[];
}

export interface InvoiceLineInput {
  sku: string;
  quantity: number;
  unitPriceCents: number;
}

export interface InvoiceValidationInput {
  reference: string;
  customerReference: string;
  billingEmail: string;
  dueInDays: number;
  lines: InvoiceLineInput[];
}

export interface ValidationBoundary {
  order?: (candidate: unknown) => ValidationResult<OrderValidationInput>;
  customer?: (candidate: unknown) => ValidationResult<CustomerValidationInput>;
  product?: (candidate: unknown) => ValidationResult<ProductValidationInput>;
  shipment?: (candidate: unknown) => ValidationResult<ShipmentValidationInput>;
  refund?: (candidate: unknown) => ValidationResult<RefundValidationInput>;
  invoice?: (candidate: unknown) => ValidationResult<InvoiceValidationInput>;
}

export type ValidationFormName = keyof ValidationBoundary;
export type ValidationScaleName = 'small' | 'medium' | 'large';
