import type { SessionRecord, UserRecord } from './types';

function randomToken(): string {
  return crypto.randomUUID().replaceAll('-', '');
}

export class SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();

  create(user: UserRecord): SessionRecord {
    const session: SessionRecord = {
      id: randomToken(),
      userId: user.id,
      username: user.username,
      role: user.role,
      csrfToken: randomToken(),
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(session.id, session);
    return session;
  }

  get(id: string | null): SessionRecord | null {
    if (!id) {
      return null;
    }
    return this.sessions.get(id) ?? null;
  }

  destroy(id: string | null): void {
    if (id) {
      this.sessions.delete(id);
    }
  }
}

export function sessionCookieId(request: Request): string | null {
  const header = request.headers.get('cookie');
  if (!header) {
    return null;
  }
  for (const part of header.split(';')) {
    const [name, ...valueParts] = part.trim().split('=');
    if (name === 'dw_session') {
      return decodeURIComponent(valueParts.join('='));
    }
  }
  return null;
}

export function sessionCookie(sessionId: string): string {
  return `dw_session=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax`;
}

export function expiredSessionCookie(): string {
  return 'dw_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}
