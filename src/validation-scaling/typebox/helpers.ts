import type { ValidationResult } from '../types';

interface TypeBoxIssue {
  path: string;
  message: string;
  schema?: { error?: unknown };
}

export function issueMessage(issue: TypeBoxIssue): string {
  const custom = typeof issue.schema?.error === 'string' ? issue.schema.error : issue.message;
  const segments = issue.path.split('/').filter(Boolean);
  if (segments.length >= 3) {
    return `${segments[0]}[${segments[1]}].${custom}`;
  }
  return custom;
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

export function validateCompiled<T>(compiled: { Check: (value: unknown) => boolean; Errors: (value: unknown) => Iterable<TypeBoxIssue> }, candidate: unknown, rowCount?: RowCountRule): ValidationResult<T> {
  if (compiled.Check(candidate)) {
    return { value: candidate as T, errors: [] };
  }
  const suppressNestedRows = rowCount ? rowCountInvalid(candidate, rowCount) : false;
  const issues = [...compiled.Errors(candidate)].filter((issue) => {
    if (!rowCount || !suppressNestedRows) {
      return true;
    }
    const segments = issue.path.split('/').filter(Boolean);
    return !(segments[0] === rowCount.key && segments.length >= 2);
  });
  return {
    value: null,
    errors: [...new Set(issues.map(issueMessage))],
  };
}
