import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  hasPermission,
  validatePasswordStrength,
  sanitizeCsvCell,
} from '../server/security.ts';
import { evaluateCartPricing } from '../server/promotions.ts';
import { createInitialStore } from '../server/store.ts';

test('Password hashing uses unique salts and verifies accurately', () => {
  const hash1 = hashPassword('SecurePass123');
  const hash2 = hashPassword('SecurePass123');
  assert.notEqual(hash1, hash2);
  assert.equal(verifyPassword('SecurePass123', hash1), true);
  assert.equal(verifyPassword('WrongPass123', hash1), false);
  assert.equal(verifyPassword('SecurePass123', null), false);
});

test('Password strength validation enforces length and character mix', () => {
  assert.equal(validatePasswordStrength('short1').valid, false);
  assert.equal(validatePasswordStrength('alllettersonly').valid, false);
  assert.equal(validatePasswordStrength('Kestrel2026').valid, true);
});

test('Signed session tokens verify integrity and reject tampering', () => {
  const token = signSessionToken({ userId: 'usr_admin', role: 'admin' }, 60_000);
  const payload = verifySessionToken(token);
  assert.ok(payload);
  assert.equal(payload.userId, 'usr_admin');
  assert.equal(payload.role, 'admin');

  const tampered = `${token.slice(0, -2)}xx`;
  assert.equal(verifySessionToken(tampered), null);

  const expiredToken = signSessionToken({ userId: 'usr_admin', role: 'admin' }, -1000);
  assert.equal(verifySessionToken(expiredToken), null);
});

test('RBAC permissions enforce strict separation across roles', () => {
  assert.equal(hasPermission('admin', 'users:manage'), true);
  assert.equal(hasPermission('manager', 'users:manage'), false);
  assert.equal(hasPermission('manager', 'orders:refund'), true);
  assert.equal(hasPermission('cashier', 'pos:sell'), true);
  assert.equal(hasPermission('cashier', 'orders:refund'), false);
  assert.equal(hasPermission('cashier', 'products:view_cost'), false);
  assert.equal(hasPermission('viewer', 'pos:sell'), false);
  assert.equal(hasPermission('viewer', 'reports:view'), true);
});

test('Promotion engine applies bundle deal and prevents stacking incompatible offers', () => {
  const store = createInitialStore();
  const result = evaluateCartPricing({
    items: [
      { productId: 'prd_1', quantity: 1 }, // $189
      { productId: 'prd_2', quantity: 1 }, // $64
    ],
    products: store.products,
    promotions: store.promotions,
    orders: store.orders,
    customer: store.customers[0], // Platinum
    settings: store.settings,
  });

  assert.equal(result.subtotal, 253);
  assert.equal(result.promoDiscountTotal, 20);
  assert.equal(result.appliedPromotions[0]?.name, 'Brew Master Bundle');
  assert.equal(result.total, 252.81);
});

test('Promotion engine enforces quantity tiers, coupon errors, and minimum selling price floor', () => {
  const store = createInitialStore();

  // Expired coupon feedback
  const expiredCheck = evaluateCartPricing({
    items: [{ productId: 'prd_5', quantity: 4 }],
    products: store.products,
    promotions: store.promotions,
    orders: store.orders,
    couponCode: 'DIWALI15',
    settings: store.settings,
  });
  assert.ok(expiredCheck.couponError?.includes('expired'));
  assert.equal(expiredCheck.promoDiscountTotal, 19.2); // Quantity tier still applies

  // Minimum selling price protection against aggressive manual discount
  const minPriceCheck = evaluateCartPricing({
    items: [{ productId: 'prd_5', quantity: 2 }], // sellingPrice $32, minSellingPrice $22 -> max $20 discount
    products: store.products,
    promotions: store.promotions,
    orders: store.orders,
    manualDiscountPercent: 75,
    managerApproved: true,
    settings: store.settings,
  });
  assert.equal(minPriceCheck.totalDiscount, 20);
  assert.ok(minPriceCheck.warnings.length > 0);
});

test('Manual discount above threshold requires manager approval', () => {
  const store = createInitialStore();
  const res = evaluateCartPricing({
    items: [{ productId: 'prd_3', quantity: 1 }],
    products: store.products,
    promotions: store.promotions,
    orders: store.orders,
    manualDiscountPercent: 20,
    managerApproved: false,
    settings: store.settings,
  });
  assert.equal(res.requiresManagerApproval, true);
  assert.equal(res.manualDiscountTotal, 0);
});

test('CSV export neutralizes formula injection characters', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(sanitizeCsvCell('Normal Name'), '"Normal Name"');
});
