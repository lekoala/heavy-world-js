import { expiredSessionCookie, sessionCookie, sessionCookieId, SessionStore } from './auth';
import { OrderStore, StoreError } from './store';
import type { OrderStatus, SessionRecord } from './types';
import { orderInputFromForm, parseStatusFilter, validateOrderInput } from './validation';
import { escapeHtml, layout, loginPage, newOrderPage, orderDetailPage, ordersPage } from './views';

function html(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
  });
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status });
}

function redirect(location: string, headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 303, headers: { location, ...headers } });
}

function storeStatus(error: StoreError): number {
  if (error.code === 'not-found') {
    return 404;
  }
  if (error.code === 'forbidden') {
    return 403;
  }
  return 422;
}

function formString(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

export interface DecisionApp {
  fetch: (request: Request) => Promise<Response>;
  close: () => void;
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

  async function fetchHandler(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/health') {
        return json({ ok: true });
      }
      if (url.pathname === '/login' && request.method === 'GET') {
        return html(loginPage());
      }
      if (url.pathname === '/login' && request.method === 'POST') {
        const form = await request.formData();
        const user = store.findUser(formString(form, 'username'));
        const password = formString(form, 'password');
        if (!user || !(await Bun.password.verify(password, user.passwordHash))) {
          return html(loginPage('Invalid username or password'), 401);
        }
        const session = sessions.create(user);
        return redirect('/orders', { 'set-cookie': sessionCookie(session.id) });
      }
      const sessionOrResponse = requireSession(request);
      if (sessionOrResponse instanceof Response) {
        return sessionOrResponse;
      }
      const session = sessionOrResponse;
      if (url.pathname === '/logout' && request.method === 'POST') {
        const form = await request.formData();
        if (form.get('csrf') !== session.csrfToken) {
          return html(layout('Forbidden', session, '<h1>Forbidden</h1>'), 403);
        }
        sessions.destroy(session.id);
        return redirect('/login', { 'set-cookie': expiredSessionCookie() });
      }
      if (url.pathname === '/orders' && request.method === 'GET') {
        const status = parseStatusFilter(url.searchParams.get('status'));
        const query = url.searchParams.get('q')?.trim() || undefined;
        const orders = store.listOrders({ userId: session.userId, role: session.role }, { status, query });
        return html(ordersPage(session, orders, { status, query }));
      }
      if (url.pathname === '/orders/export.json' && request.method === 'GET') {
        const orders = store.listOrders({ userId: session.userId, role: session.role }, {});
        return json({ orders });
      }
      if (url.pathname === '/orders/new' && request.method === 'GET') {
        return html(newOrderPage(session));
      }
      if (url.pathname === '/orders' && request.method === 'POST') {
        const isJsonMutation = (request.headers.get('content-type') ?? '').includes('application/json');
        if (isJsonMutation && request.headers.get('x-csrf-token') !== session.csrfToken) {
          return json({ errors: ['forbidden'] }, 403);
        }
        const { form, body, malformedJson } = await readMutationInput(request);
        if (malformedJson) {
          return json({ errors: ['request body must be valid JSON'] }, 400);
        }
        if (!isJsonMutation && !csrfValid(session, form, request)) {
          return html(layout('Forbidden', session, '<h1>Forbidden</h1>'), 403);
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
      const detailMatch = /^\/orders\/(\d+)$/.exec(url.pathname);
      if (detailMatch && request.method === 'GET') {
        const order = store.getOrder({ userId: session.userId, role: session.role }, Number(detailMatch[1]));
        return html(orderDetailPage(session, order));
      }
      const transitionMatch = /^\/orders\/(\d+)\/transition$/.exec(url.pathname);
      if (transitionMatch && request.method === 'POST') {
        const form = await request.formData();
        if (form.get('csrf') !== session.csrfToken) {
          return html(layout('Forbidden', session, '<h1>Forbidden</h1>'), 403);
        }
        const action = form.get('action');
        if (action !== 'submit' && action !== 'confirm') {
          return html(layout('Invalid transition', session, '<h1>Invalid transition</h1>'), 422);
        }
        const order = store.transitionOrder({ userId: session.userId, role: session.role }, Number(transitionMatch[1]), action);
        return redirect(`/orders/${order.id}`);
      }
      if (url.pathname === '/') {
        return redirect('/orders');
      }
      return html(layout('Not found', session, '<h1>Not found</h1>'), 404);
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
