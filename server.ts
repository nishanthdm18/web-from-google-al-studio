import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AuditLog,
  Customer,
  InventoryMovement,
  Order,
  OrderItem,
  Permission,
  Product,
  Promotion,
  PublicUser,
  Supplier,
  User,
  UserRole,
} from './src/types/domain.ts';
import {
  ROLE_PERMISSIONS,
  hasPermission,
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  signSessionToken,
  verifySessionToken,
  sanitizeText,
  sanitizeCsvCell,
  isValidEmail,
  SlidingWindowLimiter,
  LoginLockoutTracker,
} from './server/security.ts';
import { evaluateCartPricing } from './server/promotions.ts';
import { createInitialStore } from './server/store.ts';
import { queryInventoryAssistant } from './server/assistant.ts';

const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const ALLOW_DEMO_LOGIN = process.env.ALLOW_DEMO_LOGIN !== 'false';
const SESSION_COOKIE_NAME = 'kestrel_session';

const store = createInitialStore();

const authLimiter = new SlidingWindowLimiter(25, 60_000);
const couponLimiter = new SlidingWindowLimiter(30, 60_000);
const assistantLimiter = new SlidingWindowLimiter(20, 60_000);
const lockoutTracker = new LoginLockoutTracker();

interface AuthedRequest extends Request {
  authUser?: User;
  isDemoSession?: boolean;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = decodeURIComponent(pair.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function setSessionCookie(res: Response, token: string, rememberMe: boolean): void {
  const maxAgeSec = rememberMe ? 60 * 60 * 24 * 7 : 60 * 60 * 12;
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: maxAgeSec * 1000,
    path: '/',
  });
}

function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

function toPublicUser(user: User, isDemoSession = false): PublicUser {
  const { passwordHash: _ignored, ...rest } = user;
  return {
    ...rest,
    permissions: ROLE_PERMISSIONS[user.role],
    isDemoSession,
  };
}

function addAudit(params: {
  actor: User;
  action: string;
  targetType: AuditLog['targetType'];
  targetId?: string;
  summary: string;
}): void {
  store.auditLogs.unshift({
    id: `aud_${crypto.randomBytes(6).toString('hex')}`,
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.role,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    summary: params.summary,
    createdAt: new Date().toISOString(),
  });
  if (store.auditLogs.length > 300) {
    store.auditLogs.length = 300;
  }
}

function sanitizeProductForRole(product: Product, role: UserRole): Product {
  if (hasPermission(role, 'products:view_cost')) {
    return product;
  }
  return {
    ...product,
    costPrice: 0,
    minSellingPrice: 0,
  };
}

function sanitizeOrderForRole(order: Order, role: UserRole): Order {
  if (hasPermission(role, 'reports:view_profit')) {
    return order;
  }
  return {
    ...order,
    totalCost: 0,
    profit: 0,
    items: order.items.map((it) => ({ ...it, costPrice: 0 })),
  };
}

function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }
  const hasBearer = req.headers.authorization?.startsWith('Bearer ');
  const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;

  if (hasBearer || hasCustomHeader) {
    next();
    return;
  }
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }
  res.status(403).json({ error: 'Cross-site request blocked. Missing verification header.' });
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : undefined;
  const cookies = parseCookies(req.headers.cookie);
  const token = bearer || cookies[SESSION_COOKIE_NAME];
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Your session has expired or is missing. Please sign in.' });
    return;
  }
  const user = store.users.find((u) => u.id === payload.userId && u.status === 'active');
  if (!user) {
    res.status(401).json({ error: 'Account is unavailable or disabled.' });
    return;
  }
  req.authUser = user;
  req.isDemoSession = Boolean(payload.isDemo);
  next();
}

