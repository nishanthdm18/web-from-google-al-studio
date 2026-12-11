import React, { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  Receipt,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { BusinessSettings, Order, PublicUser } from '../types/domain';
import { api } from '../services/api';
import {
  EmptyState,
  Modal,
  StatusIndicator,
  formatDateTime,
  formatMoney,
} from './ui/Primitives';

export function OrdersView({
  user,
  orders,
  settings,
  initialFilter,
  onOrderUpdated,
  onToast,
}: {
  user: PublicUser;
  orders: Order[];
  settings: BusinessSettings;
  initialFilter?: string;
  onOrderUpdated: (order: Order) => void;
  onToast: (tone: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialFilter || 'all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const [refundOpen, setRefundOpen] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [refundToWallet, setRefundToWallet] = useState(false);
  const [restockItems, setRestockItems] = useState(true);
  const [processing, setProcessing] = useState(false);

  const sym = settings.currencySymbol;
  const canRefund = user.permissions.includes('orders:refund');
  const canViewProfit = user.permissions.includes('reports:view_profit');

  useEffect(() => {
    if (initialFilter) setStatusFilter(initialFilter);
  }, [initialFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.orderStatus !== statusFilter) return false;
      if (paymentFilter !== 'all' && o.paymentMethod !== paymentFilter) return false;
      if (
        q &&
        !o.orderNumber.toLowerCase().includes(q) &&
        !o.customerName.toLowerCase().includes(q) &&
        !o.cashierName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [orders, search, statusFilter, paymentFilter]);

  async function handleRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder) return;
    setProcessing(true);
    try {
      const res = await api.refundOrder(selectedOrder.id, {
        reason: refundReason,
        refundToWallet,
        restockItems,
      });
      onOrderUpdated(res.order);
      setSelectedOrder(res.order);
      setRefundOpen(false);
      setRefundReason('');
      onToast('success', `Refund processed for ${res.order.orderNumber}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to process refund.');
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Orders & Sales History
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Inspect itemized receipts, applied promotions, staff attributions, and handle refunds safely.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, customer, or cashier..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3.5 py-2 text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by order status"
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
        >
          <option value="all">All Order Statuses</option>
          <option value="completed">Completed</option>
          <option value="pending">Pending</option>
          <option value="refunded">Refunded</option>
        </select>
        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value)}
          aria-label="Filter by payment method"
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
        >
          <option value="all">All Payment Methods</option>
          <option value="card">Card</option>
          <option value="cash">Cash</option>
          <option value="upi">UPI / Digital</option>
          <option value="wallet">Store Wallet</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No orders match those filters"
          description="Adjust your search or status filters to view historical transactions."
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Order #</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Customer</th>
                  <th className="py-3 px-3">Cashier</th>
                  <th className="py-3 px-3">Payment</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Discounts</th>
                  <th className="py-3 px-4 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filtered.map((ord) => {
                  const totalDisc =
                    ord.promoDiscountTotal + ord.manualDiscountTotal + ord.loyaltyDiscountTotal;
                  return (
                    <tr
                      key={ord.id}
                      onClick={() => setSelectedOrder(ord)}
                      className="cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {ord.orderNumber}
                      </td>
                      <td className="py-3 px-3 text-slate-500 whitespace-nowrap">
                        {formatDateTime(ord.createdAt)}
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {ord.customerName}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {ord.cashierName}
                      </td>
                      <td className="py-3 px-3 uppercase font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {ord.paymentMethod}
                      </td>
                      <td className="py-3 px-3">
                        <StatusIndicator
                          tone={
                            ord.orderStatus === 'completed'
                              ? 'success'
                              : ord.orderStatus === 'pending'
                                ? 'warning'
                                : 'danger'
                          }
                          label={ord.orderStatus.charAt(0).toUpperCase() + ord.orderStatus.slice(1)}
                        />
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {totalDisc > 0 ? `-${formatMoney(totalDisc, sym)}` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatMoney(ord.total, sym)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder ? `Order ${selectedOrder.orderNumber}` : ''}
        subtitle={
          selectedOrder
            ? `${formatDateTime(selectedOrder.createdAt)} · Cashier: ${selectedOrder.cashierName}`
            : undefined
        }
        maxWidth="max-w-xl"
      >
        {selectedOrder && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="text-slate-500">Customer</div>
                <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                  {selectedOrder.customerName}
                </div>
              </div>
              <StatusIndicator
                tone={
                  selectedOrder.orderStatus === 'completed'
                    ? 'success'
                    : selectedOrder.orderStatus === 'pending'
                      ? 'warning'
                      : 'danger'
                }
                label={selectedOrder.orderStatus.toUpperCase()}
              />
            </div>

            {selectedOrder.refundReason && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3 text-rose-800 dark:text-rose-300">
                <strong>Refunded:</strong> {selectedOrder.refundReason}
              </div>
            )}

            <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
              {selectedOrder.items.map((item) => (
                <div key={item.productId} className="p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {item.quantity} × {item.productName}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {item.sku} · {formatMoney(item.unitPrice, sym)} each
                      {item.appliedPromoName && ` · ${item.appliedPromoName}`}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-semibold">{formatMoney(item.finalLineTotal, sym)}</div>
                    {item.discountAmount > 0 && (
                      <div className="text-[10px] text-emerald-600">
                        -{formatMoney(item.discountAmount, sym)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 pt-2">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span className="font-mono">{formatMoney(selectedOrder.subtotal, sym)}</span>
              </div>
              {selectedOrder.promoDiscountTotal > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>
                    Offers ({selectedOrder.appliedPromotionNames.join(', ') || 'Promo'})
                  </span>
                  <span className="font-mono">-{formatMoney(selectedOrder.promoDiscountTotal, sym)}</span>
                </div>
              )}
              {selectedOrder.manualDiscountTotal > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>
                    Manual Discount ({selectedOrder.manualDiscountReason || 'Approved'})
                  </span>
                  <span className="font-mono">-{formatMoney(selectedOrder.manualDiscountTotal, sym)}</span>
                </div>
              )}
              {selectedOrder.loyaltyDiscountTotal > 0 && (
                <div className="flex justify-between text-indigo-600 dark:text-indigo-400">
                  <span>Loyalty Points Redeemed ({selectedOrder.pointsRedeemed} pts)</span>
                  <span className="font-mono">-{formatMoney(selectedOrder.loyaltyDiscountTotal, sym)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-500">
                <span>{settings.taxName} ({selectedOrder.taxRate}%)</span>
                <span className="font-mono">{formatMoney(selectedOrder.taxAmount, sym)}</span>
              </div>
              <div className="flex justify-between text-sm font-semibold text-slate-900 dark:text-slate-100 pt-2 border-t border-slate-200 dark:border-slate-800">
                <span>Total ({selectedOrder.paymentMethod.toUpperCase()})</span>
                <span className="font-mono">{formatMoney(selectedOrder.total, sym)}</span>
              </div>
              {canViewProfit && (
                <div className="flex justify-between text-[11px] text-slate-500 pt-1">
                  <span>Order Cost / Net Profit</span>
                  <span className="font-mono">
                    {formatMoney(selectedOrder.totalCost, sym)} /{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {formatMoney(selectedOrder.profit, sym)}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" /> Reprint
              </button>
              {canRefund && selectedOrder.orderStatus !== 'refunded' && (
                <button
                  type="button"
                  onClick={() => setRefundOpen(true)}
                  className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Issue Refund
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Refund Dialog */}
      <Modal
        open={refundOpen}
        onClose={() => setRefundOpen(false)}
        title={`Refund ${selectedOrder?.orderNumber ?? ''}`}
        subtitle="Reverses loyalty points and optionally restocks returned units."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleRefund} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Reason for Refund *</label>
            <input
              type="text"
              required
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="e.g. Unopened customer return within 30 days"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={restockItems}
              onChange={(e) => setRestockItems(e.target.checked)}
            />
            Restock returned items back into inventory
          </label>
          {selectedOrder?.customerId && (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={refundToWallet}
                onChange={(e) => setRefundToWallet(e.target.checked)}
              />
              Credit refund amount to customer&apos;s Store Wallet
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRefundOpen(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={processing}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-700 text-white"
            >
              {processing ? 'Processing...' : 'Confirm Refund'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
