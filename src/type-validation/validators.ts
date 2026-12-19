import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { type } from 'arktype';
import * as v from 'valibot';
import * as z from 'zod';
import type { OrderPayload } from './contract';

export interface NormalizedValidationError {
  path: string;
  code: string | null;
  message: string;
  children?: { code: string | null; message: string }[] | undefined;
}

export interface ValidationRun {
  accepted: boolean;
  output?: unknown;
  errors: NormalizedValidationError[];
  errorCount: number;
}

export interface ValidatorImplementation {
  id: string;
  library: string;
  version: string;
  role: 'unsafe-control' | 'runtime-validator';
  strategy: string;
  declaredBehavior: string[];
  validate(input: unknown): ValidationRun;
}

const referencePattern = /^ORD-[0-9]{6}$/;
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const skuPattern = /^SKU-[0-9]{2}$/;

function joinPath(parts: readonly (string | number)[]): string {
  if (parts.length === 0) {
    return '$';
  }
  return `$${parts.map((part) => (typeof part === 'number' ? `[${part}]` : `.${part}`)).join('')}`;
}

function typeBoxPath(path: string): string {
  if (path === '') {
    return '$';
  }
  return joinPath(path.split('/').filter((part) => part.length > 0).map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~')));
}

const typeBoxLineItem = Type.Object(
  {
    sku: Type.String({ pattern: skuPattern.source }),
    quantity: Type.Integer({ minimum: 1, maximum: 99 }),
    unitPriceMinor: Type.Integer({ minimum: 0, maximum: 1_000_000 }),
    paid: Type.Boolean(),
  },
  { additionalProperties: false },
);

const typeBoxOrder = Type.Object(
  {
    reference: Type.String({ pattern: referencePattern.source }),
    customer: Type.Object(
      {
        email: Type.String({ pattern: emailPattern.source }),
        age: Type.Integer({ minimum: 18, maximum: 120 }),
      },
      { additionalProperties: false },
    ),
    items: Type.Array(typeBoxLineItem, { minItems: 1, maxItems: 20 }),
    coupon: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    note: Type.Optional(Type.String({ maxLength: 200 })),
  },
  { additionalProperties: false },
);

function validateTypeBox(input: unknown): ValidationRun {
  const accepted = Value.Check(typeBoxOrder, input);
  if (accepted) {
    return { accepted: true, output: input, errors: [], errorCount: 0 };
  }
  const allErrors = [...Value.Errors(typeBoxOrder, input)];
  const errors = allErrors.slice(0, 8).map((error) => ({
    path: typeBoxPath(error.path),
    code: `typebox-type-${error.type}`,
    message: error.message,
  }));
  return { accepted: false, errors, errorCount: allErrors.length };
}

const zodLineItem = z.strictObject({
  sku: z.string().regex(skuPattern),
  quantity: z.number().int().min(1).max(99),
  unitPriceMinor: z.number().int().min(0).max(1_000_000),
  paid: z.boolean(),
});

const zodOrder = z.strictObject({
  reference: z.string().regex(referencePattern),
  customer: z.strictObject({
    email: z.string().regex(emailPattern),
    age: z.number().int().min(18).max(120),
  }),
  items: z.array(zodLineItem).min(1).max(20),
  coupon: z.exactOptional(z.union([z.string(), z.null()])),
  note: z.exactOptional(z.string().max(200)),
});

function validateZod(input: unknown): ValidationRun {
  const result = zodOrder.safeParse(input);
  if (result.success) {
    return { accepted: true, output: result.data, errors: [], errorCount: 0 };
  }
  const allErrors = result.error.issues;
  const errors = allErrors.slice(0, 8).map((issue) => ({
    path: joinPath(issue.path.filter((part): part is string | number => typeof part === 'string' || typeof part === 'number')),
    code: issue.code,
    message: issue.message,
    children: 'errors' in issue && Array.isArray(issue.errors)
      ? issue.errors.flat().slice(0, 4).map((child) => ({ code: child.code ?? null, message: child.message }))
      : undefined,
  }));
  return { accepted: false, errors, errorCount: allErrors.length };
}

const valibotLineItem = v.strictObject({
  sku: v.pipe(v.string(), v.regex(skuPattern)),
  quantity: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(99)),
  unitPriceMinor: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(1_000_000)),
  paid: v.boolean(),
});

const valibotOrder = v.strictObject({
  reference: v.pipe(v.string(), v.regex(referencePattern)),
  customer: v.strictObject({
    email: v.pipe(v.string(), v.regex(emailPattern)),
    age: v.pipe(v.number(), v.integer(), v.minValue(18), v.maxValue(120)),
  }),
  items: v.pipe(v.array(valibotLineItem), v.minLength(1), v.maxLength(20)),
  coupon: v.exactOptional(v.union([v.string(), v.null()])),
  note: v.exactOptional(v.pipe(v.string(), v.maxLength(200))),
});