function requirePermission(permission: Permission) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!hasPermission(req.authUser.role, permission)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').toString();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Basic security headers (avoid X-Frame-Options so AI Studio iframe preview works seamlessly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', demoLoginEnabled: ALLOW_DEMO_LOGIN });
  });

  // Apply CSRF protection to mutating /api routes
  app.use('/api', requireCsrfHeader);

  // ---------------- AUTH ROUTES ----------------
  app.get('/api/auth/me', (req: AuthedRequest, res) => {
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : undefined;
    const cookies = parseCookies(req.headers.cookie);
    const payload = verifySessionToken(bearer || cookies[SESSION_COOKIE_NAME]);
    if (!payload) {
      res.json({ user: null, demoLoginEnabled: ALLOW_DEMO_LOGIN });
      return;
    }
    const user = store.users.find((u) => u.id === payload.userId && u.status === 'active');
    if (!user) {
      res.json({ user: null, demoLoginEnabled: ALLOW_DEMO_LOGIN });
      return;
    }
    res.json({
      user: toPublicUser(user, Boolean(payload.isDemo)),
      demoLoginEnabled: ALLOW_DEMO_LOGIN,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const ip = getClientIp(req);
    const rate = authLimiter.check(`login:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many attempts. Please wait ${rate.retryAfterSec}s.` });
      return;
    }

    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const rememberMe = Boolean(req.body?.rememberMe);

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Please enter a valid email and password.' });
      return;
    }

    const lockKey = `${ip}:${email}`;
    const lock = lockoutTracker.isLocked(lockKey);
    if (lock.locked) {
      res.status(429).json({
        error: `Account temporarily locked due to repeated failed attempts. Try again in ${Math.ceil(lock.retryAfterSec / 60)} minutes.`,
      });
      return;
    }

    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user || user.status !== 'active' || !verifyPassword(password, user.passwordHash)) {
      lockoutTracker.recordFailure(lockKey);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!user.emailVerified) {
      res.status(403).json({
        error: 'Please verify your email address before signing in.',
        needsVerification: true,
      });
      return;
    }

    lockoutTracker.clear(lockKey);
    user.lastLoginAt = new Date().toISOString();
    const ttl = rememberMe ? 1000 * 60 * 60 * 24 * 7 : 1000 * 60 * 60 * 12;
    const token = signSessionToken({ userId: user.id, role: user.role }, ttl);
    setSessionCookie(res, token, rememberMe);
    addAudit({
      actor: user,
      action: 'auth.login',
      targetType: 'auth',
      summary: `${user.name} signed in via password.`,
    });

    res.json({ user: toPublicUser(user), token });
  });

  app.post('/api/auth/demo-session', (req, res) => {
    if (!ALLOW_DEMO_LOGIN) {
      res.status(403).json({ error: 'Demo login is disabled in this environment.' });
      return;
    }
    const ip = getClientIp(req);
    const rate = authLimiter.check(`demo:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many requests. Wait ${rate.retryAfterSec}s.` });
      return;
    }

    const requestedRole = sanitizeText(req.body?.role, 20) as UserRole;
    const allowedRoles: UserRole[] = ['admin', 'manager', 'cashier', 'viewer'];
    if (!allowedRoles.includes(requestedRole)) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }

    const user = store.users.find((u) => u.role === requestedRole && u.status === 'active');
    if (!user) {
      res.status(404).json({ error: 'No active user found for this role.' });
      return;
    }

    user.lastLoginAt = new Date().toISOString();
    const token = signSessionToken({ userId: user.id, role: user.role, isDemo: true }, 1000 * 60 * 60 * 12);
    setSessionCookie(res, token, false);
    addAudit({
      actor: user,
      action: 'auth.demo_session',
      targetType: 'auth',
      summary: `Started sandbox evaluation session as ${user.name} (${user.role}).`,
    });
    res.json({ user: toPublicUser(user, true), token });
  });

  app.post('/api/auth/register', (req, res) => {
    const ip = getClientIp(req);
    const rate = authLimiter.check(`register:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many requests. Wait ${rate.retryAfterSec}s.` });
      return;
    }

    const name = sanitizeText(req.body?.name, 80);
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.message });
      return;
    }

    if (store.users.some((u) => u.email.toLowerCase() === email)) {
      // Do not disclose specific account existence in production-like flow
      res.status(400).json({ error: 'Unable to register with these details. Please sign in or reset your password.' });
      return;
    }

    const newUser: User = {
      id: `usr_${crypto.randomBytes(5).toString('hex')}`,
      name,
      email,
      role: 'cashier', // Least-privilege default for self-signup
      emailVerified: false,
      passwordHash: hashPassword(password),
      status: 'active',
      language: 'en-US',
      themePreference: 'light',
      notificationsEnabled: true,
      createdAt: new Date().toISOString(),
    };
    store.users.push(newUser);

    const verificationToken = crypto.randomBytes(16).toString('hex');
    store.tokens.push({
      token: verificationToken,
      userId: newUser.id,
      email: newUser.email,
      purpose: 'verify_email',
      expiresAt: Date.now() + 1000 * 60 * 30,
    });

    addAudit({
      actor: newUser,
      action: 'auth.registered',
      targetType: 'auth',
      summary: `New user account registered (${newUser.email}).`,
    });

    res.status(201).json({
      message: 'Account created! Please verify your email address to sign in.',
      verificationPreviewToken: verificationToken,
    });
  });

  app.post('/api/auth/verify-email', (req, res) => {
    const token = sanitizeText(req.body?.token, 120);
    const record = store.tokens.find(
      (t) => t.token === token && t.purpose === 'verify_email' && t.expiresAt > Date.now(),
    );
    if (!record) {
      res.status(400).json({ error: 'Verification link is invalid or has expired.' });
      return;
    }
    const user = store.users.find((u) => u.id === record.userId);
    if (!user) {
      res.status(400).json({ error: 'Verification link is invalid.' });
      return;
    }
    user.emailVerified = true;
    store.tokens = store.tokens.filter((t) => t.token !== token);
    addAudit({
      actor: user,
      action: 'auth.email_verified',
      targetType: 'auth',
      summary: `Email verified for ${user.email}.`,
    });
    res.json({ message: 'Email verified! You can now sign in.' });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const ip = getClientIp(req);
    const rate = authLimiter.check(`forgot:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many requests. Wait ${rate.retryAfterSec}s.` });
      return;
    }
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const user = store.users.find((u) => u.email.toLowerCase() === email && u.status === 'active');
    let previewToken: string | undefined;
    if (user) {
      const resetToken = crypto.randomBytes(16).toString('hex');
      store.tokens.push({
        token: resetToken,
        userId: user.id,
        email: user.email,
        purpose: 'reset_password',
        expiresAt: Date.now() + 1000 * 60 * 20,
      });
      previewToken = resetToken;
    }
    res.json({
      message: 'If an account matches that email, password reset instructions have been prepared.',
      resetPreviewToken: previewToken,
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const token = sanitizeText(req.body?.token, 120);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.message });
      return;
    }
    const record = store.tokens.find(
      (t) => t.token === token && t.purpose === 'reset_password' && t.expiresAt > Date.now(),
    );
    if (!record) {
      res.status(400).json({ error: 'Reset token is invalid or has expired.' });
      return;
    }
    const user = store.users.find((u) => u.id === record.userId);
    if (!user) {
      res.status(400).json({ error: 'Reset token is invalid.' });
      return;
    }
    user.passwordHash = hashPassword(password);
    user.emailVerified = true;
    store.tokens = store.tokens.filter((t) => t.token !== token);
    addAudit({
      actor: user,
      action: 'auth.password_reset',
      targetType: 'auth',
      summary: `Password updated via reset flow for ${user.email}.`,
    });
    res.json({ message: 'Your password has been updated. Please sign in.' });
  });

  app.post('/api/auth/logout', (req: AuthedRequest, res) => {
    clearSessionCookie(res);
    res.json({ message: 'Signed out successfully.' });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const name = sanitizeText(req.body?.name, 80);
    if (name.length >= 2) user.name = name;
    if (req.body?.language) user.language = sanitizeText(req.body.language, 20);
    if (req.body?.themePreference === 'light' || req.body?.themePreference === 'dark' || req.body?.themePreference === 'system') {
      user.themePreference = req.body.themePreference;
    }
    if (typeof req.body?.notificationsEnabled === 'boolean') {
      user.notificationsEnabled = req.body.notificationsEnabled;
    }
    if (req.body?.newPassword) {
      const pw = String(req.body.newPassword);
      const pwCheck = validatePasswordStrength(pw);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.message });
        return;
      }
      if (user.passwordHash && !verifyPassword(String(req.body.currentPassword ?? ''), user.passwordHash)) {
        res.status(400).json({ error: 'Current password does not match.' });
        return;
      }
      user.passwordHash = hashPassword(pw);
    }
    addAudit({
      actor: user,
      action: 'user.profile_updated',
      targetType: 'user',
      targetId: user.id,
      summary: `${user.name} updated account preferences.`,
    });
    res.json({ user: toPublicUser(user, req.isDemoSession) });
  });

  // ---------------- WORKSPACE BOOTSTRAP ----------------
  app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;

    res.json({
      user: toPublicUser(user, req.isDemoSession),
      products: store.products.map((p) => sanitizeProductForRole(p, role)),
      suppliers: hasPermission(role, 'suppliers:view') ? store.suppliers : [],
      customers: hasPermission(role, 'customers:view') ? store.customers : [],
      promotions: hasPermission(role, 'promotions:view') ? store.promotions : [],
      orders: store.orders.map((o) => sanitizeOrderForRole(o, role)),
      movements: store.movements,
      settings: store.settings,
      users: hasPermission(role, 'users:manage')
        ? store.users.map((u) => toPublicUser(u))
        : [],
      auditLogs: hasPermission(role, 'audit:view') ? store.auditLogs : [],
    });
  });

  // ---------------- PRODUCTS & INVENTORY ----------------
  app.post('/api/products', requireAuth, requirePermission('products:write'), (req: AuthedRequest, res) => {
    const name = sanitizeText(req.body?.name, 120);
    const sku = sanitizeText(req.body?.sku, 40).toUpperCase();
    const barcode = sanitizeText(req.body?.barcode, 40) || `890${Date.now().toString().slice(-9)}`;
    const category = sanitizeText(req.body?.category, 60) || 'General';
    const supplierId = sanitizeText(req.body?.supplierId, 40) || store.suppliers[0]?.id || 'sup_1';
    const unit = sanitizeText(req.body?.unit, 20) || 'unit';
    const costPrice = Math.max(0, Number(req.body?.costPrice ?? 0));
    const sellingPrice = Math.max(0, Number(req.body?.sellingPrice ?? 0));
    const minSellingPrice = Math.max(0, Number(req.body?.minSellingPrice ?? costPrice));
    const stock = Math.max(0, Math.floor(Number(req.body?.stock ?? 0)));
    const reorderLevel = Math.max(0, Math.floor(Number(req.body?.reorderLevel ?? 5)));
    const description = sanitizeText(req.body?.description, 400);

    if (!name || !sku) {
      res.status(400).json({ error: 'Product name and SKU are required.' });
      return;
    }
    if (store.products.some((p) => p.sku.toUpperCase() === sku)) {
      res.status(400).json({ error: `SKU "${sku}" already exists.` });
      return;
    }
    if (sellingPrice < minSellingPrice) {
      res.status(400).json({ error: 'Selling price cannot be lower than minimum selling price.' });
      return;
    }

    const now = new Date().toISOString();
    const product: Product = {
      id: `prd_${crypto.randomBytes(5).toString('hex')}`,
      name,
      sku,
      barcode,
      category,
      supplierId,
      unit,
      costPrice,
      sellingPrice,
      minSellingPrice,
      stock,
      reorderLevel,
      status: 'active',
      description,
      variants: Array.isArray(req.body?.variants) ? req.body.variants : [],
      createdAt: now,
      updatedAt: now,
    };

    store.products.unshift(product);

    if (stock > 0) {
      store.movements.unshift({
        id: `mov_${crypto.randomBytes(5).toString('hex')}`,
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        type: 'stock_in',
        quantityDelta: stock,
        previousStock: 0,
        newStock: stock,
        reason: 'Initial opening stock on product creation',
        performedById: req.authUser!.id,
        performedByName: req.authUser!.name,
        createdAt: now,
      });
    }

    addAudit({
      actor: req.authUser!,
      action: 'product.created',
      targetType: 'product',
      targetId: product.id,
      summary: `Created product ${product.name} (${product.sku}) with ${stock} units.`,
    });

    res.status(201).json({ product });
  });

  app.patch('/api/products/:id', requireAuth, requirePermission('products:write'), (req: AuthedRequest, res) => {
    const product = store.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    if (req.body?.name !== undefined) product.name = sanitizeText(req.body.name, 120) || product.name;
    if (req.body?.category !== undefined) product.category = sanitizeText(req.body.category, 60) || product.category;
    if (req.body?.supplierId !== undefined) product.supplierId = sanitizeText(req.body.supplierId, 40) || product.supplierId;
    if (req.body?.unit !== undefined) product.unit = sanitizeText(req.body.unit, 20) || product.unit;
    if (req.body?.costPrice !== undefined) product.costPrice = Math.max(0, Number(req.body.costPrice));
    if (req.body?.sellingPrice !== undefined) product.sellingPrice = Math.max(0, Number(req.body.sellingPrice));
    if (req.body?.minSellingPrice !== undefined) product.minSellingPrice = Math.max(0, Number(req.body.minSellingPrice));
    if (req.body?.reorderLevel !== undefined) product.reorderLevel = Math.max(0, Math.floor(Number(req.body.reorderLevel)));
    if (req.body?.description !== undefined) product.description = sanitizeText(req.body.description, 400);
    if (req.body?.status === 'active' || req.body?.status === 'archived') {
      product.status = req.body.status;
    }
    product.updatedAt = new Date().toISOString();

    addAudit({
      actor: req.authUser!,
      action: 'product.updated',
      targetType: 'product',
      targetId: product.id,
      summary: `Updated product ${product.name} (${product.sku}).`,
    });

    res.json({ product });
  });

  app.post('/api/products/bulk-update', requireAuth, requirePermission('products:write'), (req: AuthedRequest, res) => {
    const ids = Array.isArray(req.body?.productIds) ? (req.body.productIds as string[]) : [];
    const action = sanitizeText(req.body?.action, 40);
    if (ids.length === 0) {
      res.status(400).json({ error: 'Select at least one product.' });
      return;
    }
    const updated: Product[] = [];
    for (const product of store.products) {
      if (!ids.includes(product.id)) continue;
      if (action === 'archive') product.status = 'archived';
      if (action === 'activate') product.status = 'active';
      if (action === 'price_percent' && typeof req.body?.percent === 'number') {
        const pct = Math.max(-50, Math.min(100, req.body.percent));
        const nextPrice = Math.round(product.sellingPrice * (1 + pct / 100) * 100) / 100;
        product.sellingPrice = Math.max(product.minSellingPrice, nextPrice);
      }
      if (action === 'category' && req.body?.category) {
        product.category = sanitizeText(req.body.category, 60);
      }
      product.updatedAt = new Date().toISOString();
      updated.push(product);
    }

    addAudit({
      actor: req.authUser!,
      action: 'product.bulk_updated',
      targetType: 'product',
      summary: `Bulk updated ${updated.length} products (${action}).`,
    });

    res.json({ updatedCount: updated.length, products: updated });
  });

  app.post('/api/products/import', requireAuth, requirePermission('products:write'), (req: AuthedRequest, res) => {
    const csvText: string = typeof req.body?.csv === 'string' ? (req.body.csv as string) : '';
    if (!csvText || csvText.length > 512_000) {
      res.status(400).json({ error: 'CSV payload must be non-empty and under 500 KB.' });
      return;
    }
    const lines = csvText.split(/\r?\n/).map((l: string) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      res.status(400).json({ error: 'CSV must include a header row and at least one product row.' });
      return;
    }

    let imported = 0;
    const now = new Date().toISOString();
    for (let i = 1; i < lines.length && i <= 100; i++) {
      const cols = lines[i].split(',').map((c: string) => sanitizeText(c.replace(/^"|"$/g, ''), 120));
      const [name, skuRaw, category, costStr, priceStr, stockStr] = cols;
      if (!name || !skuRaw) continue;
      const sku = skuRaw.toUpperCase();
      if (store.products.some((p) => p.sku === sku)) continue;
      const costPrice = Math.max(0, Number(costStr) || 10);
      const sellingPrice = Math.max(costPrice, Number(priceStr) || 25);
      const stock = Math.max(0, Math.floor(Number(stockStr) || 0));

      store.products.unshift({
        id: `prd_${crypto.randomBytes(5).toString('hex')}`,
        name,
        sku,
        barcode: `890${Date.now().toString().slice(-7)}${i}`,
        category: category || 'General',
        supplierId: store.suppliers[0]?.id || 'sup_1',
        unit: 'unit',
        costPrice,
        sellingPrice,
        minSellingPrice: costPrice,
        stock,
        reorderLevel: 5,
        status: 'active',
        variants: [],
        createdAt: now,
        updatedAt: now,
      });
      imported++;
    }

    addAudit({
      actor: req.authUser!,
      action: 'product.imported',
      targetType: 'product',
      summary: `Imported ${imported} products via validated CSV upload.`,
    });

    res.json({ imported });
  });

  app.get('/api/products/export', requireAuth, requirePermission('products:view'), (req: AuthedRequest, res) => {
    const canCost = hasPermission(req.authUser!.role, 'products:view_cost');
    const header = canCost
      ? ['SKU', 'Name', 'Category', 'CostPrice', 'SellingPrice', 'Stock', 'ReorderLevel', 'Status']
      : ['SKU', 'Name', 'Category', 'SellingPrice', 'Stock', 'ReorderLevel', 'Status'];

    const rows = store.products.map((p) =>
      (canCost
        ? [p.sku, p.name, p.category, p.costPrice, p.sellingPrice, p.stock, p.reorderLevel, p.status]
        : [p.sku, p.name, p.category, p.sellingPrice, p.stock, p.reorderLevel, p.status]
      )
        .map(sanitizeCsvCell)
        .join(','),
    );

    const csv = [header.join(','), ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kestrel-inventory.csv"');
    res.send(csv);
  });

  app.post('/api/inventory/adjust', requireAuth, requirePermission('inventory:adjust'), (req: AuthedRequest, res) => {
    const productId = sanitizeText(req.body?.productId, 40);
    const type = sanitizeText(req.body?.type, 20) as InventoryMovement['type'];
    const quantity = Math.floor(Number(req.body?.quantity ?? 0));
    const reason = sanitizeText(req.body?.reason, 240);

    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (!['stock_in', 'stock_out', 'adjustment', 'return', 'transfer'].includes(type)) {
      res.status(400).json({ error: 'Invalid inventory movement type.' });
      return;
    }
    if (!Number.isFinite(quantity) || quantity === 0) {
      res.status(400).json({ error: 'Quantity must be a non-zero number.' });
      return;
    }
    if (reason.length < 3) {
      res.status(400).json({ error: 'Please provide a brief reason for the audit log.' });
      return;
    }

    let delta = quantity;
    if (type === 'stock_out' || type === 'transfer') {
      delta = -Math.abs(quantity);
    } else if (type === 'stock_in' || type === 'return') {
      delta = Math.abs(quantity);
    }

    const previousStock = product.stock;
    const newStock = previousStock + delta;
    if (newStock < 0) {
      res.status(400).json({ error: `Cannot reduce stock below 0 (available: ${previousStock}).` });
      return;
    }

    product.stock = newStock;
    product.updatedAt = new Date().toISOString();

    const movement: InventoryMovement = {
      id: `mov_${crypto.randomBytes(5).toString('hex')}`,
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      type,
      quantityDelta: delta,
      previousStock,
      newStock,
      reason,
      performedById: req.authUser!.id,
      performedByName: req.authUser!.name,
      createdAt: new Date().toISOString(),
    };
    store.movements.unshift(movement);

    addAudit({
      actor: req.authUser!,
      action: 'inventory.adjusted',
      targetType: 'inventory',
      targetId: product.id,
      summary: `${type} (${delta > 0 ? `+${delta}` : delta}) on ${product.sku}: ${reason}`,
    });

    res.json({ product: sanitizeProductForRole(product, req.authUser!.role), movement });
  });

  // ---------------- POS & ORDERS ----------------
  app.post('/api/pos/preview', requireAuth, requirePermission('pos:sell'), (req: AuthedRequest, res) => {
    const rate = couponLimiter.check(`preview:${req.authUser!.id}`);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many price checks. Wait ${rate.retryAfterSec}s.` });
      return;
    }

    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const customer = req.body?.customerId
      ? store.customers.find((c) => c.id === req.body.customerId) ?? null
      : null;

    const evaluation = evaluateCartPricing({
      items,
      products: store.products,
      promotions: store.promotions,
      customer,
      orders: store.orders,
      couponCode: sanitizeText(req.body?.couponCode, 40),
      manualDiscountPercent: Number(req.body?.manualDiscountPercent ?? 0),
      manualDiscountReason: sanitizeText(req.body?.manualDiscountReason, 200),
      managerApproved: Boolean(req.body?.managerApproved) || hasPermission(req.authUser!.role, 'pos:approve_discount'),
      redeemPoints: Number(req.body?.redeemPoints ?? 0),
      removedPromotionIds: Array.isArray(req.body?.removedPromotionIds) ? req.body.removedPromotionIds : [],
      settings: store.settings,
    });

    res.json({ evaluation });
  });

  app.post('/api/pos/checkout', requireAuth, requirePermission('pos:sell'), (req: AuthedRequest, res) => {
    const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];
    if (itemsInput.length === 0) {
      res.status(400).json({ error: 'Cart is empty.' });
      return;
    }

    const customer = req.body?.customerId
      ? store.customers.find((c) => c.id === req.body.customerId) ?? null
      : null;
    const manualDiscountPercent = Math.max(0, Number(req.body?.manualDiscountPercent ?? 0));
    const manualDiscountReason = sanitizeText(req.body?.manualDiscountReason, 200);
    const allowNegativeStockOverride = Boolean(req.body?.overrideNegativeStock);

    if (manualDiscountPercent > 0 && manualDiscountReason.length < 3) {
      res.status(400).json({ error: 'Please enter a reason for applying a manual discount.' });
      return;
    }

    const canApproveDiscount = hasPermission(req.authUser!.role, 'pos:approve_discount');
    if (
      manualDiscountPercent > store.settings.manualDiscountApprovalThresholdPercent &&
      !canApproveDiscount
    ) {
      res.status(403).json({
        error: `Manual discounts above ${store.settings.manualDiscountApprovalThresholdPercent}% require a Manager or Admin.`,
      });
      return;
    }

    // Stock validation
    const productMap = new Map(store.products.map((p) => [p.id, p]));
    for (const item of itemsInput) {
      const product = productMap.get(item.productId);
      const qty = Math.floor(Number(item.quantity ?? 0));
      if (!product || product.status !== 'active' || qty <= 0) {
        res.status(400).json({ error: 'One or more cart items are invalid or archived.' });
        return;
      }
      if (product.stock < qty) {
        if (!allowNegativeStockOverride || !hasPermission(req.authUser!.role, 'pos:override_stock')) {
          res.status(400).json({
            error: `Insufficient stock for ${product.name} (${product.stock} available, ${qty} requested).`,
          });
          return;
        }
      }
    }

    const evaluation = evaluateCartPricing({
      items: itemsInput,
      products: store.products,
      promotions: store.promotions,
      customer,
      orders: store.orders,
      couponCode: sanitizeText(req.body?.couponCode, 40),
      manualDiscountPercent,
      manualDiscountReason,
      managerApproved: canApproveDiscount,
      redeemPoints: Number(req.body?.redeemPoints ?? 0),
      removedPromotionIds: Array.isArray(req.body?.removedPromotionIds) ? req.body.removedPromotionIds : [],
      settings: store.settings,
    });

    if (evaluation.couponError) {
      res.status(400).json({ error: evaluation.couponError });
      return;
    }

    const paymentMethod = sanitizeText(req.body?.paymentMethod, 20) as Order['paymentMethod'];
    if (!['cash', 'card', 'upi', 'split', 'wallet'].includes(paymentMethod)) {
      res.status(400).json({ error: 'Please choose a valid payment method.' });
      return;
    }

    if (paymentMethod === 'wallet') {
      if (!customer || customer.walletBalance < evaluation.total) {
        res.status(400).json({ error: 'Customer store credit balance is insufficient for full wallet payment.' });
        return;
      }
      customer.walletBalance = Math.round((customer.walletBalance - evaluation.total) * 100) / 100;
    }

    const now = new Date().toISOString();
    const orderItems: OrderItem[] = [];
    let totalCost = 0;

    for (const item of itemsInput) {
      const product = productMap.get(item.productId)!;
      const qty = Math.floor(Number(item.quantity));
      const lineDisc = evaluation.lineDiscounts[product.id]?.discountAmount ?? 0;
      const gross = Math.round(product.sellingPrice * qty * 100) / 100;
      const finalLine = Math.max(0, Math.round((gross - lineDisc) * 100) / 100);
      totalCost = Math.round((totalCost + product.costPrice * qty) * 100) / 100;

      orderItems.push({
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        quantity: qty,
        unitPrice: product.sellingPrice,
        costPrice: product.costPrice,
        discountAmount: lineDisc,
        appliedPromoName: evaluation.lineDiscounts[product.id]?.promoName,
        finalLineTotal: finalLine,
        note: sanitizeText(item.note, 120) || undefined,
      });

      const prevStock = product.stock;
      product.stock = prevStock - qty;
      product.updatedAt = now;

      store.movements.unshift({
        id: `mov_${crypto.randomBytes(5).toString('hex')}`,
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        type: 'sale',
        quantityDelta: -qty,
        previousStock: prevStock,
        newStock: product.stock,
        reason: `POS Sale`,
        performedById: req.authUser!.id,
        performedByName: req.authUser!.name,
        createdAt: now,
      });
    }

    const netRevenue = Math.max(0, Math.round((evaluation.subtotal - evaluation.totalDiscount) * 100) / 100);
    const profit = Math.round((netRevenue - totalCost) * 100) / 100;

    const orderNumber = `ORD-2026-${1042 + store.orders.length}`;
    const order: Order = {
      id: `ord_${crypto.randomBytes(5).toString('hex')}`,
      orderNumber,
      customerId: customer?.id,
      customerName: customer ? customer.name : 'Walk-in Customer',
      cashierId: req.authUser!.id,
      cashierName: req.authUser!.name,
      items: orderItems,
      subtotal: evaluation.subtotal,
      promoDiscountTotal: evaluation.promoDiscountTotal,
      manualDiscountTotal: evaluation.manualDiscountTotal,
      manualDiscountReason: manualDiscountPercent > 0 ? manualDiscountReason : undefined,
      approvedByUserName: manualDiscountPercent > 0 ? req.authUser!.name : undefined,
      loyaltyDiscountTotal: evaluation.loyaltyDiscountTotal,
      pointsRedeemed: evaluation.pointsRedeemed,
      pointsEarned: evaluation.pointsEarned,
      appliedPromotionIds: evaluation.appliedPromotions.map((p) => p.id),
      appliedPromotionNames: evaluation.appliedPromotions.map((p) => p.name),
      couponCode: sanitizeText(req.body?.couponCode, 40).toUpperCase() || undefined,
      taxRate: store.settings.taxRatePercent,
      taxAmount: evaluation.taxAmount,
      total: evaluation.total,
      totalCost,
      profit,
      paymentMethod,
      splitPayments: Array.isArray(req.body?.splitPayments) ? req.body.splitPayments : undefined,
      paymentStatus: 'paid',
      orderStatus: 'completed',
      notes: sanitizeText(req.body?.notes, 240) || undefined,
      createdAt: now,
    };

    // Tag referenceId on newly created movements
    for (let i = 0; i < orderItems.length; i++) {
      if (store.movements[i]) {
        store.movements[i].referenceId = order.id;
        store.movements[i].reason = `POS Sale ${orderNumber}`;
      }
    }

    store.orders.unshift(order);

    // Update promotion metrics
    for (const ap of evaluation.appliedPromotions) {
      const promo = store.promotions.find((p) => p.id === ap.id);
      if (promo) {
        promo.usageCount += 1;
        promo.revenueGenerated = Math.round((promo.revenueGenerated + order.total) * 100) / 100;
        promo.discountCostTotal = Math.round((promo.discountCostTotal + ap.discountAmount) * 100) / 100;
      }
    }

    // Update customer loyalty & totals
    if (customer) {
      customer.orderCount += 1;
      customer.totalSpent = Math.round((customer.totalSpent + order.total) * 100) / 100;
      customer.loyaltyPoints = Math.max(0, customer.loyaltyPoints - evaluation.pointsRedeemed + evaluation.pointsEarned);
      customer.lastOrderAt = now;
      if (customer.totalSpent >= 1500) customer.loyaltyTier = 'platinum';
      else if (customer.totalSpent >= 800) customer.loyaltyTier = 'gold';
      else if (customer.totalSpent >= 350) customer.loyaltyTier = 'silver';
    }

    addAudit({
      actor: req.authUser!,
      action: 'order.completed',
      targetType: 'order',
      targetId: order.id,
      summary: `Completed POS sale ${orderNumber} (${store.settings.currencySymbol}${order.total.toFixed(2)}).`,
    });

    res.status(201).json({
      order: sanitizeOrderForRole(order, req.authUser!.role),
      products: store.products.map((p) => sanitizeProductForRole(p, req.authUser!.role)),
      customers: store.customers,
    });
  });

  app.post('/api/orders/:id/refund', requireAuth, requirePermission('orders:refund'), (req: AuthedRequest, res) => {
    const order = store.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (order.orderStatus === 'refunded') {
      res.status(400).json({ error: 'This order has already been refunded.' });
      return;
    }

    const reason = sanitizeText(req.body?.reason, 240);
    const refundToWallet = Boolean(req.body?.refundToWallet);
    const restockItems = req.body?.restockItems !== false;

    if (reason.length < 3) {
      res.status(400).json({ error: 'Please provide a reason for issuing this refund.' });
      return;
    }

    const now = new Date().toISOString();
    order.orderStatus = 'refunded';
    order.paymentStatus = 'refunded';
    order.refundReason = reason;
    order.refundedAt = now;

    if (restockItems) {
      for (const item of order.items) {
        const product = store.products.find((p) => p.id === item.productId);
        if (!product) continue;
        const prev = product.stock;
        product.stock = prev + item.quantity;
        product.updatedAt = now;
        store.movements.unshift({
          id: `mov_${crypto.randomBytes(5).toString('hex')}`,
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          type: 'return',
          quantityDelta: item.quantity,
          previousStock: prev,
          newStock: product.stock,
          reason: `Refund restock for ${order.orderNumber}: ${reason}`,
          referenceId: order.id,
          performedById: req.authUser!.id,
          performedByName: req.authUser!.name,
          createdAt: now,
        });
      }
    }

    if (order.customerId) {
      const customer = store.customers.find((c) => c.id === order.customerId);
      if (customer) {
        customer.loyaltyPoints = Math.max(0, customer.loyaltyPoints - order.pointsEarned + order.pointsRedeemed);
        customer.totalSpent = Math.max(0, Math.round((customer.totalSpent - order.total) * 100) / 100);
        if (refundToWallet) {
          customer.walletBalance = Math.round((customer.walletBalance + order.total) * 100) / 100;
        }
      }
    }

    addAudit({
      actor: req.authUser!,
      action: 'order.refunded',
      targetType: 'order',
      targetId: order.id,
      summary: `Refunded ${order.orderNumber} (${store.settings.currencySymbol}${order.total.toFixed(2)})${refundToWallet ? ' to customer wallet' : ''}.`,
    });

    res.json({ order: sanitizeOrderForRole(order, req.authUser!.role) });
  });

  // ---------------- CUSTOMERS & SUPPLIERS ----------------
  app.post('/api/customers', requireAuth, requirePermission('customers:write'), (req: AuthedRequest, res) => {
    const name = sanitizeText(req.body?.name, 100);
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const phone = sanitizeText(req.body?.phone, 40);
    if (!name || !isValidEmail(email)) {
      res.status(400).json({ error: 'Customer name and valid email are required.' });
      return;
    }

    const customer: Customer = {
      id: `cust_${crypto.randomBytes(5).toString('hex')}`,
      name,
      email,
      phone: phone || '—',
      segment: (req.body?.segment as Customer['segment']) || 'new',
      loyaltyTier: (req.body?.loyaltyTier as Customer['loyaltyTier']) || 'bronze',
      loyaltyPoints: Math.max(0, Math.floor(Number(req.body?.loyaltyPoints ?? 50))),
      walletBalance: Math.max(0, Number(req.body?.walletBalance ?? 0)),
      totalSpent: 0,
      orderCount: 0,
      notes: sanitizeText(req.body?.notes, 300),
      createdAt: new Date().toISOString(),
    };
    store.customers.unshift(customer);

    addAudit({
      actor: req.authUser!,
      action: 'customer.created',
      targetType: 'customer',
      targetId: customer.id,
      summary: `Added customer ${customer.name}.`,
    });

    res.status(201).json({ customer });
  });

  app.patch('/api/customers/:id', requireAuth, requirePermission('customers:write'), (req: AuthedRequest, res) => {
    const customer = store.customers.find((c) => c.id === req.params.id);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    if (req.body?.name) customer.name = sanitizeText(req.body.name, 100);
    if (req.body?.phone) customer.phone = sanitizeText(req.body.phone, 40);
    if (req.body?.notes !== undefined) customer.notes = sanitizeText(req.body.notes, 300);
    if (req.body?.segment) customer.segment = req.body.segment;
    if (req.body?.loyaltyTier) customer.loyaltyTier = req.body.loyaltyTier;
    res.json({ customer });
  });

  app.post('/api/suppliers', requireAuth, requirePermission('suppliers:write'), (req: AuthedRequest, res) => {
    const name = sanitizeText(req.body?.name, 100);
    const contactName = sanitizeText(req.body?.contactName, 80);
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    if (!name || !isValidEmail(email)) {
      res.status(400).json({ error: 'Supplier name and valid email are required.' });
      return;
    }
    const supplier: Supplier = {
      id: `sup_${crypto.randomBytes(5).toString('hex')}`,
      name,
      contactName: contactName || name,
      email,
      phone: sanitizeText(req.body?.phone, 40) || '—',
      address: sanitizeText(req.body?.address, 180) || '—',
      paymentTerms: sanitizeText(req.body?.paymentTerms, 40) || 'Net 30',
      leadTimeDays: Math.max(1, Math.floor(Number(req.body?.leadTimeDays ?? 7))),
      balanceOwed: Math.max(0, Number(req.body?.balanceOwed ?? 0)),
      notes: sanitizeText(req.body?.notes, 300),
      createdAt: new Date().toISOString(),
    };
    store.suppliers.unshift(supplier);
    addAudit({
      actor: req.authUser!,
      action: 'supplier.created',
      targetType: 'supplier',
      targetId: supplier.id,
      summary: `Added supplier ${supplier.name}.`,
    });
    res.status(201).json({ supplier });
  });

  // ---------------- PROMOTIONS ----------------
  app.post('/api/promotions', requireAuth, requirePermission('promotions:write'), (req: AuthedRequest, res) => {
    const name = sanitizeText(req.body?.name, 100);
    const description = sanitizeText(req.body?.description, 260);
    const type = sanitizeText(req.body?.type, 20) as Promotion['type'];
    const scope = sanitizeText(req.body?.scope, 30) as Promotion['scope'];
    const value = Math.max(0, Number(req.body?.value ?? 0));

    if (!name || !['percentage', 'fixed', 'bxgy', 'quantity', 'bundle'].includes(type)) {
      res.status(400).json({ error: 'Promotion name and valid offer type are required.' });
      return;
    }
    if (type === 'percentage' && value > 75) {
      res.status(400).json({ error: 'Percentage discounts cannot exceed 75%.' });
      return;
    }

    const couponCode = req.body?.couponCode ? sanitizeText(req.body.couponCode, 30).toUpperCase() : undefined;
    if (couponCode && store.promotions.some((p) => p.couponCode?.toUpperCase() === couponCode && p.status !== 'archived')) {
      res.status(400).json({ error: `Coupon code "${couponCode}" is already in use.` });
      return;
    }

    const promo: Promotion = {
      id: `promo_${crypto.randomBytes(5).toString('hex')}`,
      name,
      description: description || `${name} promotional campaign`,
      type,
      scope: scope || 'store',
      status: (req.body?.status as Promotion['status']) || 'active',
      value,
      couponCode,
      autoApply: req.body?.autoApply !== undefined ? Boolean(req.body.autoApply) : !couponCode,
      stackable: Boolean(req.body?.stackable),
      priority: Math.max(1, Math.min(100, Number(req.body?.priority ?? 60))),
      minOrderValue: Math.max(0, Number(req.body?.minOrderValue ?? 0)),
      minQuantity: req.body?.minQuantity ? Math.max(2, Number(req.body.minQuantity)) : undefined,
      buyQty: req.body?.buyQty ? Math.max(1, Number(req.body.buyQty)) : undefined,
      getQty: req.body?.getQty ? Math.max(1, Number(req.body.getQty)) : undefined,
      targetCategory: req.body?.targetCategory ? sanitizeText(req.body.targetCategory, 60) : undefined,
      targetProductIds: Array.isArray(req.body?.targetProductIds) ? req.body.targetProductIds : undefined,
      bundleProductIds: Array.isArray(req.body?.bundleProductIds) ? req.body.bundleProductIds : undefined,
      targetTiers: Array.isArray(req.body?.targetTiers) ? req.body.targetTiers : undefined,
      weekendOnly: Boolean(req.body?.weekendOnly),
      oneTimePerCustomer: Boolean(req.body?.oneTimePerCustomer),
      usageLimit: req.body?.usageLimit ? Math.max(1, Number(req.body.usageLimit)) : undefined,
      usageCount: 0,
      revenueGenerated: 0,
      discountCostTotal: 0,
      startDate: req.body?.startDate || new Date().toISOString(),
      endDate: req.body?.endDate || new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(),
      createdBy: req.authUser!.name,
      createdAt: new Date().toISOString(),
    };

    store.promotions.unshift(promo);
    addAudit({
      actor: req.authUser!,
      action: 'promotion.created',
      targetType: 'promotion',
      targetId: promo.id,
      summary: `Created promotion "${promo.name}" (${promo.status}).`,
    });

    res.status(201).json({ promotion: promo });
  });

  app.patch('/api/promotions/:id', requireAuth, requirePermission('promotions:write'), (req: AuthedRequest, res) => {
    const promo = store.promotions.find((p) => p.id === req.params.id);
    if (!promo) {
      res.status(404).json({ error: 'Promotion not found.' });
      return;
    }
    if (req.body?.status && ['draft', 'scheduled', 'active', 'paused', 'expired', 'archived'].includes(req.body.status)) {
      promo.status = req.body.status;
    }
    if (req.body?.name) promo.name = sanitizeText(req.body.name, 100);
    if (req.body?.description) promo.description = sanitizeText(req.body.description, 260);
    if (typeof req.body?.stackable === 'boolean') promo.stackable = req.body.stackable;

    addAudit({
      actor: req.authUser!,
      action: 'promotion.updated',
      targetType: 'promotion',
      targetId: promo.id,
      summary: `Updated promotion "${promo.name}" -> status: ${promo.status}.`,
    });
    res.json({ promotion: promo });
  });

  // ---------------- SETTINGS & TEAM ----------------
  app.patch('/api/settings', requireAuth, requirePermission('settings:write'), (req: AuthedRequest, res) => {
    const s = store.settings;
    if (req.body?.businessName) s.businessName = sanitizeText(req.body.businessName, 100);
    if (req.body?.email && isValidEmail(String(req.body.email))) s.email = sanitizeText(req.body.email, 120);
    if (req.body?.phone) s.phone = sanitizeText(req.body.phone, 40);
    if (req.body?.address) s.address = sanitizeText(req.body.address, 180);
    if (req.body?.currencySymbol) s.currencySymbol = sanitizeText(req.body.currencySymbol, 5);
    if (req.body?.currencyCode) s.currencyCode = sanitizeText(req.body.currencyCode, 5).toUpperCase();
    if (typeof req.body?.taxRatePercent === 'number') s.taxRatePercent = Math.max(0, Math.min(35, req.body.taxRatePercent));
    if (typeof req.body?.manualDiscountApprovalThresholdPercent === 'number') {
      s.manualDiscountApprovalThresholdPercent = Math.max(0, Math.min(50, req.body.manualDiscountApprovalThresholdPercent));
    }
    if (typeof req.body?.loyaltyEnabled === 'boolean') s.loyaltyEnabled = req.body.loyaltyEnabled;
    if (typeof req.body?.lowStockEmailAlerts === 'boolean') s.lowStockEmailAlerts = req.body.lowStockEmailAlerts;
    if (typeof req.body?.dailySummaryAlerts === 'boolean') s.dailySummaryAlerts = req.body.dailySummaryAlerts;
    if (typeof req.body?.onboardingCompleted === 'boolean') s.onboardingCompleted = req.body.onboardingCompleted;
    if (req.body?.receiptFooter !== undefined) s.receiptFooter = sanitizeText(req.body.receiptFooter, 240);

    addAudit({
      actor: req.authUser!,
      action: 'settings.updated',
      targetType: 'settings',
      summary: `Updated business & policy settings.`,
    });

    res.json({ settings: s });
  });

  app.patch('/api/users/:id/role', requireAuth, requirePermission('users:manage'), (req: AuthedRequest, res) => {
    const target = store.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }
    const nextRole = sanitizeText(req.body?.role, 20) as UserRole;
    if (!['admin', 'manager', 'cashier', 'viewer'].includes(nextRole)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    if (target.id === req.authUser!.id && nextRole !== 'admin') {
      res.status(400).json({ error: 'You cannot downgrade your own active Admin role.' });
      return;
    }
    const prevRole = target.role;
    target.role = nextRole;

    addAudit({
      actor: req.authUser!,
      action: 'user.role_changed',
      targetType: 'user',
      targetId: target.id,
      summary: `Changed ${target.name}'s role from ${prevRole} to ${nextRole}.`,
    });

    res.json({ user: toPublicUser(target) });
  });

  // ---------------- INVENTORY ASSISTANT ----------------
  app.post('/api/assistant', requireAuth, requirePermission('assistant:use'), async (req: AuthedRequest, res) => {
    const rate = assistantLimiter.check(`ai:${req.authUser!.id}`);
    if (!rate.allowed) {
      res.status(429).json({ error: `Assistant rate limit reached. Please wait ${rate.retryAfterSec}s.` });
      return;
    }

    const prompt = sanitizeText(req.body?.prompt, 600);
    if (!prompt) {
      res.status(400).json({ error: 'Please enter a question for the Inventory Assistant.' });
      return;
    }

    const history = Array.isArray(req.body?.history)
      ? (req.body.history as Array<{ role: 'user' | 'assistant'; text: string }>).slice(-8)
      : [];

    try {
      const result = await queryInventoryAssistant({
        prompt,
        history,
        store,
        userRole: req.authUser!.role,
      });
      res.json(result);
    } catch (err) {
      console.error('Assistant error:', err);
      res.status(502).json({
        error: 'The AI assistant encountered an issue reaching the language model. Please verify your Gemini API key or try again shortly.',
      });
    }
  });

  // ---------------- VITE / STATIC SERVING ----------------
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kestrel Inventory & POS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
