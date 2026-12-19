import {
  canonicalHttpPayload,
  nonNegativeIntegerEnv,
  positiveIntegerEnv,
} from '../shared/order-workload';

export const transferItemCount = positiveIntegerEnv('TRANSFER_ITEM_COUNT', 100);
export const transferPort = nonNegativeIntegerEnv('PORT', 0);

export function jsonResponse(payload: unknown): Response {
  return new Response(`${JSON.stringify(payload)}\n`, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
    },
  });
}

export function summaryResponse(): Response {
  return jsonResponse(canonicalHttpPayload(transferItemCount));
}

export function emptyResponse(): Response {
  return jsonResponse({ kind: 'empty-v1' });
}

export function notFoundResponse(): Response {
  return jsonResponse({ error: 'not-found' });
}

type FetchHandler = (request: Request) => Response | Promise<Response>;

export function serveFetch(fetch: FetchHandler): void {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: transferPort,
    fetch,
  });
  process.stdout.write(`listening ${server.port}\n`);
}
