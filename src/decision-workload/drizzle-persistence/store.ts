import { Database } from 'bun:sqlite';
import { and, desc, eq, inArray, like, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { StoreError } from '../shared/store-error';
import type { OrderInput, OrderItemInput, OrderRecord, OrderScope, OrderStatus, UserRecord } from '../shared/types';
import { orderItems, orders, schema, users } from './schema';

const itemLookupBatchSize = 500;

type DrizzleDatabase = ReturnType<typeof drizzle<typeof schema, Database>>;
type OrderItemReader = Pick<DrizzleDatabase, 'select'>;

type OrderRow = {
  id: number;
  reference: string;
  customerName: string;
  customerEmail: string;
  status: OrderStatus;
  ownerId: number;
  ownerUsername: string;
  totalCents: number;
  createdAt: string;
  updatedAt: string;
};

const orderSelection = {
  id: orders.id,
  reference: orders.reference,
  customerName: orders.customerName,
  customerEmail: orders.customerEmail,
  status: orders.status,
  ownerId: orders.ownerId,
  ownerUsername: users.username,
  totalCents: orders.totalCents,
  createdAt: orders.createdAt,
  updatedAt: orders.updatedAt,
};

export class OrderStore {
  private readonly client: Database;
  private readonly db: DrizzleDatabase;

  constructor(path: string) {
    this.client = new Database(path);
    this.client.exec('PRAGMA foreign_keys = ON');
    this.db = drizzle(this.client, { schema });
    this.migrate();
    this.seedUsers();
  }

  close(): void {
    this.client.close();
  }

  private migrate(): void {
    this.client.exec(`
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
    const existing = this.db.select({ id: users.id }).from(users).limit(1).get();
    if (existing) {
      return;
    }
    this.db.insert(users).values([
      { username: 'admin', role: 'admin', passwordHash: Bun.password.hashSync('admin-password', { algorithm: 'argon2id' }) },
      { username: 'agent', role: 'agent', passwordHash: Bun.password.hashSync('agent-password', { algorithm: 'argon2id' }) },
    ]).run();
  }

  findUser(username: string): UserRecord | null {
    const row = this.db.select({
      id: users.id,
      username: users.username,
      role: users.role,
      passwordHash: users.passwordHash,
    }).from(users).where(eq(users.username, username)).get();
    return row ?? null;
  }

  findUserById(id: number): UserRecord | null {
    const row = this.db.select({
      id: users.id,
      username: users.username,
      role: users.role,
      passwordHash: users.passwordHash,
    }).from(users).where(eq(users.id, id)).get();
    return row ?? null;
  }

  private orderItems(orderId: number, db: OrderItemReader = this.db): OrderItemInput[] {
    return db.select({
      sku: orderItems.sku,
      quantity: orderItems.quantity,
      unitPriceCents: orderItems.unitPriceCents,
    }).from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(orderItems.position).all();
  }

  private mapOrder(row: OrderRow, items = this.orderItems(row.id)): OrderRecord {
    return { ...row, items };
  }

  private mapOrders(rows: OrderRow[]): OrderRecord[] {
    if (rows.length === 0) {
      return [];
    }
    const ids = rows.map((row) => row.id);
    const itemRows: Array<OrderItemInput & { orderId: number }> = [];
    for (let offset = 0; offset < ids.length; offset += itemLookupBatchSize) {
      const batchIds = ids.slice(offset, offset + itemLookupBatchSize);
      itemRows.push(...this.db.select({
        orderId: orderItems.orderId,
        sku: orderItems.sku,
        quantity: orderItems.quantity,
        unitPriceCents: orderItems.unitPriceCents,
      }).from(orderItems).where(inArray(orderItems.orderId, batchIds)).orderBy(orderItems.orderId, orderItems.position).all());
    }
    const itemsByOrder = new Map<number, OrderItemInput[]>();
    for (const itemRow of itemRows) {
      const items = itemsByOrder.get(itemRow.orderId) ?? [];
      items.push({
        sku: itemRow.sku,
        quantity: itemRow.quantity,
        unitPriceCents: itemRow.unitPriceCents,
      });
      itemsByOrder.set(itemRow.orderId, items);
    }
    return rows.map((row) => this.mapOrder(row, itemsByOrder.get(row.id) ?? []));
  }

  private orderRows(where?: SQL, limit: number | null = 100): OrderRow[] {
    const query = this.db.select(orderSelection).from(orders)
      .innerJoin(users, eq(users.id, orders.ownerId))
      .where(where)
      .orderBy(desc(orders.id));
    const rows = limit === null ? query.all() : query.limit(limit).all();
    return rows as OrderRow[];
  }

  listOrders(scope: OrderScope, filters: { status?: OrderStatus | undefined; query?: string | undefined }, limit: number | null = 100): OrderRecord[] {
    const conditions: SQL[] = [];
    if (scope.role !== 'admin') {
      conditions.push(eq(orders.ownerId, scope.userId));
    }
    if (filters.status) {
      conditions.push(eq(orders.status, filters.status));
    }
    if (filters.query) {
      const pattern = `%${filters.query}%`;
      conditions.push(or(
        like(orders.reference, pattern),
        like(orders.customerName, pattern),
        like(orders.customerEmail, pattern),
      ) as SQL);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    return this.mapOrders(this.orderRows(where, limit));
  }

  getOrder(scope: OrderScope, id: number): OrderRecord {
    const rows = this.orderRows(eq(orders.id, id), null);
    const row = rows[0];
    if (!row) {
      throw new StoreError('not-found', 'Order does not exist');
    }
    if (scope.role !== 'admin' && row.ownerId !== scope.userId) {
      throw new StoreError('forbidden', 'Order belongs to another user');
    }
    return this.mapOrder(row);
  }

  createOrder(scope: OrderScope, input: OrderInput): OrderRecord {
    const total = input.items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);
    const now = new Date().toISOString();
    try {
      return this.db.transaction((tx) => {
        const inserted = tx.insert(orders).values({
          reference: input.reference,
          customerName: input.customerName,
          customerEmail: input.customerEmail,
          status: 'draft',
          ownerId: scope.userId,
          totalCents: total,
          createdAt: now,
          updatedAt: now,
        }).returning({ id: orders.id }).get();
        tx.insert(orderItems).values(input.items.map((item, index) => ({
          orderId: inserted.id,
          position: index + 1,
          sku: item.sku,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
        }))).run();
        const row = tx.select(orderSelection).from(orders)
          .innerJoin(users, eq(users.id, orders.ownerId))
          .where(eq(orders.id, inserted.id))
          .get() as OrderRow;
        return this.mapOrder(row, this.orderItems(row.id, tx));
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed: orders.reference')) {
        throw new StoreError('duplicate-reference', 'Order reference already exists');
      }
      throw error;
    }
  }

  transitionOrder(scope: OrderScope, id: number, action: 'submit' | 'confirm'): OrderRecord {
    return this.db.transaction((tx) => {
      const row = tx.select({
        id: orders.id,
        status: orders.status,
        ownerId: orders.ownerId,
      }).from(orders).where(eq(orders.id, id)).get();
      if (!row) {
        throw new StoreError('not-found', 'Order does not exist');
      }
      if (scope.role !== 'admin' && row.ownerId !== scope.userId) {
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
      tx.update(orders).set({ status: nextStatus, updatedAt: new Date().toISOString() }).where(eq(orders.id, id)).run();
      const updated = tx.select(orderSelection).from(orders)
        .innerJoin(users, eq(users.id, orders.ownerId))
        .where(eq(orders.id, id))
        .get() as OrderRow;
      return this.mapOrder(updated, this.orderItems(updated.id, tx));
    });
  }

  countOrdersAndItems(): { orders: number; items: number } {
    const orderCount = this.client.query('SELECT COUNT(*) AS count FROM orders').get() as { count: number };
    const itemCount = this.client.query('SELECT COUNT(*) AS count FROM order_items').get() as { count: number };
    return { orders: orderCount.count, items: itemCount.count };
  }
}
