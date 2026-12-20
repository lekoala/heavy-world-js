import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const tempRoot = mkdtempSync(join(tmpdir(), 'decision-workload-contract-'));
const dbPath = join(tempRoot, 'contract.sqlite');
let serverProcess;

const variants = {
  native: {
    serverCommand: 'bun',
    serverArgs: ['src/decision-workload/native/server.ts'],
    rollbackCommand: 'bun',
    rollbackArgs: ['scripts/assert-order-transaction.ts'],
  },
  hono: {
    serverCommand: 'bun',
    serverArgs: ['src/decision-workload/hono/server.ts'],
    rollbackCommand: 'bun',
    rollbackArgs: ['scripts/assert-order-transaction.ts'],
  },
  elysia: {
    serverCommand: 'bun',
    serverArgs: ['src/decision-workload/elysia/server.ts'],
    rollbackCommand: 'bun',
    rollbackArgs: ['scripts/assert-order-transaction.ts'],
  },
  'itty-routing': {
    serverCommand: 'bun',
    serverArgs: ['src/decision-workload/itty-routing/server.ts'],
    rollbackCommand: 'bun',
    rollbackArgs: ['scripts/assert-order-transaction.ts'],
  },
  'typebox-validation': {
    serverCommand: 'bun',
    serverArgs: ['src/decision-workload/typebox-validation/server.ts'],
    rollbackCommand: 'bun',
    rollbackArgs: ['scripts/assert-order-transaction.ts'],
  },
  'kita-rendering': {
    serverCommand: 'bun',
    serverArgs: ['src/decision-workload/kita-rendering/server.ts'],
    rollbackCommand: 'bun',
    rollbackArgs: ['scripts/assert-order-transaction.ts'],
  },
  'drizzle-persistence': {
    serverCommand: 'bun',
    serverArgs: ['src/decision-workload/drizzle-persistence/server.ts'],
    rollbackCommand: 'bun',
    rollbackArgs: ['scripts/assert-order-transaction.ts', '--store=drizzle'],
  },
};

const variantArg = process.argv.find((argument) => argument.startsWith('--variant='));
const variantName = variantArg ? variantArg.slice('--variant='.length) : 'native';
const variant = variants[variantName];
if (!variant) {
  throw new Error(`unknown decision workload variant: ${variantName}`);
}

