import type { StoreError } from './store-error';

export function html(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
  });
}

export function json(value: unknown, status = 200): Response {
  return Response.json(value, { status });
}

export function redirect(location: string, headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 303, headers: { location, ...headers } });
}

export function storeStatus(error: StoreError): number {
  if (error.code === 'not-found') {
    return 404;
  }
  if (error.code === 'forbidden') {
    return 403;
  }
  return 422;
}

export function formString(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}
