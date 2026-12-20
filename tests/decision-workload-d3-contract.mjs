import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const tempRoot = mkdtempSync(join(tmpdir(), 'decision-workload-d3-'));
const dbPath = join(tempRoot, 'contract.sqlite');
let serverProcess;

const variants = {
  native: ['src/decision-workload/native/server.ts'],
  hono: ['src/decision-workload/hono/server.ts'],
  elysia: ['src/decision-workload/elysia/server.ts'],
  'itty-routing': ['src/decision-workload/itty-routing/server.ts'],
  'typebox-validation': ['src/decision-workload/typebox-validation/server.ts'],
  'kita-rendering': ['src/decision-workload/kita-rendering/server.ts'],
  'drizzle-persistence': ['src/decision-workload/drizzle-persistence/server.ts'],
};

const variantName = (process.argv.find((argument) => argument.startsWith('--variant=')) ?? '--variant=native').slice('--variant='.length);
const scenario = (process.argv.find((argument) => argument.startsWith('--scenario=')) ?? '--scenario=smoke').slice('--scenario='.length);
const serverArgs = variants[variantName];
if (!serverArgs) {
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
    child.once('exit', (code) => reject(new Error(`server exited early with code ${code}: ${output}`)));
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
    this.cookie = (response.headers.get('set-cookie') ?? '').split(';')[0];
    const form = await this.get('/orders/new');
    const html = await form.text();
    const match = /name="csrf" value="([^"]+)"/.exec(html);
    assert.ok(match, 'csrf token should be present');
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

  createOrder(reference, overrides = {}) {
    return this.postJson('/orders', {
      reference,
      customerName: 'Ada Lovelace',
      customerEmail: 'ada@example.com',
      items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 100 }],
      ...overrides,
    });
  }
}

async function orderIdFromCreate(response) {
  if (response.status !== 201) {
    assert.fail(`order creation returned ${response.status}: ${await response.text()}`);
  }
  return (await response.json()).order.id;
}

function htmlValidationErrors(html) {
  return [...html.matchAll(/<li>([^<]+)<\/li>/g)].map((match) => match[1]);
}

async function smoke(agent) {
  const id = await orderIdFromCreate(await agent.createOrder('ORD-010001'));
  const detail = await agent.get(`/orders/${id}`);
  assert.equal(detail.status, 200);
  assert.match(await detail.text(), /ORD-010001/);
  const exported = await (await agent.get('/orders/export.json')).json();
  assert.equal(exported.orders.some((order) => order.reference === 'ORD-010001'), true);
}

async function deleteOrderScenario(agent, admin) {
  const draftId = await orderIdFromCreate(await agent.createOrder('ORD-020001'));
  const draftDetail = await agent.get(`/orders/${draftId}`);
  const draftHtml = await draftDetail.text();
  assert.equal(draftHtml.includes(`action="/orders/${draftId}/delete"`), true);
  assert.equal(draftHtml.includes('Delete draft'), true);
  const missingCsrf = await agent.postForm(`/orders/${draftId}/delete`, {});
  assert.equal(missingCsrf.status, 403);
  const nonCanonicalPath = await agent.postForm(`/orders/${draftId}e0/delete`, {});
  assert.notEqual(nonCanonicalPath.status, 303);
  const stillPresent = await agent.get(`/orders/${draftId}`);
  assert.equal(stillPresent.status, 200);

  const deleted = await agent.postForm(`/orders/${draftId}/delete`, { csrf: agent.csrf });
  assert.equal(deleted.status, 303);
  assert.equal(deleted.headers.get('location'), '/orders');
  const missing = await agent.get(`/orders/${draftId}`);
  assert.equal(missing.status, 404);

  const submittedId = await orderIdFromCreate(await agent.createOrder('ORD-020002'));
  const submitted = await agent.postForm(`/orders/${submittedId}/transition`, { csrf: agent.csrf, action: 'submit' });
  assert.equal(submitted.status, 303);
  const invalidDelete = await agent.postForm(`/orders/${submittedId}/delete`, { csrf: agent.csrf });
  assert.equal(invalidDelete.status, 422);
  assert.match(await invalidDelete.text(), /Only a draft order can be deleted/);
  const submittedDetail = await agent.get(`/orders/${submittedId}`);
  assert.equal((await submittedDetail.text()).includes(`/orders/${submittedId}/delete`), false);

  const agentOwnedId = await orderIdFromCreate(await agent.createOrder('ORD-020004'));
  const adminDeleted = await admin.postForm(`/orders/${agentOwnedId}/delete`, { csrf: admin.csrf });
  assert.equal(adminDeleted.status, 303);

  const adminOrderId = await orderIdFromCreate(await admin.createOrder('ORD-020003'));
  const forbidden = await agent.postForm(`/orders/${adminOrderId}/delete`, { csrf: agent.csrf });
  assert.equal(forbidden.status, 403);
  assert.match(await forbidden.text(), /Order belongs to another user/);
}

