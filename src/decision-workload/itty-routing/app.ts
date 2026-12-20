import { Router } from 'itty-router';
import { expiredSessionCookie, sessionCookie, sessionCookieId, SessionStore } from '../shared/auth';
import { OrderStore } from '../shared/store';
import { StoreError } from '../shared/store-error';
import type { OrderStatus, SessionRecord } from '../shared/types';
import { orderInputFromForm, parseStatusFilter, validateOrderInput } from './validation';
import { escapeHtml, layout, loginPage, newOrderPage, orderDetailPage, ordersPage } from '../shared/views';
import { formString, html, json, redirect, storeStatus } from '../shared/http';

export interface DecisionApp {
  fetch: (request: Request) => Promise<Response>;
  close: () => void;
}

type RoutedRequest = Request & { params?: Record<string, string> };

function routeParam(request: Request, name: string): string {
  return (request as RoutedRequest).params?.[name] ?? '';
}

function canonicalWorkloadPath(pathname: string): boolean {
  return pathname === '/'
    || pathname === '/health'
    || pathname === '/login'
    || pathname === '/logout'
    || pathname === '/orders'
    || pathname === '/orders/new'
    || pathname === '/orders/export.json'
    || /^\/orders\/[0-9]+$/.test(pathname)
    || /^\/orders\/[0-9]+\/transition$/.test(pathname);
}

