import { Elysia } from 'elysia';
import { expiredSessionCookie, sessionCookie, sessionCookieId, SessionStore } from '../shared/auth';
import { html, json, redirect, storeStatus } from '../shared/http';
import { normalizeOrderCandidate } from '../shared/order-candidate';
import { parseRawItemsText } from '../shared/order-form';
import { OrderStore } from '../shared/store';
import { StoreError } from '../shared/store-error';
import type { OrderInput, SessionRecord } from '../shared/types';
import { escapeHtml, layout, loginPage, newOrderPage, orderDetailPage, ordersPage } from '../shared/views';
import { orderBodySchema, parseStatusFilter, validationMessages } from './validation';

export interface DecisionApp {
  fetch: (request: Request) => Promise<Response>;
  close: () => void;
}

function recordString(record: unknown, key: string): string {
  if (!record || typeof record !== 'object') {
    return '';
  }
  const value = (record as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

function isJsonMutation(request: Request): boolean {
  return (request.headers.get('content-type') ?? '').includes('application/json');
}

function isProtectedMutation(pathname: string, method: string): boolean {
  return method === 'POST' && (
    pathname === '/logout'
    || pathname === '/orders'
    || /^\/orders\/\d+\/transition$/.test(pathname)
  );
}

function integerCandidate(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return /^-?[0-9]+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : value;
}

function normalizeNumericInputs(body: unknown): void {
  if (!body || typeof body !== 'object') {
    return;
  }
  const items = (body as { items?: unknown }).items;
  if (!Array.isArray(items)) {
    return;
  }
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const record = item as Record<string, unknown>;
    record.quantity = integerCandidate(record.quantity);
    record.unitPriceCents = integerCandidate(record.unitPriceCents);
  }
}

export function createDecisionApp(dbPath: string): DecisionApp {
  const store = new OrderStore(dbPath);
  const sessions = new SessionStore();
  const formItemsText = new WeakMap<Request, string>();
  const app = new Elysia({ strictPath: true }).derive(({ request }) => ({
    session: sessionFor(request) as SessionRecord,
  }));

  function sessionFor(request: Request): SessionRecord | null {
    return sessions.get(sessionCookieId(request));
  }

  app.onRequest(async ({ request }) => {
    const pathname = new URL(request.url).pathname;
    if (pathname === '/health' || pathname === '/login') {
      return;
    }
    const session = sessionFor(request);
    if (!session) {
      return redirect('/login');
    }
    if (!isProtectedMutation(pathname, request.method)) {
      return;
    }
    let valid = false;
    if (isJsonMutation(request)) {
      valid = request.headers.get('x-csrf-token') === session.csrfToken;
    } else {
      const form = await request.clone().formData();
      valid = form.get('csrf') === session.csrfToken;
    }
    if (valid) {
      return;
    }
    if (isJsonMutation(request)) {
      return json({ errors: ['forbidden'] }, 403);
    }
    return html(layout('Forbidden', session, '<h1>Forbidden</h1>'), 403);
  });

  app.onError(({ code, error, request }) => {
    const url = new URL(request.url);
    const session = sessionFor(request);
    if (code === 'PARSE' && url.pathname === '/orders' && request.method === 'POST') {
      return json({ errors: ['request body must be valid JSON'] }, 400);
    }
    if (code === 'VALIDATION' && url.pathname === '/orders' && request.method === 'POST') {
      const errors = validationMessages(error);
      if (isJsonMutation(request)) {
        return json({ errors }, 422);
      }
      if (!session) {
        return redirect('/login');
      }
      const value = (error as { value?: unknown }).value;
      return html(newOrderPage(session, errors, {
        reference: recordString(value, 'reference'),
        customerName: recordString(value, 'customerName'),
        customerEmail: recordString(value, 'customerEmail'),
        itemsText: formItemsText.get(request) ?? recordString(value, 'itemsText'),
      }), 422);
    }
    if (error instanceof StoreError) {
      return html(layout(error.message, session, `<h1>${escapeHtml(error.message)}</h1>`), storeStatus(error));
    }
  });

  app.get('/health', () => json({ ok: true }));

  app.get('/login', () => html(loginPage()));

  app.post('/login', async ({ body }) => {
    const user = store.findUser(recordString(body, 'username'));
    const password = recordString(body, 'password');
    if (!user || !(await Bun.password.verify(password, user.passwordHash))) {
      return html(loginPage('Invalid username or password'), 401);
    }
    const session = sessions.create(user);
    return redirect('/orders', { 'set-cookie': sessionCookie(session.id) });
  });

  app.post('/logout', ({ session }) => {
    sessions.destroy(session.id);
    return redirect('/login', { 'set-cookie': expiredSessionCookie() });
  });

  app.get('/orders', ({ request, session }) => {
    const url = new URL(request.url);
    const status = parseStatusFilter(url.searchParams.get('status'));
    const query = url.searchParams.get('q')?.trim() || undefined;
    const orders = store.listOrders({ userId: session.userId, role: session.role }, { status, query });
    return html(ordersPage(session, orders, { status, query }));
  });

  app.get('/orders/export.json', ({ session }) => {
    const orders = store.listOrders({ userId: session.userId, role: session.role }, {}, null);
    return json({ orders });
  });

  app.get('/orders/new', ({ session }) => {
    return html(newOrderPage(session));
  });

  app.post('/orders', ({ body, request, session }) => {
    try {
      const order = store.createOrder({ userId: session.userId, role: session.role }, body as OrderInput);
      if (isJsonMutation(request)) {
        return json({ order }, 201);
      }
      return redirect(`/orders/${order.id}`);
    } catch (error) {
      if (error instanceof StoreError && error.code === 'duplicate-reference') {
        const errors = ['reference already exists'];
        if (isJsonMutation(request)) {
          return json({ errors }, 422);
        }
        return html(newOrderPage(session, errors), 422);
      }
      throw error;
    }
  }, {
    transform({ body, request }) {
      if (!body || typeof body !== 'object') {
        return;
      }
      const input = body as Record<string, unknown>;
      if (!isJsonMutation(request)) {
        const itemsText = typeof input.itemsText === 'string' ? input.itemsText : '';
        formItemsText.set(request, itemsText);
        input.items = parseRawItemsText(itemsText);
      }
      const normalized = normalizeOrderCandidate(input);
      input.reference = normalized.reference;
      input.customerName = normalized.customerName;
      input.customerEmail = normalized.customerEmail;
      input.items = normalized.items;
      normalizeNumericInputs(input);
      if (normalized.items.length < 1 || normalized.items.length > 5) {
        input.items = [];
      }
    },
    body: orderBodySchema,
  });

  app.get('/orders/:id', ({ params, session }) => {
    const order = store.getOrder({ userId: session.userId, role: session.role }, Number(params.id));
    return html(orderDetailPage(session, order));
  });

  app.post('/orders/:id/transition', ({ body, params, session }) => {
    const action = recordString(body, 'action');
    if (action !== 'submit' && action !== 'confirm') {
      return html(layout('Invalid transition', session, '<h1>Invalid transition</h1>'), 422);
    }
    const order = store.transitionOrder({ userId: session.userId, role: session.role }, Number(params.id), action);
    return redirect(`/orders/${order.id}`);
  });

  app.get('/', () => redirect('/orders'));

  app.onError(({ code, request }) => {
    if (code === 'NOT_FOUND') {
      const session = sessionFor(request);
      return html(layout('Not found', session, '<h1>Not found</h1>'), 404);
    }
  });

  return {
    fetch: async (request) => app.fetch(request),
    close: () => store.close(),
  };
}
