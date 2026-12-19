import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  canonicalHttpPayload,
  nonNegativeIntegerEnv,
  positiveIntegerEnv,
  serializedInputFixture,
  summarizeSerializedItemsGuarded,
  summarizeSerializedItemsNormalized,
} from '../shared/order-workload';

const host = '127.0.0.1';
const port = nonNegativeIntegerEnv('PORT', 0);
const itemCount = positiveIntegerEnv('AOT_ITEM_COUNT', 1_000);
let serializedInput: string | null = null;

function dynamicInput(): string {
  if (serializedInput === null) {
    serializedInput = serializedInputFixture(itemCount, process.env.AOT_CORRUPT_INPUT === '1');
  }
  return serializedInput;
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  const body = `${JSON.stringify(payload)}\n`;
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  response.end(body);
}

function handleRequest(request: IncomingMessage, response: ServerResponse): void {
  if (request.method !== 'GET') {
    sendJson(response, 405, { error: 'method-not-allowed' });
    return;
  }

  const url = new URL(request.url ?? '/', `http://${host}`);
  if (url.pathname === '/summary') {
    sendJson(response, 200, canonicalHttpPayload(itemCount));
    return;
  }
  if (url.pathname === '/summary-dynamic') {
    sendJson(response, 200, {
      kind: 'http-dynamic-summary-v1',
      itemCount,
      result: summarizeSerializedItemsGuarded(dynamicInput()),
    });
    return;
  }
  if (url.pathname === '/summary-normalized') {
    sendJson(response, 200, {
      kind: 'http-normalized-summary-v1',
      itemCount,
      result: summarizeSerializedItemsNormalized(dynamicInput()),
    });
    return;
  }
  if (url.pathname === '/empty') {
    sendJson(response, 200, { kind: 'empty-v1' });
    return;
  }

  sendJson(response, 404, { error: 'not-found' });
}

const server = createServer(handleRequest);
server.listen(port, host, () => {
  const address = server.address();
  if (address !== null && typeof address === 'object') {
    process.stdout.write(`listening ${address.port}\n`);
  }
});

process.on('SIGTERM', () => {
  server.close();
});