export function createDecisionApp(dbPath: string): DecisionApp {
  const store = new OrderStore(dbPath);
  const sessions = new SessionStore();

  function currentSession(request: Request): SessionRecord | null {
    return sessions.get(sessionCookieId(request));
  }

  function requireSession(request: Request): SessionRecord | Response {
    const session = currentSession(request);
    if (!session) {
      return redirect('/login');
    }
    return session;
  }

  async function withSession(request: Request, handler: (session: SessionRecord) => Promise<Response>): Promise<Response> {
    const sessionOrResponse = requireSession(request);
    if (sessionOrResponse instanceof Response) {
      return sessionOrResponse;
    }
    return handler(sessionOrResponse);
  }

  async function readMutationInput(request: Request): Promise<{ form: FormData | null; body: unknown; malformedJson: boolean }> {
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      try {
        return { form: null, body: await request.json(), malformedJson: false };
      } catch {
        return { form: null, body: null, malformedJson: true };
      }
    }
    const form = await request.formData();
    return { form, body: null, malformedJson: false };
  }

  function csrfValid(session: SessionRecord, form: FormData | null, request: Request): boolean {
    const candidate = form?.get('csrf') ?? request.headers.get('x-csrf-token');
    return candidate === session.csrfToken;
  }

  function forbidden(session: SessionRecord, jsonMutation = false): Response {
    if (jsonMutation) {
      return json({ errors: ['forbidden'] }, 403);
    }
    return html(layout('Forbidden', session, '<h1>Forbidden</h1>'), 403);
  }

  async function createOrder(request: Request, session: SessionRecord): Promise<Response> {
    const isJsonMutation = (request.headers.get('content-type') ?? '').includes('application/json');
    if (isJsonMutation && request.headers.get('x-csrf-token') !== session.csrfToken) {
      return json({ errors: ['forbidden'] }, 403);
    }
    const { form, body, malformedJson } = await readMutationInput(request);
    if (malformedJson) {
      return json({ errors: ['request body must be valid JSON'] }, 400);
    }
    if (!isJsonMutation && !csrfValid(session, form, request)) {
      return forbidden(session);
    }
    const rawInput = form ? orderInputFromForm(form) : body;
    const validation = validateOrderInput(rawInput);
    if (!validation.value) {
      if (!form) {
        return json({ errors: validation.errors }, 422);
      }
      return html(newOrderPage(session, validation.errors, {
        reference: formString(form, 'reference'),
        customerName: formString(form, 'customerName'),
        customerEmail: formString(form, 'customerEmail'),
        itemsText: formString(form, 'itemsText'),
      }), 422);
    }
    try {
      const order = store.createOrder({ userId: session.userId, role: session.role }, validation.value);
      if (!form) {
        return json({ order }, 201);
      }
      return redirect(`/orders/${order.id}`);
    } catch (error) {
      if (error instanceof StoreError && error.code === 'duplicate-reference') {
        const errors = ['reference already exists'];
        if (!form) {
          return json({ errors }, 422);
        }
        return html(newOrderPage(session, errors), 422);
      }
      throw error;
    }
  }

  const router = Router();

  router.get('/health', () => json({ ok: true }));
  router.get('/login', () => html(loginPage()));
  router.post('/login', async (request: Request) => {
    const form = await request.formData();
    const user = store.findUser(formString(form, 'username'));
    const password = formString(form, 'password');
    if (!user || !(await Bun.password.verify(password, user.passwordHash))) {
      return html(loginPage('Invalid username or password'), 401);
    }
    const session = sessions.create(user);
    return redirect('/orders', { 'set-cookie': sessionCookie(session.id) });
  });
  router.post('/logout', (request: Request) => withSession(request, async (session) => {
    const form = await request.formData();
    if (form.get('csrf') !== session.csrfToken) {
      return forbidden(session);
    }
    sessions.destroy(session.id);
    return redirect('/login', { 'set-cookie': expiredSessionCookie() });
  }));
  router.get('/orders', (request: Request) => withSession(request, async (session) => {
    const url = new URL(request.url);
    const status = parseStatusFilter(url.searchParams.get('status'));
    const query = url.searchParams.get('q')?.trim() || undefined;
    const orders = store.listOrders({ userId: session.userId, role: session.role }, { status, query });
    return html(ordersPage(session, orders, { status, query }));
  }));
  router.get('/orders/export.json', (request: Request) => withSession(request, async (session) => {
    const orders = store.listOrders({ userId: session.userId, role: session.role }, {}, null);
    return json({ orders });
  }));
  router.get('/orders/new', (request: Request) => withSession(request, async (session) => html(newOrderPage(session))));
  router.post('/orders', (request: Request) => withSession(request, (session) => createOrder(request, session)));
  router.get('/orders/:id', (request: Request) => withSession(request, async (session) => {
    const order = store.getOrder({ userId: session.userId, role: session.role }, Number(routeParam(request, 'id')));
    return html(orderDetailPage(session, order));
  }));
  router.post('/orders/:id/transition', (request: Request) => withSession(request, async (session) => {
    const form = await request.formData();
    if (form.get('csrf') !== session.csrfToken) {
      return forbidden(session);
    }
    const action = form.get('action');
    if (action !== 'submit' && action !== 'confirm') {
      return html(layout('Invalid transition', session, '<h1>Invalid transition</h1>'), 422);
    }
    const order = store.transitionOrder({ userId: session.userId, role: session.role }, Number(routeParam(request, 'id')), action);
    return redirect(`/orders/${order.id}`);
  }));
  router.get('/', (request: Request) => withSession(request, async () => redirect('/orders')));

  async function fetchHandler(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (!canonicalWorkloadPath(url.pathname)) {
        const sessionOrResponse = requireSession(request);
        if (sessionOrResponse instanceof Response) {
          return sessionOrResponse;
        }
        return html(layout('Not found', sessionOrResponse, '<h1>Not found</h1>'), 404);
      }
      const response = await router.fetch(request);
      if (response) {
        return response;
      }
      const sessionOrResponse = requireSession(request);
      if (sessionOrResponse instanceof Response) {
        return sessionOrResponse;
      }
      return html(layout('Not found', sessionOrResponse, '<h1>Not found</h1>'), 404);
    } catch (error) {
      if (error instanceof StoreError) {
        const session = currentSession(request);
        return html(layout(error.message, session, `<h1>${escapeHtml(error.message)}</h1>`), storeStatus(error));
      }
      throw error;
    }
  }

  return {
    fetch: fetchHandler,
    close: () => store.close(),
  };
}
