import * as v from 'valibot';
import type { ValidationResult } from '../types';

function pathKey(entry: unknown): unknown {
  return entry && typeof entry === 'object' && 'key' in entry ? (entry as { key?: unknown }).key : entry;
}

export function issueMessage(issue: { message: string; path?: readonly unknown[] | undefined }): string {
  const keys = (issue.path ?? []).map(pathKey);
  if (typeof keys[0] === 'string' && typeof keys[1] === 'number' && typeof keys[2] === 'string') {
    return `${keys[0]}[${keys[1]}].${issue.message}`;
  }
  return issue.message;
}

export interface RowCountRule {
  key: string;
  minimum: number;
  maximum: number;
}

function rowCountInvalid(candidate: unknown, rule: RowCountRule): boolean {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return false;
  }
  const value = (candidate as Record<string, unknown>)[rule.key];
  return !Array.isArray(value) || value.length < rule.minimum || value.length > rule.maximum;
}

export function validateSchema<T>(schema: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>, candidate: unknown, rowCount?: RowCountRule): ValidationResult<T> {
  const result = v.safeParse(schema, candidate);
  if (!result.success) {
    const suppressNestedRows = rowCount ? rowCountInvalid(candidate, rowCount) : false;
    const issues = result.issues.filter((issue) => {
      if (!rowCount || !suppressNestedRows) {
        return true;
      }
      const keys = (issue.path ?? []).map(pathKey);
      return !(keys[0] === rowCount.key && keys.length >= 2);
    });
    return { value: null, errors: [...new Set(issues.map(issueMessage))] };
  }
  return { value: result.output as T, errors: [] };
}

export function stringPattern(pattern: RegExp, message: string) {
  return v.pipe(v.string(message), v.regex(pattern, message));
}

export function stringLength(minimum: number, maximum: number, message: string) {
  return v.pipe(
    v.string(message),
    v.check((value) => value.length >= minimum && value.length <= maximum, message),
  );
}

export function integerRange(minimum: number, maximum: number, message: string) {
  return v.pipe(
    v.number(message),
    v.check((value) => Number.isSafeInteger(value) && value >= minimum && value <= maximum, message),
  );
}

export function rowArray(itemSchema: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>, minimum: number, maximum: number, message: string) {
  return v.pipe(
    v.array(itemSchema, message),
    v.check((rows) => rows.length >= minimum && rows.length <= maximum, message),
  );
}
