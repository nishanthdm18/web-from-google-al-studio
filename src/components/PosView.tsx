import React, { useEffect, useMemo, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  CreditCard,
  Download,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  ShoppingCart,
  Tag,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  BusinessSettings,
  Customer,
  Order,
  PaymentMethod,
  Product,
  PromotionEvaluationResult,
  PublicUser,
} from '../types/domain';
import { api } from '../services/api';
import { Modal, ProductThumbnail, formatDateTime, formatMoney } from './ui/Primitives';

interface CartLine {
  productId: string;
  quantity: number;
  note?: string;
}

export function PosView({
  user,
  products,
  customers,
  settings,
  onOrderCompleted,
  onCustomerAdded,
  onToast,
}: {
  user: PublicUser;
  products: Product[];
  customers: Customer[];
  settings: BusinessSettings;
  onOrderCompleted: (order: Order, nextProducts: Product[], nextCustomers: Customer[]) => void;
  onCustomerAdded: (c: Customer) => void;
  onToast: (tone: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [lastRemoved, setLastRemoved] = useState<CartLine | null>(null);
  const [customerId, setCustomerId] = useState<string>('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [removedPromoIds, setRemovedPromoIds] = useState<string[]>([]);
  const [manualDiscountPercent, setManualDiscountPercent] = useState(0);
  const [manualDiscountReason, setManualDiscountReason] = useState('');
  const [redeemPoints, setRedeemPoints] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('card');
  const [orderNotes, setOrderNotes] = useState('');
  const [overrideNegativeStock, setOverrideNegativeStock] = useState(false);

  const [evaluation, setEvaluation] = useState<PromotionEvaluationResult | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustEmail, setNewCustEmail] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  const sym = settings.currencySymbol;
  const canOverrideStock = user.permissions.includes('pos:override_stock');
  const canApproveDiscount = user.permissions.includes('pos:approve_discount');

  const activeProducts = useMemo(
    () => products.filter((p) => p.status === 'active'),
    [products],
  );
  const categories = useMemo(
    () => Array.from(new Set(activeProducts.map((p) => p.category))).sort(),
    [activeProducts],
  );

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.sku.toLowerCase().includes(q) &&
        !p.barcode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [activeProducts, search, category]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) ?? null,
    [customers, customerId],
  );

  // Server-authoritative cart pricing & offer evaluation
  useEffect(() => {
    if (cart.length === 0) {
      setEvaluation(null);
      return;
    }
    let cancelled = false;
    api
      .previewPos({
        items: cart,
        customerId: customerId || undefined,
        couponCode: appliedCoupon || undefined,
        manualDiscountPercent,
        manualDiscountReason,
        redeemPoints,
        removedPromotionIds: removedPromoIds,
      })
      .then((res) => {
        if (!cancelled) setEvaluation(res.evaluation);
      })
      .catch(() => {
        // Ignore transient preview errors
      });
    return () => {
      cancelled = true;
    };
  }, [cart, customerId, appliedCoupon, manualDiscountPercent, manualDiscountReason, redeemPoints, removedPromoIds]);

  function addToCart(product: Product) {
    if (product.stock <= 0 && !overrideNegativeStock) {
      onToast('warning', `${product.name} is out of stock.`);
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.productId === product.id);
      if (existing) {
        if (existing.quantity + 1 > product.stock && !overrideNegativeStock) {
          onToast('warning', `Only ${product.stock} units available for ${product.name}.`);
          return prev;
        }
        return prev.map((c) =>
          c.productId === product.id ? { ...c, quantity: c.quantity + 1 } : c,
        );
      }
      return [...prev, { productId: product.id, quantity: 1 }];
    });
  }

  function handleBarcodeEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = activeProducts.find(
      (p) => p.sku.toLowerCase() === q || p.barcode.toLowerCase() === q,
    );
    if (exact) {
      e.preventDefault();
      addToCart(exact);
      setSearch('');
    }
  }

  function updateQty(productId: string, delta: number) {
    const prod = products.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.productId !== productId) return c;
          const next = c.quantity + delta;
          if (next <= 0) {
            setLastRemoved(c);
            return null;
          }
          if (prod && next > prod.stock && !overrideNegativeStock) {
            onToast('warning', `Only ${prod.stock} units available.`);
            return c;
          }
          return { ...c, quantity: next };
        })
        .filter((x): x is CartLine => x !== null),
    );
  }

  async function handleCheckout() {
    if (cart.length === 0) return;
    setCheckingOut(true);
    try {
      const res = await api.checkoutPos({
        items: cart,
        customerId: customerId || undefined,
        couponCode: appliedCoupon || undefined,
        manualDiscountPercent,
        manualDiscountReason,
        redeemPoints,
        removedPromotionIds: removedPromoIds,
        paymentMethod,
        notes: orderNotes,
        overrideNegativeStock,
      });
      onOrderCompleted(res.order, res.products, res.customers);
      setReceiptOrder(res.order);
      setCart([]);
      setAppliedCoupon('');
      setCouponInput('');
      setRemovedPromoIds([]);
      setManualDiscountPercent(0);
      setManualDiscountReason('');
      setRedeemPoints(0);
      setOrderNotes('');
      onToast('success', `Sale ${res.order.orderNumber} completed!`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setCheckingOut(false);
    }
  }

  async function handleQuickAddCustomer(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.createCustomer({
        name: newCustName,
        email: newCustEmail,
        phone: newCustPhone,
      });
      onCustomerAdded(res.customer);
      setCustomerId(res.customer.id);
      setQuickCustOpen(false);
      setNewCustName('');
      setNewCustEmail('');
      setNewCustPhone('');
      onToast('success', `Customer ${res.customer.name} added & selected.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not add customer.');
    }
  }

  function downloadReceiptTxt(order: Order) {
    const lines = [
      settings.businessName,
      settings.address,
      `Order: ${order.orderNumber}`,
      `Date: ${formatDateTime(order.createdAt)}`,
      `Customer: ${order.customerName}`,
      `Cashier: ${order.cashierName}`,
      '----------------------------------------',
      ...order.items.map(
        (it) =>
          `${it.quantity}x ${it.productName} (${it.sku}) - ${formatMoney(it.finalLineTotal, sym)}${
            it.appliedPromoName ? ` [${it.appliedPromoName}]` : ''
          }`,
      ),
      '----------------------------------------',
      `Subtotal: ${formatMoney(order.subtotal, sym)}`,
      `Promo Savings: -${formatMoney(order.promoDiscountTotal, sym)}`,
      order.manualDiscountTotal > 0 ? `Manual Discount: -${formatMoney(order.manualDiscountTotal, sym)}` : '',
      order.loyaltyDiscountTotal > 0 ? `Loyalty Redeemed: -${formatMoney(order.loyaltyDiscountTotal, sym)}` : '',
      `${settings.taxName} (${order.taxRate}%): ${formatMoney(order.taxAmount, sym)}`,
      `TOTAL PAID (${order.paymentMethod.toUpperCase()}): ${formatMoney(order.total, sym)}`,
      order.pointsEarned > 0 ? `Loyalty Points Earned: +${order.pointsEarned} pts` : '',
      '',
      settings.receiptFooter,
    ].filter(Boolean);

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${order.orderNumber}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Point of Sale
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Scan SKU/barcode or tap products to build an order. Best eligible offers apply automatically.
          </p>
        </div>

        {canOverrideStock && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={overrideNegativeStock}
              onChange={(e) => setOverrideNegativeStock(e.target.checked)}
            />
            Allow backorder / negative stock override
          </label>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Product Picker */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="relative">
              <Barcode className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                placeholder="Search product name or scan SKU / barcode + press Enter..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-2 focus:outline-indigo-600"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setCategory('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  category === 'all'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                All Items
              </button>
              {categories.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                    category === c
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {visibleProducts.map((p) => {
              const outOfStock = p.stock <= 0 && !overrideNegativeStock;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => addToCart(p)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 hover:border-indigo-400 dark:hover:border-indigo-600 transition-colors disabled:opacity-50 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <ProductThumbnail
                      name={p.name}
                      category={p.category}
                      imageUrl={p.imageUrl}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                        {p.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">{p.sku}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatMoney(p.sellingPrice, sym)}
                    </span>
                    <span
                      className={`text-[11px] font-medium tabular-nums ${
                        p.stock <= 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : p.stock <= p.reorderLevel
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {p.stock} left
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Active Cart & Checkout */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 lg:sticky lg:top-20">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Current Sale ({cart.reduce((s, c) => s + c.quantity, 0)} items)
              </h2>
            </div>
            {lastRemoved && (
              <button
                type="button"
                onClick={() => {
                  setCart((prev) => [...prev, lastRemoved]);
                  setLastRemoved(null);
                }}
                className="text-xs text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 hover:underline"
              >
                <RotateCcw className="h-3 w-3" /> Undo remove
              </button>
            )}
          </div>

          {/* Customer Selector */}
          <div className="flex items-center gap-2">
            <select
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setRedeemPoints(0);
              }}
              aria-label="Select customer"
              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="">Walk-in Customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.loyaltyTier.toUpperCase()} · {c.loyaltyPoints} pts)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setQuickCustOpen(true)}
              title="Quick add customer"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <UserPlus className="h-4 w-4" />
            </button>
          </div>

          {selectedCustomer && (
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs flex items-center justify-between">
              <div>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCustomer.loyaltyTier.toUpperCase()} Member
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {' '}
                  · {selectedCustomer.loyaltyPoints} pts · Wallet {formatMoney(selectedCustomer.walletBalance, sym)}
                </span>
              </div>
              {settings.loyaltyEnabled && selectedCustomer.loyaltyPoints > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setRedeemPoints((prev) =>
                      prev > 0 ? 0 : Math.min(selectedCustomer.loyaltyPoints, 500),
                    )
                  }
                  className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline"
                >
                  {redeemPoints > 0 ? 'Remove pts' : 'Redeem pts'}
                </button>
              )}
            </div>
          )}

          {/* Cart Items */}
          {cart.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              Select products on the left or scan a SKU barcode to start an order.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto pr-1">
              {cart.map((line) => {
                const prod = products.find((p) => p.id === line.productId);
                if (!prod) return null;
                const lineDisc = evaluation?.lineDiscounts[prod.id]?.discountAmount ?? 0;
                const linePromo = evaluation?.lineDiscounts[prod.id]?.promoName;
                const gross = prod.sellingPrice * line.quantity;

                return (
                  <div key={line.productId} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {prod.name}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {formatMoney(prod.sellingPrice, sym)} each
                        {linePromo && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-sans ml-1.5">
                            · {linePromo}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateQty(prod.id, -1)}
                        aria-label="Decrease quantity"
                        className="h-6 w-6 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-mono tabular-nums font-medium">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQty(prod.id, 1)}
                        aria-label="Increase quantity"
                        className="h-6 w-6 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>

                    <div className="text-right font-mono tabular-nums w-20 shrink-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatMoney(Math.max(0, gross - lineDisc), sym)}
                      </div>
                      {lineDisc > 0 && (
                        <div className="text-[10px] text-slate-400 line-through">
                          {formatMoney(gross, sym)}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setLastRemoved(line);
                        setCart((prev) => prev.filter((c) => c.productId !== prod.id));
                      }}
                      aria-label="Remove item"
                      className="text-slate-400 hover:text-rose-600 p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Coupon & Manual Discount */}
          {cart.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Tag className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Coupon code (e.g. WELCOME10)"
                    className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setAppliedCoupon(couponInput.trim().toUpperCase())}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Apply
                </button>
                {appliedCoupon && (
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCoupon('');
                      setCouponInput('');
                    }}
                    className="text-xs text-slate-400 hover:text-rose-600"
                  >
                    Clear
                  </button>
                )}
              </div>

              {evaluation?.couponError && (
                <div className="text-xs text-rose-600 dark:text-rose-400">
                  {evaluation.couponError}
                </div>
              )}

              {evaluation && evaluation.appliedPromotions.length > 0 && (
                <div className="space-y-1">
                  {evaluation.appliedPromotions.map((ap) => (
                    <div
                      key={ap.id}
                      className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40 px-2.5 py-1.5 rounded-lg"
                    >
                      <span>
                        Offer: <strong>{ap.name}</strong> (-{formatMoney(ap.discountAmount, sym)})
                      </span>
                      <button
                        type="button"
                        onClick={() => setRemovedPromoIds((prev) => [...prev, ap.id])}
                        title="Remove applied offer"
                        className="text-emerald-700/70 hover:text-rose-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Manual Discount */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Manual %</label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={manualDiscountPercent}
                    onChange={(e) => setManualDiscountPercent(Math.max(0, Number(e.target.value)))}
                    className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Discount Reason {manualDiscountPercent > 0 ? '*' : '(optional)'}
                  </label>
                  <input
                    type="text"
                    value={manualDiscountReason}
                    onChange={(e) => setManualDiscountReason(e.target.value)}
                    placeholder="Price match / goodwill"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              {evaluation?.requiresManagerApproval && !canApproveDiscount && (
                <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 rounded-lg">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>
                    Discounts over {settings.manualDiscountApprovalThresholdPercent}% require Manager/Admin approval.
                  </span>
                </div>
              )}

              {evaluation?.warnings.map((w, i) => (
                <div key={i} className="text-[11px] text-amber-700 dark:text-amber-400">
                  {w}
                </div>
              ))}

              {/* Totals Summary */}
              {evaluation && (
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">{formatMoney(evaluation.subtotal, sym)}</span>
                  </div>
                  {evaluation.promoDiscountTotal > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                      <span>Promotions & Bundles</span>
                      <span className="font-mono tabular-nums">-{formatMoney(evaluation.promoDiscountTotal, sym)}</span>
                    </div>
                  )}
                  {evaluation.manualDiscountTotal > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                      <span>Manual Discount</span>
                      <span className="font-mono tabular-nums">-{formatMoney(evaluation.manualDiscountTotal, sym)}</span>
                    </div>
                  )}
                  {evaluation.loyaltyDiscountTotal > 0 && (
                    <div className="flex justify-between text-indigo-600 dark:text-indigo-400">
                      <span>Loyalty Points ({evaluation.pointsRedeemed} pts)</span>
                      <span className="font-mono tabular-nums">-{formatMoney(evaluation.loyaltyDiscountTotal, sym)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>{settings.taxName} ({settings.taxRatePercent}%)</span>
                    <span className="font-mono tabular-nums">{formatMoney(evaluation.taxAmount, sym)}</span>
                  </div>
                  <div className="flex justify-between text-base font-semibold text-slate-900 dark:text-slate-100 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <span>Total Due</span>
                    <span className="font-mono tabular-nums">{formatMoney(evaluation.total, sym)}</span>
                  </div>
                  {evaluation.pointsEarned > 0 && (
                    <div className="text-[11px] text-indigo-600 dark:text-indigo-400 text-right">
                      Customer earns +{evaluation.pointsEarned} loyalty points
                    </div>
                  )}
                </div>
              )}

              {/* Payment Method */}
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1.5">
                  Payment Method
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['card', 'cash', 'upi', 'wallet'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={m === 'wallet' && !selectedCustomer}
                      onClick={() => setPaymentMethod(m)}
                      className={`py-2 px-2 rounded-lg text-xs font-medium border uppercase transition-colors disabled:opacity-40 ${
                        paymentMethod === m
                          ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={checkingOut || !evaluation}
                onClick={handleCheckout}
                className="w-full py-3 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <CreditCard className="h-4 w-4" />
                {checkingOut
                  ? 'Completing sale...'
                  : `Complete Sale · ${formatMoney(evaluation?.total ?? 0, sym)}`}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Receipt / Invoice Modal */}
      <Modal
        open={Boolean(receiptOrder)}
        onClose={() => setReceiptOrder(null)}
        title="Sale Receipt & Invoice"
        subtitle={receiptOrder ? `${receiptOrder.orderNumber} · ${formatDateTime(receiptOrder.createdAt)}` : undefined}
        maxWidth="max-w-md"
      >
        {receiptOrder && (
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Payment received via {receiptOrder.paymentMethod.toUpperCase()}. Inventory updated.</span>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-xs space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
              <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
                <div className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                  {settings.businessName}
                </div>
                <div className="text-[11px] text-slate-500">{settings.address}</div>
                <div className="text-[11px] text-slate-500 mt-1 font-mono">{receiptOrder.orderNumber}</div>
              </div>

              <div className="space-y-1.5">
                {receiptOrder.items.map((it) => (
                  <div key={it.productId} className="flex justify-between gap-2">
                    <div>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {it.quantity}× {it.productName}
                      </span>
                      {it.appliedPromoName && (
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          {it.appliedPromoName} (-{formatMoney(it.discountAmount, sym)})
                        </div>
                      )}
                    </div>
                    <span className="font-mono tabular-nums">{formatMoney(it.finalLineTotal, sym)}</span>
                  </div>
                ))}
              </div>

              <div className="border-t border-dashed border-slate-300 dark:border-slate-700 pt-2.5 space-y-1">
                <div className="flex justify-between text-slate-500">
                  <span>Subtotal</span>
                  <span className="font-mono">{formatMoney(receiptOrder.subtotal, sym)}</span>
                </div>
                {receiptOrder.promoDiscountTotal > 0 && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Promo Savings</span>
                    <span className="font-mono">-{formatMoney(receiptOrder.promoDiscountTotal, sym)}</span>
                  </div>
                )}
                {receiptOrder.loyaltyDiscountTotal > 0 && (
                  <div className="flex justify-between text-indigo-600 dark:text-indigo-400">
                    <span>Loyalty Redeemed</span>
                    <span className="font-mono">-{formatMoney(receiptOrder.loyaltyDiscountTotal, sym)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-500">
                  <span>{settings.taxName}</span>
                  <span className="font-mono">{formatMoney(receiptOrder.taxAmount, sym)}</span>
                </div>
                <div className="flex justify-between font-semibold text-sm text-slate-900 dark:text-slate-100 pt-1">
                  <span>Total Paid</span>
                  <span className="font-mono">{formatMoney(receiptOrder.total, sym)}</span>
                </div>
              </div>

              <p className="text-[11px] text-center text-slate-500 pt-2 border-t border-dashed border-slate-300 dark:border-slate-700">
                {settings.receiptFooter}
              </p>
            </div>

            <div className="flex items-center gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Printer className="h-3.5 w-3.5" /> Print Receipt
              </button>
              <button
                type="button"
                onClick={() => downloadReceiptTxt(receiptOrder)}
                className="flex-1 py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                <Download className="h-3.5 w-3.5" /> Download
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Quick Add Customer Modal */}
      <Modal
        open={quickCustOpen}
        onClose={() => setQuickCustOpen(false)}
        title="Quick Add Customer"
        subtitle="Enroll in loyalty rewards immediately."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleQuickAddCustomer} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={newCustName}
              onChange={(e) => setNewCustName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Email *</label>
            <input
              type="email"
              required
              value={newCustEmail}
              onChange={(e) => setNewCustEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Phone</label>
            <input
              type="tel"
              value={newCustPhone}
              onChange={(e) => setNewCustPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQuickCustOpen(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
            >
              Save & Select
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
