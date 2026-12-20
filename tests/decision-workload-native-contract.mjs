import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const tempRoot = mkdtempSync(join(tmpdir(), 'decision-workload-contract-'));
const dbPath = join(tempRoot, 'contract.sqlite');
let serverProcess;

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
    this.cookie = (response.headers.get('set-cookie') ?? '').split(';')[0];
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

async function expectOrderTransactionRollback() {
  const probePath = join(root, 'scripts/assert-order-transaction.ts');
  const child = spawn('bun', [probePath, join(tempRoot, 'rollback.sqlite')], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });
  const exitCode = await new Promise((resolve) => child.once('exit', resolve));
  assert.equal(exitCode, 0, output);
}

async function main() {
  serverProcess = spawn('bun', ['src/decision-workload/native/server.ts'], {
    cwd: root,
    env: { ...process.env, DECISION_WORKLOAD_PORT: '0', DECISION_WORKLOAD_DB: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const ready = await waitForServer(serverProcess);
  const baseUrl = `http://127.0.0.1:${ready.port}`;

  const anonymous = await fetch(`${baseUrl}/orders`, { redirect: 'manual' });
  assert.equal(anonymous.status, 303);
  assert.equal(anonymous.headers.get('location'), '/login');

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

  const invalid = await agent.postForm('/orders', orderFields('bad-reference', {
    customerEmail: 'not-an-email',
    itemsText: 'bad, 0, -1',
    csrf: agent.csrf,
  }));
  assert.equal(invalid.status, 422);
  const invalidHtml = await invalid.text();
  assert.match(invalidHtml, /reference must match/);
  assert.match(invalidHtml, /customerEmail must be valid|customerEmail must be a valid/);
  assert.match(invalidHtml, /quantity must be an integer/);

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

  await expectOrderTransactionRollback();
  console.log('decision workload native contract passed');
}

try {
  await main();
} finally {
  serverProcess?.kill('SIGTERM');
  rmSync(tempRoot, { recursive: true, force: true });
}
