import crypto from 'node:crypto';
import type { Permission, UserRole } from '../src/types/domain.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  admin: [
    'dashboard:view',
    'products:view',
    'products:view_cost',
    'products:write',
    'inventory:adjust',
    'pos:sell',
    'pos:approve_discount',
    'pos:override_stock',
    'orders:view',
    'orders:refund',
    'customers:view',
    'customers:write',
    'suppliers:view',
    'suppliers:write',
    'promotions:view',
    'promotions:write',
    'reports:view',
    'reports:view_profit',
    'reports:export',
    'settings:view',
    'settings:write',
    'users:manage',
    'audit:view',
    'assistant:use',
  ],
  manager: [
    'dashboard:view',
    'products:view',
    'products:view_cost',
    'products:write',
    'inventory:adjust',
    'pos:sell',
    'pos:approve_discount',
    'pos:override_stock',
    'orders:view',
    'orders:refund',
    'customers:view',
    'customers:write',
    'suppliers:view',
    'suppliers:write',
    'promotions:view',
    'promotions:write',
    'reports:view',
    'reports:view_profit',
    'reports:export',
    'settings:view',
    'assistant:use',
  ],
  cashier: [
    'dashboard:view',
    'products:view',
    'pos:sell',
    'orders:view',
    'customers:view',
    'customers:write',
    'promotions:view',
    'assistant:use',
  ],
  viewer: [
    'dashboard:view',
    'products:view',
    'orders:view',
    'customers:view',
    'promotions:view',
    'reports:view',
    'assistant:use',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) {
    return false;
  }
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function validatePasswordStrength(password: string): { valid: boolean; message?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { valid: false, message: 'Password must include both letters and numbers.' };
  }
  return { valid: true };
}

export interface SessionPayload {
  userId: string;
  role: UserRole;
  isDemo?: boolean;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlMs = 1000 * 60 * 60 * 24): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const data = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || typeof token !== 'string') {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [data, sig] = parts;
  if (!data || !sig) {
    return null;
  }
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.userId || !parsed.role || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function sanitizeText(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  // Prevent CSV formula injection in spreadsheet tools
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export class SlidingWindowLimiter {
  private buckets = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const entries = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (entries.length >= this.maxRequests) {
      const oldest = entries[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(key, entries);
      return { allowed: false, retryAfterSec };
    }
    entries.push(now);
    this.buckets.set(key, entries);
    return { allowed: true, retryAfterSec: 0 };
  }
}

export class LoginLockoutTracker {
  private failures = new Map<string, { count: number; lockedUntil: number }>();
  private readonly maxFailures = 5;
  private readonly lockDurationMs = 10 * 60 * 1000;

  isLocked(key: string): { locked: boolean; retryAfterSec: number } {
    const rec = this.failures.get(key);
    if (!rec) return { locked: false, retryAfterSec: 0 };
    if (rec.lockedUntil > Date.now()) {
      return {
        locked: true,
        retryAfterSec: Math.ceil((rec.lockedUntil - Date.now()) / 1000),
      };
    }
    if (rec.lockedUntil > 0 && rec.lockedUntil <= Date.now()) {
      this.failures.delete(key);
    }
    return { locked: false, retryAfterSec: 0 };
  }

  recordFailure(key: string): void {
    const rec = this.failures.get(key) ?? { count: 0, lockedUntil: 0 };
    const nextCount = rec.count + 1;
    const lockedUntil = nextCount >= this.maxFailures ? Date.now() + this.lockDurationMs : 0;
    this.failures.set(key, { count: nextCount, lockedUntil });
  }

  clear(key: string): void {
    this.failures.delete(key);
  }
}
