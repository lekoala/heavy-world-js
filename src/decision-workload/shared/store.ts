import { Database } from 'bun:sqlite';
import type { OrderInput, OrderItemInput, OrderRecord, OrderScope, OrderStatus, UserRecord } from './types';

interface OrderRow {
  id: number;
  reference: string;
  customer_name: string;
  customer_email: string;
  status: OrderStatus;
  owner_id: number;
  owner_username: string;
  total_cents: number;
  created_at: string;
  updated_at: string;
}

interface ItemRow {
  sku: string;
  quantity: number;
  unit_price_cents: number;
}

const itemLookupBatchSize = 500;

export class StoreError extends Error {
  constructor(
    readonly code: 'duplicate-reference' | 'not-found' | 'forbidden' | 'invalid-transition',
    message: string,
  ) {
    super(message);
  }
}

function mapItems(rows: ItemRow[]): OrderItemInput[] {
  return rows.map((row) => ({
    sku: row.sku,
    quantity: row.quantity,
    unitPriceCents: row.unit_price_cents,
  }));
}

export class OrderStore {
  private readonly db: Database;

  constructor(path: string) {
    this.db = new Database(path);
    this.db.exec('PRAGMA foreign_keys = ON');
    this.migrate();
    this.seedUsers();
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL CHECK (role IN ('admin', 'agent')),
        password_hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference TEXT NOT NULL UNIQUE,
        customer_name TEXT NOT NULL,
        customer_email TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'submitted', 'confirmed')),
        owner_id INTEGER NOT NULL REFERENCES users(id),
        total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS order_items (
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        sku TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
        PRIMARY KEY (order_id, position)
      );
      CREATE INDEX IF NOT EXISTS idx_orders_owner ON orders(owner_id, id);
      CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, id);
    `);
  }

  private seedUsers(): void {
    const count = this.db.query('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    if (count.count > 0) {
      return;
    }
    const insert = this.db.query('INSERT INTO users (username, role, password_hash) VALUES (?, ?, ?)');
    insert.run('admin', 'admin', Bun.password.hashSync('admin-password', { algorithm: 'argon2id' }));
    insert.run('agent', 'agent', Bun.password.hashSync('agent-password', { algorithm: 'argon2id' }));
  }

  findUser(username: string): UserRecord | null {
    const row = this.db.query('SELECT id, username, role, password_hash AS passwordHash FROM users WHERE username = ?').get(username) as UserRecord | null;
    return row ?? null;
  }

  findUserById(id: number): UserRecord | null {
    const row = this.db.query('SELECT id, username, role, password_hash AS passwordHash FROM users WHERE id = ?').get(id) as UserRecord | null;
    return row ?? null;
  }

  private orderItems(orderId: number): OrderItemInput[] {
    const rows = this.db.query('SELECT sku, quantity, unit_price_cents FROM order_items WHERE order_id = ? ORDER BY position').all(orderId) as ItemRow[];
    return mapItems(rows);
  }

  private mapOrder(row: OrderRow, items = this.orderItems(row.id)): OrderRecord {
    return {
      id: row.id,
      reference: row.reference,
      customerName: row.customer_name,
      customerEmail: row.customer_email,
      status: row.status,
      ownerId: row.owner_id,
      ownerUsername: row.owner_username,
      totalCents: row.total_cents,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      items,
    };
  }

  private mapOrders(rows: OrderRow[]): OrderRecord[] {
    if (rows.length === 0) {
      return [];
    }
    const ids = rows.map((row) => row.id);
    const itemRows: Array<ItemRow & { order_id: number }> = [];
    for (let offset = 0; offset < ids.length; offset += itemLookupBatchSize) {
      const batchIds = ids.slice(offset, offset + itemLookupBatchSize);
      const placeholders = batchIds.map(() => '?').join(', ');
      itemRows.push(...this.db.query(`
        SELECT order_id, sku, quantity, unit_price_cents
        FROM order_items WHERE order_id IN (${placeholders}) ORDER BY order_id, position
      `).all(...batchIds) as Array<ItemRow & { order_id: number }>);
    }
    const itemsByOrder = new Map<number, OrderItemInput[]>();
    for (const itemRow of itemRows) {
      const items = itemsByOrder.get(itemRow.order_id) ?? [];
      items.push({
        sku: itemRow.sku,
        quantity: itemRow.quantity,
        unitPriceCents: itemRow.unit_price_cents,
      });
      itemsByOrder.set(itemRow.order_id, items);
    }
    return rows.map((row) => this.mapOrder(row, itemsByOrder.get(row.id) ?? []));
  }

  private orderBaseQuery(): string {
    return `
      SELECT orders.id, orders.reference, orders.customer_name, orders.customer_email, orders.status,
             orders.owner_id, users.username AS owner_username, orders.total_cents, orders.created_at, orders.updated_at
      FROM orders JOIN users ON users.id = orders.owner_id
    `;
  }

  listOrders(scope: OrderScope, filters: { status?: OrderStatus | undefined; query?: string | undefined }, limit: number | null = 100): OrderRecord[] {
    const where: string[] = [];
    const parameters: Array<string | number> = [];
    if (scope.role !== 'admin') {
      where.push('orders.owner_id = ?');
      parameters.push(scope.userId);
    }
    if (filters.status) {
      where.push('orders.status = ?');
      parameters.push(filters.status);
    }
    if (filters.query) {
      where.push('(orders.reference LIKE ? OR orders.customer_name LIKE ? OR orders.customer_email LIKE ?)');
      const pattern = `%${filters.query}%`;
      parameters.push(pattern, pattern, pattern);
    }
    if (limit !== null) {
      parameters.push(limit);
    }
    const sql = `${this.orderBaseQuery()}${where.length > 0 ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY orders.id DESC${limit === null ? '' : ' LIMIT ?'}`;
    const rows = this.db.query(sql).all(...parameters) as OrderRow[];
    return this.mapOrders(rows);
  }

  getOrder(scope: OrderScope, id: number): OrderRecord {
    const row = this.db.query(`${this.orderBaseQuery()} WHERE orders.id = ?`).get(id) as OrderRow | null;
    if (!row) {
      throw new StoreError('not-found', 'Order does not exist');
    }
    if (scope.role !== 'admin' && row.owner_id !== scope.userId) {
      throw new StoreError('forbidden', 'Order belongs to another user');
    }
    return this.mapOrder(row);
  }

  createOrder(scope: OrderScope, input: OrderInput): OrderRecord {
    const total = input.items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);
    const now = new Date().toISOString();
    try {
      return this.db.transaction(() => {
        const result = this.db.query(`
          INSERT INTO orders (reference, customer_name, customer_email, status, owner_id, total_cents, created_at, updated_at)
          VALUES (?, ?, ?, 'draft', ?, ?, ?, ?)
        `).run(input.reference, input.customerName, input.customerEmail, scope.userId, total, now, now);
        const orderId = Number(result.lastInsertRowid);
        const insertItem = this.db.query('INSERT INTO order_items (order_id, position, sku, quantity, unit_price_cents) VALUES (?, ?, ?, ?, ?)');
        input.items.forEach((item, index) => {
          insertItem.run(orderId, index + 1, item.sku, item.quantity, item.unitPriceCents);
        });
        const row = this.db.query(`${this.orderBaseQuery()} WHERE orders.id = ?`).get(orderId) as OrderRow;
        return this.mapOrder(row);
      })();
    } catch (error) {
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed: orders.reference')) {
        throw new StoreError('duplicate-reference', 'Order reference already exists');
      }
      throw error;
    }
  }

  transitionOrder(scope: OrderScope, id: number, action: 'submit' | 'confirm'): OrderRecord {
    return this.db.transaction(() => {
      const row = this.db.query('SELECT id, status, owner_id FROM orders WHERE id = ?').get(id) as { id: number; status: OrderStatus; owner_id: number } | null;
      if (!row) {
        throw new StoreError('not-found', 'Order does not exist');
      }
      if (scope.role !== 'admin' && row.owner_id !== scope.userId) {
        throw new StoreError('forbidden', 'Order belongs to another user');
      }
      if (action === 'submit') {
        if (row.status !== 'draft') {
          throw new StoreError('invalid-transition', 'Only a draft order can be submitted');
        }
      } else if (row.status !== 'submitted') {
        throw new StoreError('invalid-transition', 'Only a submitted order can be confirmed');
      } else if (scope.role !== 'admin') {
        throw new StoreError('forbidden', 'Only an administrator can confirm an order');
      }
      const nextStatus = action === 'submit' ? 'submitted' : 'confirmed';
      this.db.query('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, new Date().toISOString(), id);
      return this.getOrder(scope, id);
    })();
  }

  countOrdersAndItems(): { orders: number; items: number } {
    const orders = this.db.query('SELECT COUNT(*) AS count FROM orders').get() as { count: number };
    const items = this.db.query('SELECT COUNT(*) AS count FROM order_items').get() as { count: number };
    return { orders: orders.count, items: items.count };
  }
}
