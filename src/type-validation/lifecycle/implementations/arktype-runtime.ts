import { type } from 'arktype';
import type { LifecycleValidatorFactory } from '../shared';

const referencePattern = /^ORD-[0-9]{6}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const skuPattern = /^SKU-[0-9]{2}$/;

export const createValidator: LifecycleValidatorFactory = () => {
  const lineItem = type({
    '+': 'reject',
    sku: skuPattern,
    quantity: '1 <= number.integer <= 99',
    unitPriceMinor: '0 <= number.integer <= 1000000',
    paid: 'boolean',
  });
  const order = type({
    '+': 'reject',
    reference: referencePattern,
    customer: {
      '+': 'reject',
      email: emailPattern,
      age: '18 <= number.integer <= 120',
    },
    items: lineItem.array().atLeastLength(1).atMostLength(20),
    'coupon?': 'string | null',
    'note?': 'string <= 200',
  });

  return {
    validate(input) {
      const result = order(input);
      return result instanceof type.errors
        ? { accepted: false, errorCount: result.issues.length }
        : { accepted: true, output: result, errorCount: 0 };
    },
  };
};
