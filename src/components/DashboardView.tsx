import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  DollarSign,
  Package,
  Plus,
  ShoppingCart,
  Tag,
  TrendingUp,
} from 'lucide-react';
import type {
  BusinessSettings,
  Order,
  Product,
  Promotion,
  PublicUser,
} from '../types/domain';
import { ProductThumbnail, StatusIndicator, formatMoney, formatDateTime } from './ui/Primitives';

export type NavSection =
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'orders'
  | 'offers'
  | 'directory'
  | 'reports'
  | 'assistant'
  | 'settings';

export function DashboardView({
  user,
  products,
  orders,
  promotions,
  settings,
  onNavigate,
  onOpenNewProduct,
  onDismissOnboarding,
}: {
  user: PublicUser;
  products: Product[];
  orders: Order[];
  promotions: Promotion[];
  settings: BusinessSettings;
  onNavigate: (section: NavSection, filterHint?: string) => void;
  onOpenNewProduct: () => void;
  onDismissOnboarding: () => void;
}) {
  const [range, setRange] = useState<'today' | '7d' | '30d' | 'all'>('30d');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  const canViewProfit = user.permissions.includes('reports:view_profit');
  const canViewCost = user.permissions.includes('products:view_cost');
  const canSell = user.permissions.includes('pos:sell');
  const canWriteProduct = user.permissions.includes('products:write');
  const sym = settings.currencySymbol;

  const filteredOrders = useMemo(() => {
    const now = Date.now();
    const todayStr = new Date().toISOString().slice(0, 10);
    return orders.filter((o) => {
      if (o.orderStatus === 'cancelled' || o.orderStatus === 'refunded') return false;
      if (range === 'today') return o.createdAt.slice(0, 10) === todayStr;
      if (range === '7d') return now - new Date(o.createdAt).getTime() <= 7 * 86400_000;
      if (range === '30d') return now - new Date(o.createdAt).getTime() <= 30 * 86400_000;
      return true;
    });
  }, [orders, range]);

  const metrics = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayOrders = orders.filter(
      (o) => o.createdAt.slice(0, 10) === todayStr && o.orderStatus !== 'cancelled' && o.orderStatus !== 'refunded',
    );
    const todaySales = todayOrders.reduce((s, o) => s + o.total, 0);
    const totalRevenue = filteredOrders.reduce((s, o) => s + o.total, 0);
    const totalProfit = filteredOrders.reduce((s, o) => s + o.profit, 0);
    const activeProducts = products.filter((p) => p.status === 'active');
    const inventoryValue = activeProducts.reduce(
      (s, p) => s + (canViewCost ? p.costPrice : p.sellingPrice) * p.stock,
      0,
    );
    const lowStock = activeProducts.filter((p) => p.stock <= p.reorderLevel);
    const pendingOrders = orders.filter((o) => o.orderStatus === 'pending');

    return {
      todaySales,
      todayCount: todayOrders.length,
      totalRevenue,
      totalProfit,
      totalProducts: activeProducts.length,
      inventoryValue,
      lowStock,
      pendingOrders,
    };
  }, [orders, filteredOrders, products, canViewCost]);

  // 7-day daily trend chart data
  const chartSeries = useMemo(() => {
    const days: Array<{ label: string; iso: string; revenue: number; profit: number; count: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short' });
      const dayOrders = orders.filter(
        (o) => o.createdAt.slice(0, 10) === iso && o.orderStatus !== 'cancelled' && o.orderStatus !== 'refunded',
      );
      days.push({
        label,
        iso,
        revenue: Math.round(dayOrders.reduce((s, o) => s + o.total, 0) * 100) / 100,
        profit: Math.round(dayOrders.reduce((s, o) => s + o.profit, 0) * 100) / 100,
        count: dayOrders.length,
      });
    }
    return days;
  }, [orders]);

  const maxChartVal = Math.max(100, ...chartSeries.map((d) => d.revenue));

  const bestSellers = useMemo(() => {
    const map = new Map<string, { product?: Product; name: string; sku: string; units: number; revenue: number }>();
    for (const ord of filteredOrders) {
      for (const item of ord.items) {
        const prev = map.get(item.productId) ?? {
          product: products.find((p) => p.id === item.productId),
          name: item.productName,
          sku: item.sku,
          units: 0,
          revenue: 0,
        };
        prev.units += item.quantity;
        prev.revenue += item.finalLineTotal;
        map.set(item.productId, prev);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 5);
  }, [filteredOrders, products]);

  const activePromos = promotions.filter((p) => p.status === 'active');

  return (
    <div className="space-y-6">
      {/* Page Header & Range Control */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Operations Overview
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Real-time sales velocity, stock health, and promotional impact for {settings.businessName}.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {(
              [
                ['today', 'Today'],
                ['7d', '7 Days'],
                ['30d', '30 Days'],
                ['all', 'All Time'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  range === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {canSell && (
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              New POS Sale
            </button>
          )}
        </div>
      </div>

      {/* First-Time Onboarding Checklist */}
      {!settings.onboardingCompleted && user.role === 'admin' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Store Setup Checklist
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Your store is pre-loaded with sample retail data. Try these daily workflows or customize your store profile.
              </p>
            </div>
            <button
              type="button"
              onClick={onDismissOnboarding}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap shrink-0"
            >
              Mark setup complete
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={onOpenNewProduct}
              className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100">
                <span>1. Add a product</span>
                <Plus className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Create a SKU with cost, margin & reorder level.</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100">
                <span>2. Ring up a POS sale</span>
                <ArrowRight className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Test bundle offers, coupons & receipt printing.</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('products', 'low_stock')}
              className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100">
                <span>3. Restock low items</span>
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{metrics.lowStock.length} SKUs are below reorder level.</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100">
                <span>4. Verify tax & loyalty</span>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Tax rate set to {settings.taxRatePercent}% ({settings.currencyCode}).</p>
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Today&apos;s Sales</span>
            <DollarSign className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(metrics.todaySales, sym)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {metrics.todayCount} orders today
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Period Revenue</span>
            <TrendingUp className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(metrics.totalRevenue, sym)}
          </div>
          <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
            {filteredOrders.length} fulfilled orders
          </div>
        </button>

        {canViewProfit ? (
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Net Profit</span>
              <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMoney(metrics.totalProfit, sym)}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {metrics.totalRevenue > 0
                ? `${((metrics.totalProfit / metrics.totalRevenue) * 100).toFixed(1)}% net margin`
                : '0.0% margin'}
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('offers')}
            className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Active Offers</span>
              <Tag className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {activePromos.length}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Auto & coupon rules</div>
          </button>
        )}

        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{canViewCost ? 'Inventory Cost Value' : 'Catalog Retail Value'}</span>
            <Package className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(metrics.inventoryValue, sym)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {metrics.totalProducts} active SKUs
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('products', 'low_stock')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-amber-300 dark:hover:border-amber-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Low-Stock Alerts</span>
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.lowStock.length}
          </div>
          <div className="mt-1 text-xs text-amber-700 dark:text-amber-400">
            {metrics.lowStock.filter((p) => p.stock === 0).length} out of stock
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('orders', 'pending')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Pending Pickup</span>
            <Clock className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.pendingOrders.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Awaiting fulfillment
          </div>
        </button>
      </div>

      {/* Plain-Language Insights Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-3">
          <span>
            <strong className="text-slate-900 dark:text-slate-100">{metrics.lowStock.length} products</strong> are at or below reorder threshold.
          </span>
          <button
            type="button"
            onClick={() => onNavigate('products', 'low_stock')}
            className="text-indigo-600 dark:text-indigo-400 font-medium whitespace-nowrap hover:underline"
          >
            Review stock
          </button>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-3">
          <span>
            <strong className="text-slate-900 dark:text-slate-100">{activePromos.length} active offers</strong> drove {activePromos.reduce((s, p) => s + p.usageCount, 0)} redemptions.
          </span>
          <button
            type="button"
            onClick={() => onNavigate('offers')}
            className="text-indigo-600 dark:text-indigo-400 font-medium whitespace-nowrap hover:underline"
          >
            View offers
          </button>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-3">
          <span>
            Top seller: <strong className="text-slate-900 dark:text-slate-100">{bestSellers[0]?.name ?? 'N/A'}</strong>
          </span>
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="text-indigo-600 dark:text-indigo-400 font-medium whitespace-nowrap hover:underline"
          >
            Ask Assistant
          </button>
        </div>
      </div>

      {/* Revenue Chart + Best Sellers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                7-Day Sales Trend
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily gross receipts{canViewProfit ? ' compared with net profit' : ''}
              </p>
            </div>
            {hoveredDayIdx !== null && chartSeries[hoveredDayIdx] && (
              <div className="text-right text-xs tabular-nums">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {chartSeries[hoveredDayIdx].label} · {formatMoney(chartSeries[hoveredDayIdx].revenue, sym)}
                </div>
                {canViewProfit && (
                  <div className="text-emerald-700 dark:text-emerald-400">
                    Profit: {formatMoney(chartSeries[hoveredDayIdx].profit, sym)}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="h-56 w-full">
            <svg viewBox="0 0 640 210" className="w-full h-full overflow-visible" role="img" aria-label="7 day sales chart">
              {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
                const y = 175 - pct * 145;
                return (
                  <g key={pct}>
                    <line
                      x1="48"
                      y1={y}
                      x2="624"
                      y2={y}
                      className="stroke-slate-100 dark:stroke-slate-800"
                      strokeWidth="1"
                    />
                    <text
                      x="40"
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono"
                    >
                      {sym}{Math.round(maxChartVal * pct)}
                    </text>
                  </g>
                );
              })}

              {chartSeries.map((day, idx) => {
                const slotW = (624 - 56) / chartSeries.length;
                const x = 60 + idx * slotW;
                const barW = Math.min(34, slotW * 0.45);
                const revH = Math.max(2, (day.revenue / maxChartVal) * 145);
                const profH = canViewProfit ? Math.max(0, (day.profit / maxChartVal) * 145) : 0;

                return (
                  <g
                    key={day.iso}
                    onMouseEnter={() => setHoveredDayIdx(idx)}
                    onMouseLeave={() => setHoveredDayIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={x}
                      y={175 - revH}
                      width={barW}
                      height={revH}
                      rx="4"
                      className={
                        hoveredDayIdx === idx
                          ? 'fill-indigo-500'
                          : 'fill-indigo-600/85 dark:fill-indigo-500/85'
                      }
                    />
                    {canViewProfit && profH > 0 && (
                      <rect
                        x={x + barW + 4}
                        y={175 - profH}
                        width={Math.max(10, barW * 0.65)}
                        height={profH}
                        rx="4"
                        className="fill-emerald-500/80"
                      />
                    )}
                    <text
                      x={x + barW / 2}
                      y={196}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[11px]"
                    >
                      {day.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Best-Selling Products
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Full report
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {bestSellers.map((item) => (
              <div key={item.sku} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ProductThumbnail
                    name={item.name}
                    category={item.product?.category || 'General'}
                    imageUrl={item.product?.imageUrl}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {item.sku} · {item.units} sold
                    </div>
                  </div>
                </div>
                <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                  {formatMoney(item.revenue, sym)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Low Stock Watchlist + Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Needs Restocking
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('products', 'low_stock')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Manage inventory
            </button>
          </div>

          {metrics.lowStock.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              All active SKUs are comfortably stocked.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {metrics.lowStock.slice(0, 5).map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {p.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {p.sku} · Reorder at {p.reorderLevel}
                    </div>
                  </div>
                  <StatusIndicator
                    tone={p.stock === 0 ? 'danger' : 'warning'}
                    label={`${p.stock} left`}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Sales & Orders
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              All orders
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {orders.slice(0, 5).map((ord) => (
                  <tr key={ord.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {ord.orderNumber}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 truncate max-w-[140px]">
                      {ord.customerName}
                    </td>
                    <td className="py-2.5 pr-3">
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
                    <td className="py-2.5 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(ord.createdAt)}
                    </td>
                    <td className="py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatMoney(ord.total, sym)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
