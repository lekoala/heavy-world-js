import { Type } from '@sinclair/typebox';
import { TypeCompiler } from '@sinclair/typebox/compiler';
import type { CustomerValidationInput, ProductValidationInput, ValidationBoundary, ValidationResult } from '../types';
import { validateCompiled } from './helpers';
import { validateOrderInput } from './small';

const customerTagSchema = Type.Object({
  code: Type.String({ pattern: '^TAG-[A-Z0-9]{4}$', error: 'code must match TAG-0000' }),
});

const customerSchema = Type.Object({
  reference: Type.String({ pattern: '^CUS-[0-9]{6}$', error: 'reference must match CUS-000000' }),
  displayName: Type.String({ minLength: 2, maxLength: 80, error: 'displayName must contain between 2 and 80 characters' }),
  contactEmail: Type.String({ pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$', error: 'contactEmail must be a valid email shape' }),
  creditLimitCents: Type.Integer({ minimum: 0, maximum: 1_000_000, error: 'creditLimitCents must be an integer from 0 through 1000000' }),
  tags: Type.Array(customerTagSchema, { minItems: 0, maxItems: 5, error: 'tags must contain between 0 and 5 rows' }),
});

const productCategorySchema = Type.Object({
  code: Type.String({ pattern: '^CAT-[A-Z]{3}$', error: 'code must match CAT-AAA' }),
});

const productSchema = Type.Object({
  sku: Type.String({ pattern: '^SKU-[0-9]{6}$', error: 'sku must match SKU-000000' }),
  displayName: Type.String({ minLength: 2, maxLength: 80, error: 'displayName must contain between 2 and 80 characters' }),
  unitPriceCents: Type.Integer({ minimum: 0, maximum: 10_000_000, error: 'unitPriceCents must be an integer from 0 through 10000000' }),
  stockQuantity: Type.Integer({ minimum: 0, maximum: 100_000, error: 'stockQuantity must be an integer from 0 through 100000' }),
  categories: Type.Array(productCategorySchema, { minItems: 1, maxItems: 4, error: 'categories must contain between 1 and 4 rows' }),
});

const compiledCustomer = TypeCompiler.Compile(customerSchema);
const compiledProduct = TypeCompiler.Compile(productSchema);

export function validateCustomerInput(candidate: unknown): ValidationResult<CustomerValidationInput> {
  return validateCompiled<CustomerValidationInput>(compiledCustomer, candidate, { key: 'tags', minimum: 0, maximum: 5 });
}

export function validateProductInput(candidate: unknown): ValidationResult<ProductValidationInput> {
  return validateCompiled<ProductValidationInput>(compiledProduct, candidate, { key: 'categories', minimum: 1, maximum: 4 });
}

export const validators: ValidationBoundary = {
  order: validateOrderInput,
  customer: validateCustomerInput,
  product: validateProductInput,
};
