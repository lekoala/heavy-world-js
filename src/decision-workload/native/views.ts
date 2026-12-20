import type { OrderRecord, OrderStatus, SessionRecord } from './types';

export function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function money(cents: number): string {
  return `€${(cents / 100).toFixed(2)}`;
}

function statusOptions(selected: OrderStatus | undefined): string {
  const statuses: Array<OrderStatus | ''> = ['', 'draft', 'submitted', 'confirmed'];
  return statuses.map((status) => `<option value="${status}"${status === (selected ?? '') ? ' selected' : ''}>${status || 'all statuses'}</option>`).join('');
}

export function layout(title: string, session: SessionRecord | null, content: string): string {
  const navigation = session ? `
    <nav>
      <a href="/orders">Orders</a>
      <a href="/orders/new">New order</a>
      <a href="/orders/export.json">JSON export</a>
      <form method="post" action="/logout" class="inline">
        <input type="hidden" name="csrf" value="${escapeHtml(session.csrfToken)}">
        <button type="submit">Sign out ${escapeHtml(session.username)}</button>
      </form>
    </nav>` : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} — Decision Workload</title>
  <style>
    body{font-family:system-ui,sans-serif;max-width:72rem;margin:2rem auto;padding:0 1rem;line-height:1.45;color:#172033}
    nav{display:flex;gap:1rem;align-items:center;margin-bottom:2rem}.inline{display:inline}
    table{border-collapse:collapse;width:100%;margin:1rem 0}td,th{border-bottom:1px solid #d8deeb;padding:.5rem;text-align:left}
    label{display:block;margin:.8rem 0;font-weight:600}input,textarea,select{display:block;width:100%;padding:.5rem;margin-top:.2rem}
    button{padding:.55rem .8rem}.errors{background:#fff0f0;border:1px solid #e5a5a5;padding:.8rem}.notice{background:#eef8ee;border:1px solid #aad4aa;padding:.8rem}
    .muted{color:#647086}.actions{display:flex;gap:.6rem;align-items:center}.status{font-weight:700}
  </style>
</head>
<body>
  ${navigation}
  ${content}
</body>
</html>`;
}

export function loginPage(error = ''): string {
  return layout('Sign in', null, `
    <h1>Sign in</h1>
    ${error ? `<p class="errors">${escapeHtml(error)}</p>` : ''}
    <form method="post" action="/login">
      <label>Username <input name="username" autocomplete="username" required></label>
      <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
      <button type="submit">Sign in</button>
    </form>
    <p class="muted">Fixture users: admin/admin-password and agent/agent-password.</p>`);
}

export function ordersPage(session: SessionRecord, orders: OrderRecord[], filters: { status?: OrderStatus | undefined; query?: string | undefined }, notice = ''): string {
  const rows = orders.map((order) => `
    <tr>
      <td><a href="/orders/${order.id}">${escapeHtml(order.reference)}</a></td>
      <td>${escapeHtml(order.customerName)}</td>
      <td class="status">${escapeHtml(order.status)}</td>
      <td>${escapeHtml(order.ownerUsername)}</td>
      <td>${money(order.totalCents)}</td>
      <td>${escapeHtml(order.updatedAt)}</td>
    </tr>`).join('');
  return layout('Orders', session, `
    <h1>Orders</h1>
    ${notice ? `<p class="notice">${escapeHtml(notice)}</p>` : ''}
    <form method="get" action="/orders" class="actions">
      <label>Status <select name="status">${statusOptions(filters.status)}</select></label>
      <label>Search <input name="q" value="${escapeHtml(filters.query ?? '')}"></label>
      <button type="submit">Filter</button>
    </form>
    <table>
      <thead><tr><th>Reference</th><th>Customer</th><th>Status</th><th>Owner</th><th>Total</th><th>Updated</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6">No orders.</td></tr>'}</tbody>
    </table>`);
}

function defaultItemsText(): string {
  return 'SKU-000001, 2, 1299';
}

export function newOrderPage(session: SessionRecord, errors: string[] = [], values: Record<string, string> = {}): string {
  const errorList = errors.length > 0 ? `<div class="errors"><strong>Validation failed</strong><ul>${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join('')}</ul></div>` : '';
  return layout('New order', session, `
    <h1>New order</h1>
    ${errorList}
    <form method="post" action="/orders">
      <input type="hidden" name="csrf" value="${escapeHtml(session.csrfToken)}">
      <label>Reference <input name="reference" value="${escapeHtml(values.reference ?? 'ORD-000001')}" required></label>
      <label>Customer name <input name="customerName" value="${escapeHtml(values.customerName ?? 'Ada Lovelace')}" required></label>
      <label>Customer email <input name="customerEmail" type="email" value="${escapeHtml(values.customerEmail ?? 'ada@example.com')}" required></label>
      <label>Items <textarea name="itemsText" rows="4" required>${escapeHtml(values.itemsText ?? defaultItemsText())}</textarea></label>
      <p class="muted">One item per line: sku, quantity, unit price in cents.</p>
      <button type="submit">Create draft order</button>
    </form>`);
}

export function orderDetailPage(session: SessionRecord, order: OrderRecord): string {
  const itemRows = order.items.map((item) => `<tr><td>${escapeHtml(item.sku)}</td><td>${item.quantity}</td><td>${money(item.unitPriceCents)}</td><td>${money(item.quantity * item.unitPriceCents)}</td></tr>`).join('');
  const transitions = [
    order.status === 'draft' ? `<form method="post" action="/orders/${order.id}/transition"><input type="hidden" name="csrf" value="${escapeHtml(session.csrfToken)}"><input type="hidden" name="action" value="submit"><button type="submit">Submit</button></form>` : '',
    order.status === 'submitted' && session.role === 'admin' ? `<form method="post" action="/orders/${order.id}/transition"><input type="hidden" name="csrf" value="${escapeHtml(session.csrfToken)}"><input type="hidden" name="action" value="confirm"><button type="submit">Confirm</button></form>` : '',
  ].join('');
  return layout(order.reference, session, `
    <h1>${escapeHtml(order.reference)}</h1>
    <p><span class="status">${escapeHtml(order.status)}</span> · ${escapeHtml(order.customerName)} · ${escapeHtml(order.customerEmail)} · owner ${escapeHtml(order.ownerUsername)}</p>
    <table><thead><tr><th>SKU</th><th>Quantity</th><th>Unit</th><th>Line total</th></tr></thead><tbody>${itemRows}</tbody></table>
    <p><strong>Total ${money(order.totalCents)}</strong></p>
    <div class="actions">${transitions}</div>
    <p><a href="/orders">Back to orders</a></p>`);
}