function validateValibot(input: unknown): ValidationRun {
  const result = v.safeParse(valibotOrder, input);
  if (result.success) {
    return { accepted: true, output: result.output, errors: [], errorCount: 0 };
  }
  const allErrors = result.issues ?? [];
  const errors = allErrors.slice(0, 8).map((issue) => ({
    path: joinPath((issue.path ?? []).map((part) => part.key).filter((part): part is string | number => typeof part === 'string' || typeof part === 'number')),
    code: issue.type,
    message: issue.message,
    children: issue.issues?.slice(0, 4).map((child) => ({ code: child.type ?? null, message: child.message })),
  }));
  return { accepted: false, errors, errorCount: allErrors.length };
}

const arkLineItem = type({
  '+': 'reject',
  sku: skuPattern,
  quantity: '1 <= number.integer <= 99',
  unitPriceMinor: '0 <= number.integer <= 1000000',
  paid: 'boolean',
});

const arkOrder = type({
  '+': 'reject',
  reference: referencePattern,
  customer: {
    '+': 'reject',
    email: emailPattern,
    age: '18 <= number.integer <= 120',
  },
  items: arkLineItem.array().atLeastLength(1).atMostLength(20),
  'coupon?': 'string | null',
  'note?': 'string <= 200',
});

function validateArkType(input: unknown): ValidationRun {
  const result = arkOrder(input);
  if (!(result instanceof type.errors)) {
    return { accepted: true, output: result, errors: [], errorCount: 0 };
  }
  const allErrors = result.issues;
  const errors = allErrors.slice(0, 8).map((issue) => ({
    path: joinPath(issue.path.map(String)),
    code: issue.code,
    message: issue.message,
  }));
  return { accepted: false, errors, errorCount: allErrors.length };
}

function validateTypeScriptControl(input: unknown): ValidationRun {
  const staticallyTypedOrder = input as OrderPayload;
  return {
    accepted: true,
    output: staticallyTypedOrder,
    errors: [],
    errorCount: 0,
  };
}

export const validators: ValidatorImplementation[] = [
  {
    id: 'typescript-control',
    library: 'typescript-annotations-only',
    version: 'no-runtime-library',
    role: 'unsafe-control',
    strategy: 'casts unknown input to the static OrderPayload type and performs no runtime validation',
    declaredBehavior: [
      'deliberately unsafe negative control',
      'accepts every runtime shape',
      'returns the original object reference',
    ],
    validate: validateTypeScriptControl,
  },
  {
    id: 'typebox-value-check',
    library: '@sinclair/typebox',
    version: '0.34.52',
    role: 'runtime-validator',
    strategy: 'JSON Schema object schemas with additionalProperties:false, checked through Value.Check without conversion or compilation',
    declaredBehavior: [
      'configured to reject undeclared properties',
      'no coercion, transformation or default application',
      'returns the original input reference because Value.Check only checks',
      'Type.Optional approximates the exact optional-key target',
    ],
    validate: validateTypeBox,
  },
  {
    id: 'zod-strict-exact-optional',
    library: 'zod',
    version: '4.6.7',
    role: 'runtime-validator',
    strategy: 'strictObject schemas, exactOptional optional keys and safeParse',
    declaredBehavior: [
      'configured to reject undeclared properties',
      'no coercion, transformation or default application',
      'exactOptional rejects a present undefined optional key',
      'successful output is a parsed copy at the measured object levels rather than the original object graph',
    ],
    validate: validateZod,
  },
  {
    id: 'valibot-strict-exact-optional',
    library: 'valibot',
    version: '1.5.0',
    role: 'runtime-validator',
    strategy: 'strictObject schemas, exactOptional optional keys and safeParse',
    declaredBehavior: [
      'configured to reject undeclared properties',
      'no coercion, transformation or default application',
      'exactOptional rejects a present undefined optional key',
      'successful output is a parsed copy at the measured object levels rather than the original object graph',
    ],
    validate: validateValibot,
  },
  {
    id: 'arktype-reject-undeclared',
    library: 'arktype',
    version: '3.0.6',
    role: 'runtime-validator',
    strategy: 'object definitions with per-object undeclared-key rejection and exact optional keys',
    declaredBehavior: [
      'configured to reject undeclared properties',
      'no coercion, transformation or default application',
      'exact optional keys reject a present undefined value',
      'successful output preserves original references at the measured object levels for this non-transforming schema',
    ],
    validate: validateArkType,
  },
];
