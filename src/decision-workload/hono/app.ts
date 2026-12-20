import { Hono } from 'hono';
import { expiredSessionCookie, sessionCookie, sessionCookieId, SessionStore } from '../shared/auth';
import { formString, html, json, redirect, storeStatus } from '../shared/http';
import { OrderStore } from '../shared/store';
import { StoreError } from '../shared/store-error';
import type { SessionRecord } from '../shared/types';
import { escapeHtml, layout, loginPage, newOrderPage, orderDetailPage, ordersPage } from '../shared/views';
import { orderInputFromForm, parseStatusFilter, validateOrderInput } from './validation';

type AppVariables = {
  Variables: {
    session: SessionRecord;
  };
};

export interface DecisionApp {
  fetch: (request: Request) => Promise<Response>;
  close: () => void;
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

export function createDecisionApp(dbPath: string): DecisionApp {
  const store = new OrderStore(dbPath);
  const sessions = new SessionStore();
  const app = new Hono<AppVariables>();

  app.use('*', async (context, next) => {
    const pathname = new URL(context.req.url).pathname;
    if (pathname === '/health' || pathname === '/login') {
      await next();
      return;
    }
    const session = sessions.get(sessionCookieId(context.req.raw));
    if (!session) {
      return redirect('/login');
    }
    context.set('session', session);
    await next();
  });

  app.onError((error, context) => {
    if (error instanceof StoreError) {
      const session = sessions.get(sessionCookieId(context.req.raw));
      return html(layout(error.message, session, `<h1>${escapeHtml(error.message)}</h1>`), storeStatus(error));
    }
    throw error;
  });

  app.get('/health', (context) => json({ ok: true }));

  app.get('/login', (context) => html(loginPage()));

  app.post('/login', async (context) => {
    const form = await context.req.raw.formData();
    const user = store.findUser(formString(form, 'username'));
    const password = formString(form, 'password');
    if (!user || !(await Bun.password.verify(password, user.passwordHash))) {
      return html(loginPage('Invalid username or password'), 401);
    }
    const session = sessions.create(user);
    return redirect('/orders', { 'set-cookie': sessionCookie(session.id) });
  });

  app.post('/logout', async (context) => {
    const session = context.get('session');
    const form = await context.req.raw.formData();
    if (form.get('csrf') !== session.csrfToken) {
      return html(layout('Forbidden', session, '<h1>Forbidden</h1>'), 403);
    }
    sessions.destroy(session.id);
    return redirect('/login', { 'set-cookie': expiredSessionCookie() });
  });

  app.get('/orders', (context) => {
    const session = context.get('session');
    const url = new URL(context.req.url);
    const status = parseStatusFilter(url.searchParams.get('status'));
    const query = url.searchParams.get('q')?.trim() || undefined;
    const orders = store.listOrders({ userId: session.userId, role: session.role }, { status, query });
    return html(ordersPage(session, orders, { status, query }));
  });

  app.get('/orders/export.json', (context) => {
    const session = context.get('session');
    const orders = store.listOrders({ userId: session.userId, role: session.role }, {}, null);
    return json({ orders });
  });

  app.get('/orders/new', (context) => html(newOrderPage(context.get('session'))));

  app.post('/orders', async (context) => {
    const session = context.get('session');
    const request = context.req.raw;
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
    const validation = await validateOrderInput(rawInput);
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
  });

  app.get('/orders/:id', (context) => {
    const session = context.get('session');
    const order = store.getOrder({ userId: session.userId, role: session.role }, Number(context.req.param('id')));
    return html(orderDetailPage(session, order));
  });

  app.post('/orders/:id/transition', async (context) => {
    const session = context.get('session');
    const form = await context.req.raw.formData();
    if (form.get('csrf') !== session.csrfToken) {
      return html(layout('Forbidden', session, '<h1>Forbidden</h1>'), 403);
    }
    const action = form.get('action');
    if (action !== 'submit' && action !== 'confirm') {
      return html(layout('Invalid transition', session, '<h1>Invalid transition</h1>'), 422);
    }
    const order = store.transitionOrder({ userId: session.userId, role: session.role }, Number(context.req.param('id')), action);
    return redirect(`/orders/${order.id}`);
  });

  app.get('/', () => redirect('/orders'));

  app.notFound((context) => {
    const session = sessions.get(sessionCookieId(context.req.raw));
    return html(layout('Not found', session, '<h1>Not found</h1>'), 404);
  });

  return {
    fetch: async (request) => app.fetch(request),
    close: () => store.close(),
  };
}
