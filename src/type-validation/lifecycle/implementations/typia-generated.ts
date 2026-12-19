import typia, { tags } from 'typia';
import type { LifecycleValidatorFactory } from '../shared';

interface TypiaOrderCustomer {
  email: string & tags.Pattern<'^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'>;
  age: number & tags.Type<'int32'> & tags.Minimum<18> & tags.Maximum<120>;
}

interface TypiaOrderLineItem {
  sku: string & tags.Pattern<'^SKU-[0-9]{2}$'>;
  quantity: number & tags.Type<'int32'> & tags.Minimum<1> & tags.Maximum<99>;
  unitPriceMinor: number & tags.Type<'int32'> & tags.Minimum<0> & tags.Maximum<1000000>;
  paid: boolean;
}

interface TypiaOrderPayload {
  reference: string & tags.Pattern<'^ORD-[0-9]{6}$'>;
  customer: TypiaOrderCustomer;
  items: TypiaOrderLineItem[] & tags.MinItems<1> & tags.MaxItems<20>;
  coupon?: string | null;
  note?: string & tags.MaxLength<200>;
}

const validateOrder = typia.createValidateEquals<TypiaOrderPayload>();

export const createValidator: LifecycleValidatorFactory = () => ({
  validate(input) {
    const result = validateOrder(input);
    return result.success
      ? { accepted: true, output: result.data, errorCount: 0 }
      : { accepted: false, errorCount: result.errors.length };
  },
});