function waitForServer(child) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`server did not become ready: ${output}`)), 10000);
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const line = output.split(/\r?\n/).find((entry) => entry.includes('"ready":true'));
      if (line) {
        clearTimeout(timer);
        resolve(JSON.parse(line));
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited early with code ${code}: ${output}`));
    });
    child.once('error', reject);
  });
}

class Client {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
    this.csrf = '';
  }

  async login(username, password) {
    const response = await fetch(`${this.baseUrl}/login`, {
      method: 'POST',
      redirect: 'manual',
      body: new URLSearchParams({ username, password }),
    });
    assert.equal(response.status, 303);
    const setCookie = response.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.doesNotMatch(setCookie, /Secure/);
    this.cookie = setCookie.split(';')[0];
    assert.match(this.cookie, /^dw_session=/);
    const form = await this.get('/orders/new');
    assert.equal(form.status, 200);
    const html = await form.text();
    const match = /name="csrf" value="([^"]+)"/.exec(html);
    assert.ok(match, 'csrf token should be present in the order form');
    this.csrf = match[1];
  }

  request(path, options = {}) {
    return fetch(`${this.baseUrl}${path}`, {
      redirect: 'manual',
      ...options,
      headers: {
        cookie: this.cookie,
        ...(options.body instanceof URLSearchParams ? {} : { 'x-csrf-token': this.csrf }),
        ...(options.headers ?? {}),
      },
    });
  }

  get(path) {
    return this.request(path);
  }

  postForm(path, fields) {
    return this.request(path, { method: 'POST', body: new URLSearchParams(fields) });
  }

  postJson(path, value) {
    return this.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(value),
    });
  }
}

function htmlValidationErrors(html) {
  return [...html.matchAll(/<li>([^<]+)<\/li>/g)].map((match) => match[1]);
}

function orderFields(reference, overrides = {}) {
  return {
    reference,
    customerName: 'Ada Lovelace',
    customerEmail: 'ada@example.com',
    itemsText: 'SKU-000001, 2, 1299',
    csrf: '',
    ...overrides,
  };
}

async function runCommand(command, args) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });
  const exitCode = await new Promise((resolve) => child.once('exit', resolve));
  assert.equal(exitCode, 0, output);
}

async function expectOrderTransactionRollback() {
  await runCommand(variant.rollbackCommand, [...variant.rollbackArgs, join(tempRoot, 'rollback.sqlite')]);
}

async function main() {
  serverProcess = spawn(variant.serverCommand, [...variant.serverArgs], {
    cwd: root,
    env: { ...process.env, DECISION_WORKLOAD_PORT: '0', DECISION_WORKLOAD_DB: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const ready = await waitForServer(serverProcess);
  const baseUrl = `http://127.0.0.1:${ready.port}`;

  const anonymous = await fetch(`${baseUrl}/orders`, { redirect: 'manual' });
  assert.equal(anonymous.status, 303);
  assert.equal(anonymous.headers.get('location'), '/login');

  const forgedSession = await fetch(`${baseUrl}/orders`, {
    redirect: 'manual',
    headers: { cookie: 'dw_session=not-a-real-session' },
  });
  assert.equal(forgedSession.status, 303);
  assert.equal(forgedSession.headers.get('location'), '/login');

  const failedLogin = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({ username: 'agent', password: 'wrong' }),
  });
  assert.equal(failedLogin.status, 401);

  const agent = new Client(baseUrl);
  await agent.login('agent', 'agent-password');
  const admin = new Client(baseUrl);
  await admin.login('admin', 'admin-password');

  const missingCsrf = await agent.postForm('/orders', orderFields('ORD-000100'));
  assert.equal(missingCsrf.status, 403);

  const alternateCreateMissingCsrf = await agent.postForm('/orders/', orderFields('ORD-000900'));
  assert.ok([403, 404].includes(alternateCreateMissingCsrf.status), `alternate create path returned ${alternateCreateMissingCsrf.status}`);
  const alternateLogoutMissingCsrf = await agent.postForm('/logout/', {});
  assert.ok([403, 404].includes(alternateLogoutMissingCsrf.status), `alternate logout path returned ${alternateLogoutMissingCsrf.status}`);
  const stillAuthenticated = await agent.get('/orders');
  assert.equal(stillAuthenticated.status, 200);

  const invalid = await agent.postForm('/orders', orderFields('bad-reference', {
    customerEmail: 'not-an-email',
    itemsText: 'bad, 0, -1',
    csrf: agent.csrf,
  }));
  assert.equal(invalid.status, 422);
  const invalidHtml = await invalid.text();
  assert.deepEqual(htmlValidationErrors(invalidHtml), [
    'reference must match ORD-000000',
    'customerEmail must be a valid email shape',
    'items[0].sku must match SKU-000000',
    'items[0].quantity must be an integer from 1 through 100',
    'items[0].unitPriceCents must be an integer from 0 through 10000000',
  ]);
  assert.match(invalidHtml, /<textarea name="itemsText" rows="4" required>bad, 0, -1<\/textarea>/);

  const created = await agent.postForm('/orders', orderFields('ORD-000101', { csrf: agent.csrf }));
  assert.equal(created.status, 303);
  const agentOrderPath = created.headers.get('location');
  assert.match(agentOrderPath, /^\/orders\/\d+$/);
  const agentDetail = await agent.get(agentOrderPath);
  assert.equal(agentDetail.status, 200);
  assert.match(await agentDetail.text(), /ORD-000101/);

  const duplicate = await agent.postForm('/orders', orderFields('ORD-000101', { csrf: agent.csrf }));
  assert.equal(duplicate.status, 422);

  const adminCreated = await admin.postForm('/orders', orderFields('ORD-000200', {
    customerName: 'Grace Hopper',
    customerEmail: 'grace@example.com',
    itemsText: 'SKU-000002, 1, 9900',
    csrf: admin.csrf,
  }));
  assert.equal(adminCreated.status, 303);
  const adminOrderPath = adminCreated.headers.get('location');

  const forbiddenDetail = await agent.get(adminOrderPath);
  assert.equal(forbiddenDetail.status, 403);
  const agentExportResponse = await agent.get('/orders/export.json');
  const agentExport = await agentExportResponse.json();
  assert.deepEqual(agentExport.orders.map((order) => order.reference), ['ORD-000101']);
  assert.deepEqual(agentExport.orders[0].items, [{ sku: 'SKU-000001', quantity: 2, unitPriceCents: 1299 }]);
  const adminExportResponse = await admin.get('/orders/export.json');
  const adminExport = await adminExportResponse.json();
  assert.deepEqual(adminExport.orders.map((order) => order.reference), ['ORD-000200', 'ORD-000101']);

  const exportBeforeBulkResponse = await agent.get('/orders/export.json');
  const exportBeforeBulk = await exportBeforeBulkResponse.json();
  for (let referenceNumber = 500; referenceNumber <= 600; referenceNumber += 1) {
    const reference = `ORD-${String(referenceNumber).padStart(6, '0')}`;
    const response = await agent.postJson('/orders', {
      reference,
      customerName: 'Bulk Export',
      customerEmail: 'bulk@example.com',
      items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 100 }],
    });
    assert.equal(response.status, 201, `${reference} should be created`);
  }
  const completeExportResponse = await agent.get('/orders/export.json');
  const completeExport = await completeExportResponse.json();
  assert.equal(completeExport.orders.length, exportBeforeBulk.orders.length + 101);
  assert.equal(completeExport.orders.some((order) => order.reference === 'ORD-000101'), true);
  assert.equal(completeExport.orders.some((order) => order.reference === 'ORD-000500'), true);
  assert.equal(completeExport.orders.some((order) => order.reference === 'ORD-000600'), true);

  const jsonBoundary = await agent.postJson('/orders', {
    reference: '  ORD-000300  ',
    customerName: '  Json Boundary  ',
    customerEmail: '  json@example.com  ',
    unknownTopLevel: 'must-not-be-retained',
    items: [{ sku: '  SKU-000003  ', quantity: '2', unitPriceCents: 1200, unknownItemField: true }],
  });
  if (jsonBoundary.status !== 201) {
    assert.fail(`json boundary creation failed with ${jsonBoundary.status}: ${await jsonBoundary.text()}`);
  }
  const jsonBoundaryBody = await jsonBoundary.json();
  assert.equal(jsonBoundaryBody.order.reference, 'ORD-000300');
  assert.equal(jsonBoundaryBody.order.customerName, 'Json Boundary');
  assert.equal(jsonBoundaryBody.order.customerEmail, 'json@example.com');
  assert.deepEqual(jsonBoundaryBody.order.items, [{ sku: 'SKU-000003', quantity: 2, unitPriceCents: 1200 }]);
  assert.equal(Object.hasOwn(jsonBoundaryBody.order, 'unknownTopLevel'), false);
  assert.equal(Object.hasOwn(jsonBoundaryBody.order.items[0], 'unknownItemField'), false);

  const multilineName = await agent.postJson('/orders', {
    reference: 'ORD-000302',
    customerName: 'Ada\nLovelace',
    customerEmail: 'multiline@example.com',
    items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 100 }],
  });
  assert.equal(multilineName.status, 201);
  assert.equal((await multilineName.json()).order.customerName, 'Ada\nLovelace');

  const unsafeCustomerName = '<script>alert(1)</script>';
  const unsafeCustomer = await agent.postJson('/orders', {
    reference: 'ORD-000303',
    customerName: unsafeCustomerName,
    customerEmail: 'unsafe@example.com',
    items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 100 }],
  });
  assert.equal(unsafeCustomer.status, 201);
  const unsafeCustomerBody = await unsafeCustomer.json();
  const unsafeDetail = await agent.get(`/orders/${unsafeCustomerBody.order.id}`);
  const unsafeDetailHtml = await unsafeDetail.text();
  assert.equal(unsafeDetailHtml.includes(unsafeCustomerName), false);
  assert.match(unsafeDetailHtml, /&(lt|#60);script&(gt|#62);/);

  const attributePayload = '"><script>alert(2)</script>';
  const attributeSearch = await agent.get(`/orders?q=${encodeURIComponent(attributePayload)}`);
  const attributeSearchHtml = await attributeSearch.text();
  assert.equal(attributeSearchHtml.includes('"><script>'), false);
  assert.equal(attributeSearchHtml.includes('<script>alert(2)</script>'), false);

  const entityPayload = 'a&amp;b';
  const entitySearch = await agent.get(`/orders?q=${encodeURIComponent(entityPayload)}`);
  const entitySearchHtml = await entitySearch.text();
  assert.match(entitySearchHtml, /value="a&amp;amp;b"/);

  const invalidJson = await agent.postJson('/orders', {
    reference: 'ORD-000399',
    customerName: 'Invalid Json',
    customerEmail: 'invalid-json@example.com',
    items: [{ sku: 'SKU-000001', quantity: 1.5, unitPriceCents: null }],
  });
  assert.equal(invalidJson.status, 422);
  const invalidJsonBody = await invalidJson.json();
  assert.deepEqual(invalidJsonBody.errors, [
    'items[0].quantity must be an integer from 1 through 100',
    'items[0].unitPriceCents must be an integer from 0 through 10000000',
  ]);

  const malformedJson = await fetch(`${baseUrl}/orders`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: agent.cookie, 'content-type': 'application/json', 'x-csrf-token': agent.csrf },
    body: '{"reference":',
  });
  assert.equal(malformedJson.status, 400);
  const malformedJsonBody = await malformedJson.json();
  assert.ok(Array.isArray(malformedJsonBody.errors));

  const unsafeIntegerJson = await agent.postJson('/orders', {
    reference: 'ORD-000398',
    customerName: 'Unsafe Integer',
    customerEmail: 'unsafe@example.com',
    items: [{ sku: 'SKU-000001', quantity: '9007199254740993', unitPriceCents: 100 }],
  });
  assert.equal(unsafeIntegerJson.status, 422);
  assert.deepEqual((await unsafeIntegerJson.json()).errors, [
    'items[0].quantity must be an integer from 1 through 100',
  ]);

  const booleanNumberJson = await agent.postJson('/orders', {
    reference: 'ORD-000396',
    customerName: 'Boolean Number',
    customerEmail: 'boolean@example.com',
    items: [{ sku: 'SKU-000001', quantity: true, unitPriceCents: 100 }],
  });
  assert.equal(booleanNumberJson.status, 422);
  assert.deepEqual((await booleanNumberJson.json()).errors, [
    'items[0].quantity must be an integer from 1 through 100',
  ]);

  const oversizedItems = [
    { sku: 'bad', quantity: 0, unitPriceCents: -1 },
    ...Array.from({ length: 5 }, () => ({ sku: 'SKU-000001', quantity: 1, unitPriceCents: 100 })),
  ];
  const canonicalValidationCases = [
    {
      body: {},
      errors: [
        'reference must match ORD-000000',
        'customerName must contain between 2 and 80 characters',
        'customerEmail must be a valid email shape',
        'items must contain between 1 and 5 rows',
      ],
    },
    {
      body: {
        reference: 'ORD-000395',
        customerName: 'String Items',
        customerEmail: 'string-items@example.com',
        items: 'bad',
      },
      errors: ['items must contain between 1 and 5 rows'],
    },
    {
      body: {
        reference: 'ORD-000393',
        customerName: 'Oversized Items',
        customerEmail: 'oversized@example.com',
        items: oversizedItems,
      },
      errors: ['items must contain between 1 and 5 rows'],
    },
    {
      body: {
        reference: 'ORD-000394',
        customerName: 'Null Item',
        customerEmail: 'null-item@example.com',
        items: [null],
      },
      errors: [
        'items[0].sku must match SKU-000000',
        'items[0].quantity must be an integer from 1 through 100',
        'items[0].unitPriceCents must be an integer from 0 through 10000000',
      ],
    },
    {
      body: {
        reference: 12,
        customerName: null,
        customerEmail: false,
        items: [{ sku: 1, quantity: true, unitPriceCents: {} }],
      },
      errors: [
        'reference must match ORD-000000',
        'customerName must contain between 2 and 80 characters',
        'customerEmail must be a valid email shape',
        'items[0].sku must match SKU-000000',
        'items[0].quantity must be an integer from 1 through 100',
        'items[0].unitPriceCents must be an integer from 0 through 10000000',
      ],
    },
  ];
  for (const testCase of canonicalValidationCases) {
    const response = await agent.postJson('/orders', testCase.body);
    assert.equal(response.status, 422);
    assert.deepEqual((await response.json()).errors, testCase.errors);
  }

  const jsonWithoutCsrf = await fetch(`${baseUrl}/orders`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: agent.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      csrf: agent.csrf,
      reference: 'ORD-000397',
      customerName: 'No Csrf',
      customerEmail: 'no-csrf@example.com',
      items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 100 }],
    }),
  });
  assert.equal(jsonWithoutCsrf.status, 403);
  assert.match(jsonWithoutCsrf.headers.get('content-type') ?? '', /application\/json/);

  const formBoundary = await agent.postForm('/orders', orderFields('  ORD-000301  ', {
    customerName: '  Form Boundary  ',
    customerEmail: '  form@example.com  ',
    itemsText: '  SKU-000004  , 1, 499',
    csrf: agent.csrf,
    unknownFormField: 'must-not-be-retained',
  }));
  assert.equal(formBoundary.status, 303);
  const boundaryExportResponse = await agent.get('/orders/export.json');
  const boundaryExport = await boundaryExportResponse.json();
  const boundaryOrder = boundaryExport.orders.find((order) => order.reference === 'ORD-000301');
  assert.ok(boundaryOrder, 'trimmed form order should exist');
  assert.equal(boundaryOrder.customerName, 'Form Boundary');
  assert.equal(boundaryOrder.customerEmail, 'form@example.com');
  assert.deepEqual(boundaryOrder.items, [{ sku: 'SKU-000004', quantity: 1, unitPriceCents: 499 }]);
  assert.equal(Object.hasOwn(boundaryOrder, 'unknownFormField'), false);
  assert.equal(boundaryExport.orders.some((order) => order.reference === 'ORD-000399'), false);
  assert.equal(boundaryExport.orders.some((order) => order.reference === 'ORD-000398'), false);
  assert.equal(boundaryExport.orders.some((order) => order.reference === 'ORD-000397'), false);
  assert.equal(boundaryExport.orders.some((order) => order.reference === 'ORD-000396'), false);
  assert.equal(boundaryExport.orders.some((order) => order.reference === 'bad-reference'), false);

  const logoutWithoutCsrf = await agent.postForm('/logout', {});
  assert.equal(logoutWithoutCsrf.status, 403);

  const alternateTransitionMissingCsrf = await agent.postForm(`${agentOrderPath}/transition/`, { action: 'submit' });
  assert.ok([403, 404].includes(alternateTransitionMissingCsrf.status), `alternate transition path returned ${alternateTransitionMissingCsrf.status}`);
  const submit = await agent.postForm(`${agentOrderPath}/transition`, { csrf: agent.csrf, action: 'submit' });
  assert.equal(submit.status, 303);
  const confirmAsAgent = await agent.postForm(`${agentOrderPath}/transition`, { csrf: agent.csrf, action: 'confirm' });
  assert.equal(confirmAsAgent.status, 403);
  const confirmAsAdmin = await admin.postForm(`${agentOrderPath}/transition`, { csrf: admin.csrf, action: 'confirm' });
  assert.equal(confirmAsAdmin.status, 303);

  const filtered = await admin.get('/orders?status=confirmed&q=Ada');
  assert.equal(filtered.status, 200);
  const filteredHtml = await filtered.text();
  assert.match(filteredHtml, /ORD-000101/);
  assert.doesNotMatch(filteredHtml, /ORD-000200/);

  const exportCountBeforeChunkedSeed = boundaryExport.orders.length;
  await runCommand('bun', ['scripts/provision-decision-workload-db.ts', dbPath, '501']);
  const chunkedExportResponse = await agent.get('/orders/export.json');
  assert.equal(chunkedExportResponse.status, 200);
  const chunkedExport = await chunkedExportResponse.json();
  assert.equal(chunkedExport.orders.length, exportCountBeforeChunkedSeed + 501);
  assert.equal(chunkedExport.orders.some((order) => order.reference === 'ORD-100000'), true);
  assert.equal(chunkedExport.orders.some((order) => order.reference === 'ORD-100500'), true);

  await expectOrderTransactionRollback();
  console.log(`decision workload contract passed for variant ${variantName}`);
}

try {
  await main();
} finally {
  serverProcess?.kill('SIGTERM');
  rmSync(tempRoot, { recursive: true, force: true });
}
