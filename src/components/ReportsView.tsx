import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type {
  BusinessSettings,
  Customer,
  InventoryMovement,
  Order,
  Product,
  PublicUser,
} from '../types/domain';
import { formatMoney } from './ui/Primitives';

type ReportKind =
  | 'sales'
  | 'valuation'
  | 'low_stock'
  | 'product_perf'
  | 'staff'
  | 'customers'
  | 'movements';

export function ReportsView({
  user,
  products,
  orders,
  customers,
  movements,
  settings,
  onToast,
}: {
  user: PublicUser;
  products: Product[];
  orders: Order[];
  customers: Customer[];
  movements: InventoryMovement[];
  settings: BusinessSettings;
  onToast: (tone: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}) {
  const [report, setReport] = useState<ReportKind>('sales');
  const [days, setDays] = useState<'7' | '30' | '90' | 'all'>('30');

  const sym = settings.currencySymbol;
  const canViewProfit = user.permissions.includes('reports:view_profit');
  const canViewCost = user.permissions.includes('products:view_cost');
  const canExport = user.permissions.includes('reports:export');

  const filteredOrders = useMemo(() => {
    const now = Date.now();
    return orders.filter((o) => {
      if (o.orderStatus === 'cancelled' || o.orderStatus === 'refunded') return false;
      if (days === 'all') return true;
      return now - new Date(o.createdAt).getTime() <= Number(days) * 86400_000;
    });
  }, [orders, days]);

  const reportData = useMemo(() => {
    if (report === 'sales') {
      const byCat = new Map<string, { label: string; revenue: number; profit: number; units: number }>();
      for (const ord of filteredOrders) {
        for (const it of ord.items) {
          const prod = products.find((p) => p.id === it.productId);
          const cat = prod?.category || 'Other';
          const prev = byCat.get(cat) ?? { label: cat, revenue: 0, profit: 0, units: 0 };
          prev.revenue += it.finalLineTotal;
          prev.profit += it.finalLineTotal - it.costPrice * it.quantity;
          prev.units += it.quantity;
          byCat.set(cat, prev);
        }
      }
      const rows = Array.from(byCat.values()).sort((a, b) => b.revenue - a.revenue);
      const totalRev = rows.reduce((s, r) => s + r.revenue, 0);
      return {
        summary: `Across the selected window, ${filteredOrders.length} completed orders generated ${formatMoney(totalRev, sym)}${canViewProfit ? ` with ${formatMoney(rows.reduce((s, r) => s + r.profit, 0), sym)} gross product margin` : ''}.`,
        headers: canViewProfit
          ? ['Category', 'Units Sold', 'Revenue', 'Margin']
          : ['Category', 'Units Sold', 'Revenue'],
        rows: rows.map((r) =>
          canViewProfit
            ? [r.label, String(r.units), formatMoney(r.revenue, sym), formatMoney(r.profit, sym)]
            : [r.label, String(r.units), formatMoney(r.revenue, sym)],
        ),
        chartBars: rows.map((r) => ({ label: r.label, value: r.revenue })),
      };
    }

    if (report === 'valuation') {
      const active = products.filter((p) => p.status === 'active');
      const totalRetail = active.reduce((s, p) => s + p.sellingPrice * p.stock, 0);
      const totalCost = active.reduce((s, p) => s + p.costPrice * p.stock, 0);
      return {
        summary: `${active.length} active SKUs hold ${active.reduce((s, p) => s + p.stock, 0)} total units valued at ${formatMoney(totalRetail, sym)} retail${canViewCost ? ` (${formatMoney(totalCost, sym)} cost basis)` : ''}.`,
        headers: canViewCost
          ? ['SKU', 'Product', 'Stock', 'Cost Value', 'Retail Value']
          : ['SKU', 'Product', 'Stock', 'Retail Value'],
        rows: active.map((p) =>
          canViewCost
            ? [
                p.sku,
                p.name,
                String(p.stock),
                formatMoney(p.costPrice * p.stock, sym),
                formatMoney(p.sellingPrice * p.stock, sym),
              ]
            : [p.sku, p.name, String(p.stock), formatMoney(p.sellingPrice * p.stock, sym)],
        ),
        chartBars: active.slice(0, 6).map((p) => ({
          label: p.sku,
          value: p.sellingPrice * p.stock,
        })),
      };
    }

    if (report === 'low_stock') {
      const low = products.filter((p) => p.status === 'active' && p.stock <= p.reorderLevel);
      return {
        summary: `${low.length} products are at or below reorder thresholds and require purchase orders.`,
        headers: ['SKU', 'Product', 'Current Stock', 'Reorder Level', 'Suggested Order Qty'],
        rows: low.map((p) => [
          p.sku,
          p.name,
          String(p.stock),
          String(p.reorderLevel),
          String(Math.max(10, p.reorderLevel * 2 - p.stock)),
        ]),
        chartBars: low.map((p) => ({ label: p.sku, value: Math.max(1, p.reorderLevel - p.stock + 2) })),
      };
    }

    if (report === 'product_perf') {
      const map = new Map<string, { sku: string; name: string; units: number; revenue: number }>();
      for (const ord of filteredOrders) {
        for (const it of ord.items) {
          const prev = map.get(it.productId) ?? {
            sku: it.sku,
            name: it.productName,
            units: 0,
            revenue: 0,
          };
          prev.units += it.quantity;
          prev.revenue += it.finalLineTotal;
          map.set(it.productId, prev);
        }
      }
      const rows = Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
      return {
        summary: `Product velocity breakdown across ${rows.length} sold SKUs.`,
        headers: ['SKU', 'Product', 'Units Sold', 'Revenue'],
        rows: rows.map((r) => [r.sku, r.name, String(r.units), formatMoney(r.revenue, sym)]),
        chartBars: rows.slice(0, 6).map((r) => ({ label: r.sku, value: r.revenue })),
      };
    }

    if (report === 'staff') {
      const map = new Map<string, { name: string; orders: number; revenue: number }>();
      for (const ord of filteredOrders) {
        const prev = map.get(ord.cashierName) ?? { name: ord.cashierName, orders: 0, revenue: 0 };
        prev.orders += 1;
        prev.revenue += ord.total;
        map.set(ord.cashierName, prev);
      }
      const rows = Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
      return {
        summary: `Sales performance across ${rows.length} active staff members.`,
        headers: ['Staff Member', 'Completed Orders', 'Total Sales'],
        rows: rows.map((r) => [r.name, String(r.orders), formatMoney(r.revenue, sym)]),
        chartBars: rows.map((r) => ({ label: r.name.split(' ')[0] ?? r.name, value: r.revenue })),
      };
    }

    if (report === 'customers') {
      const sorted = [...customers].sort((a, b) => b.totalSpent - a.totalSpent);
      return {
        summary: `Customer lifetime value and loyalty points across ${customers.length} profiles.`,
        headers: ['Customer', 'Tier', 'Orders', 'Points', 'Lifetime Spend'],
        rows: sorted.map((c) => [
          c.name,
          c.loyaltyTier.toUpperCase(),
          String(c.orderCount),
          String(c.loyaltyPoints),
          formatMoney(c.totalSpent, sym),
        ]),
        chartBars: sorted.slice(0, 6).map((c) => ({ label: c.name.split(' ')[0] ?? c.name, value: c.totalSpent })),
      };
    }

    return {
      summary: `Last ${movements.length} recorded stock changes across receiving, sales, returns, and cycle counts.`,
      headers: ['SKU', 'Product', 'Type', 'Delta', 'Staff'],
      rows: movements.slice(0, 20).map((m) => [
        m.sku,
        m.productName,
        m.type,
        m.quantityDelta > 0 ? `+${m.quantityDelta}` : String(m.quantityDelta),
        m.performedByName,
      ]),
      chartBars: [],
    };
  }, [report, filteredOrders, products, customers, movements, sym, canViewProfit, canViewCost]);

  function exportCsv() {
    const lines = [
      reportData.headers.join(','),
      ...reportData.rows.map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kestrel-report-${report}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('success', 'Report exported to CSV.');
  }

  const maxBar = Math.max(1, ...reportData.chartBars.map((b) => b.value));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Business Reports
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Plain-language summaries and exportable performance tables.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(e.target.value as typeof days)}
            aria-label="Date range"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
          >
            <option value="7">Last 7 Days</option>
            <option value="30">Last 30 Days</option>
            <option value="90">Last 90 Days</option>
            <option value="all">All Time</option>
          </select>

          {canExport && (
            <button
              type="button"
              onClick={exportCsv}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          )}
        </div>
      </div>

      {/* Report Switcher */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ['sales', 'Sales & Category Margin'],
            ['valuation', 'Inventory Valuation'],
            ['low_stock', 'Low-Stock Reorder'],
            ['product_perf', 'Product Performance'],
            ['staff', 'Staff Performance'],
            ['customers', 'Customer Value'],
            ['movements', 'Stock Movements'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setReport(key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              report === key
                ? 'bg-indigo-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs text-slate-700 dark:text-slate-300">
        {reportData.summary}
      </div>

      {reportData.chartBars.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          {reportData.chartBars.map((bar) => (
            <div key={bar.label} className="grid grid-cols-12 items-center gap-3 text-xs">
              <div className="col-span-3 sm:col-span-2 font-mono truncate text-slate-600 dark:text-slate-300">
                {bar.label}
              </div>
              <div className="col-span-6 sm:col-span-8 h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full"
                  style={{ width: `${Math.max(4, (bar.value / maxBar) * 100)}%` }}
                />
              </div>
              <div className="col-span-3 sm:col-span-2 text-right font-mono tabular-nums font-medium">
                {report === 'low_stock' ? `${bar.value} needed` : formatMoney(bar.value, sym)}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500">
                {reportData.headers.map((h) => (
                  <th key={h} className="py-3 px-4">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {reportData.rows.map((row, idx) => (
                <tr key={idx}>
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className={`py-3 px-4 ${ci > 1 ? 'font-mono tabular-nums' : 'text-slate-900 dark:text-slate-100'}`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
