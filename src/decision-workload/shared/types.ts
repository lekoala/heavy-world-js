export type Role = 'admin' | 'agent';
export type OrderStatus = 'draft' | 'submitted' | 'confirmed';

export interface UserRecord {
  id: number;
  username: string;
  role: Role;
  passwordHash: string;
}

export interface SessionRecord {
  id: string;
  userId: number;
  username: string;
  role: Role;
  csrfToken: string;
  createdAt: string;
}

export interface OrderItemInput {
  sku: string;
  quantity: number;
  unitPriceCents: number;
}

export interface OrderInput {
  reference: string;
  customerName: string;
  customerEmail: string;
  items: OrderItemInput[];
}

export interface OrderRecord {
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
  items: OrderItemInput[];
}

export interface OrderScope {
  userId: number;
  role: Role;
}

export interface ValidationResult {
  value: OrderInput | null;
  errors: string[];
}