async function contextualPermissionScenario(agent, admin) {
  const lowValueId = await orderIdFromCreate(await agent.createOrder('ORD-030001', {
    items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 10_000 }],
  }));
  const lowValue = await agent.postForm(`/orders/${lowValueId}/transition`, { csrf: agent.csrf, action: 'submit' });
  assert.equal(lowValue.status, 303);

  const highValueId = await orderIdFromCreate(await agent.createOrder('ORD-030002', {
    items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 10_001 }],
  }));
  const forbidden = await agent.postForm(`/orders/${highValueId}/transition`, { csrf: agent.csrf, action: 'submit' });
  assert.equal(forbidden.status, 403);
  assert.match(await forbidden.text(), /High-value orders require administrator submission/);

  const adminHighValueId = await orderIdFromCreate(await admin.createOrder('ORD-030003', {
    items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 20_000 }],
  }));
  const adminSubmit = await admin.postForm(`/orders/${adminHighValueId}/transition`, { csrf: admin.csrf, action: 'submit' });
  assert.equal(adminSubmit.status, 303);
}

async function optionalCustomerEmailScenario(agent) {
  const validWithoutEmail = await agent.createOrder('ORD-040001', { customerEmail: '' });
  if (validWithoutEmail.status !== 201) {
    assert.fail(`optional-email creation returned ${validWithoutEmail.status}: ${await validWithoutEmail.text()}`);
  }
  assert.equal((await validWithoutEmail.json()).order.customerEmail, '');

  const validWithWhitespaceEmail = await agent.createOrder('ORD-040006', { customerEmail: '   ' });
  if (validWithWhitespaceEmail.status !== 201) {
    assert.fail(`whitespace-email creation returned ${validWithWhitespaceEmail.status}: ${await validWithWhitespaceEmail.text()}`);
  }
  assert.equal((await validWithWhitespaceEmail.json()).order.customerEmail, '');

  const validWithOmittedEmail = await agent.createOrder('ORD-040003', { customerEmail: undefined });
  if (validWithOmittedEmail.status !== 201) {
    assert.fail(`omitted-email creation returned ${validWithOmittedEmail.status}: ${await validWithOmittedEmail.text()}`);
  }
  assert.equal((await validWithOmittedEmail.json()).order.customerEmail, '');

  for (const [reference, customerEmail] of [['ORD-040007', true], ['ORD-040008', null], ['ORD-040009', 1]]) {
    const nonStringEmail = await agent.createOrder(reference, { customerEmail });
    assert.equal(nonStringEmail.status, 422);
    assert.deepEqual((await nonStringEmail.json()).errors, ['customerEmail must be a valid email shape']);
  }

  const invalidEmail = await agent.createOrder('ORD-040002', { customerEmail: 'not-an-email' });
  assert.equal(invalidEmail.status, 422);
  assert.deepEqual((await invalidEmail.json()).errors, ['customerEmail must be a valid email shape']);

  const validForm = await agent.postForm('/orders', {
    reference: 'ORD-040004',
    customerName: 'Ada Lovelace',
    customerEmail: '',
    itemsText: 'SKU-000001, 1, 100',
    csrf: agent.csrf,
  });
  assert.equal(validForm.status, 303);

  const validFormWithoutEmail = await agent.postForm('/orders', {
    reference: 'ORD-040010',
    customerName: 'Ada Lovelace',
    itemsText: 'SKU-000001, 1, 100',
    csrf: agent.csrf,
  });
  assert.equal(validFormWithoutEmail.status, 303);

  const invalidForm = await agent.postForm('/orders', {
    reference: 'ORD-040005',
    customerName: 'Ada Lovelace',
    customerEmail: 'not-an-email',
    itemsText: 'SKU-000001, 1, 100',
    csrf: agent.csrf,
  });
  assert.equal(invalidForm.status, 422);
  assert.deepEqual(htmlValidationErrors(await invalidForm.text()), ['customerEmail must be a valid email shape']);

  const form = await agent.get('/orders/new');
  const html = await form.text();
  const emailInput = /<input[^>]*name="customerEmail"[^>]*>/.exec(html)?.[0] ?? '';
  assert.equal(emailInput.includes('required'), false);
}

