import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { LifecycleValidatorFactory } from '../shared';

export function createTypeBoxOrderSchema() {
  const lineItem = Type.Object(
    {
      sku: Type.String({ pattern: '^SKU-[0-9]{2}$' }),
      quantity: Type.Integer({ minimum: 1, maximum: 99 }),
      unitPriceMinor: Type.Integer({ minimum: 0, maximum: 1_000_000 }),
      paid: Type.Boolean(),
    },
    { additionalProperties: false },
  );

  return Type.Object(
    {
      reference: Type.String({ pattern: '^ORD-[0-9]{6}$' }),
      customer: Type.Object(
        {
          email: Type.String({ pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' }),
          age: Type.Integer({ minimum: 18, maximum: 120 }),
        },
        { additionalProperties: false },
      ),
      items: Type.Array(lineItem, { minItems: 1, maxItems: 20 }),
      coupon: Type.Optional(Type.Union([Type.String(), Type.Null()])),
      note: Type.Optional(Type.String({ maxLength: 200 })),
    },
    { additionalProperties: false },
  );
}

export const createValidator: LifecycleValidatorFactory = () => {
  const schema = createTypeBoxOrderSchema();
  return {
    validate(input) {
      const accepted = Value.Check(schema, input);
      if (accepted) {
        return { accepted: true, output: input, errorCount: 0 };
      }
      return {
        accepted: false,
        errorCount: [...Value.Errors(schema, input)].length,
      };
    },
  };
};