async function statusHistoryScenario(agent) {
  const id = await orderIdFromCreate(await agent.createOrder('ORD-050001'));
  let detail = await agent.get(`/orders/${id}`);
  let html = await detail.text();
  assert.match(html, /Order events/);
  assert.match(html, /created/);
  const invalidTransition = await agent.postForm(`/orders/${id}/transition`, { csrf: agent.csrf, action: 'confirm' });
  assert.equal(invalidTransition.status, 422);
  detail = await agent.get(`/orders/${id}`);
  html = await detail.text();
  assert.equal(html.includes('submitted'), false);

  const submit = await agent.postForm(`/orders/${id}/transition`, { csrf: agent.csrf, action: 'submit' });
  assert.equal(submit.status, 303);
  detail = await agent.get(`/orders/${id}`);
  html = await detail.text();
  assert.match(html, /submitted/);
  const exported = await (await agent.get('/orders/export.json')).json();
  const order = exported.orders.find((candidate) => candidate.id === id);
  assert.deepEqual(order.events.map((event) => event.eventType), ['created', 'submitted']);
}

async function skuFilterScenario(agent, admin) {
  await orderIdFromCreate(await agent.createOrder('ORD-060001', {
    items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 100 }],
  }));
  await orderIdFromCreate(await agent.createOrder('ORD-060002', {
    items: [{ sku: 'SKU-000002', quantity: 1, unitPriceCents: 100 }],
  }));
  await orderIdFromCreate(await admin.createOrder('ORD-060003', {
    items: [{ sku: 'SKU-000001', quantity: 1, unitPriceCents: 100 }],
  }));
  const htmlResponse = await agent.get('/orders?sku=SKU-000001');
  const html = await htmlResponse.text();
  assert.equal(html.includes('ORD-060001'), true);
  assert.equal(html.includes('ORD-060002'), false);
  assert.equal(html.includes('ORD-060003'), false);
  assert.match(html, /name="sku"/);

  const combinedResponse = await agent.get('/orders?sku=SKU-000001&q=060001');
  const combinedHtml = await combinedResponse.text();
  assert.equal(combinedHtml.includes('ORD-060001'), true);
  assert.equal(combinedHtml.includes('ORD-060002'), false);
  const mismatchedQueryResponse = await agent.get('/orders?sku=SKU-000001&q=060002');
  assert.equal((await mismatchedQueryResponse.text()).includes('ORD-060002'), false);
  const exactCaseResponse = await agent.get('/orders?sku=sku-000001');
  assert.equal((await exactCaseResponse.text()).includes('ORD-060001'), false);

  const exported = await (await agent.get('/orders/export.json?sku=SKU-000002')).json();
  assert.deepEqual(exported.orders.map((order) => order.reference), ['ORD-060002']);
}

async function main() {
  serverProcess = spawn('bun', serverArgs, {
    cwd: root,
    env: { ...process.env, DECISION_WORKLOAD_PORT: '0', DECISION_WORKLOAD_DB: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const ready = await waitForServer(serverProcess);
  const baseUrl = `http://127.0.0.1:${ready.port}`;
  const agent = new Client(baseUrl);
  await agent.login('agent', 'agent-password');
  const admin = new Client(baseUrl);
  await admin.login('admin', 'admin-password');

  if (scenario === 'smoke' || scenario === 'dependency-update') {
    await smoke(agent);
  } else if (scenario === 'delete-order') {
    await deleteOrderScenario(agent, admin);
  } else if (scenario === 'contextual-permission') {
    await contextualPermissionScenario(agent, admin);
  } else if (scenario === 'optional-customer-email') {
    await optionalCustomerEmailScenario(agent);
  } else if (scenario === 'status-history') {
    await statusHistoryScenario(agent);
  } else if (scenario === 'sku-filter') {
    await skuFilterScenario(agent, admin);
  } else {
    throw new Error(`unknown D3 scenario: ${scenario}`);
  }
  console.log(`D3 ${scenario} contract passed for variant ${variantName}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill('SIGTERM');
  }
  rmSync(tempRoot, { recursive: true, force: true });
});
