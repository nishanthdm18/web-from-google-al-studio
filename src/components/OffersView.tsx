import React, { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Copy,
  Pause,
  Play,
  Plus,
  Tag,
} from 'lucide-react';
import type {
  BusinessSettings,
  Customer,
  Product,
  Promotion,
  PromotionScope,
  PromotionType,
  PublicUser,
} from '../types/domain';
import { api } from '../services/api';
import { Modal, StatusIndicator, formatMoney, formatShortDate } from './ui/Primitives';

export function OffersView({
  user,
  promotions,
  products,
  customers,
  settings,
  onPromotionsChanged,
  onToast,
}: {
  user: PublicUser;
  promotions: Promotion[];
  products: Product[];
  customers: Customer[];
  settings: BusinessSettings;
  onPromotionsChanged: (updater: (prev: Promotion[]) => Promotion[]) => void;
  onToast: (tone: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState<'campaigns' | 'analytics'>('campaigns');
  const [statusFilter, setStatusFilter] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);

  // Create form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<PromotionType>('percentage');
  const [scope, setScope] = useState<PromotionScope>('store');
  const [value, setValue] = useState('10');
  const [couponCode, setCouponCode] = useState('');
  const [minOrderValue, setMinOrderValue] = useState('25');
  const [minQuantity, setMinQuantity] = useState('3');
  const [targetCategory, setTargetCategory] = useState('Coffee & Brewing');
  const [stackable, setStackable] = useState(false);
  const [weekendOnly, setWeekendOnly] = useState(false);
  const [saving, setSaving] = useState(false);

  const sym = settings.currencySymbol;
  const canWrite = user.permissions.includes('promotions:write');
  const canViewProfit = user.permissions.includes('reports:view_profit');

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category))).sort(),
    [products],
  );

  const visiblePromotions = useMemo(
    () =>
      promotions.filter((p) =>
        statusFilter === 'all' ? p.status !== 'archived' : p.status === statusFilter,
      ),
    [promotions, statusFilter],
  );

  const loyaltyStats = useMemo(() => {
    const tiers = { bronze: 0, silver: 0, gold: 0, platinum: 0 };
    let totalPoints = 0;
    let totalWallet = 0;
    for (const c of customers) {
      tiers[c.loyaltyTier] += 1;
      totalPoints += c.loyaltyPoints;
      totalWallet += c.walletBalance;
    }
    return { tiers, totalPoints, totalWallet };
  }, [customers]);

  async function handleCreatePromotion(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.createPromotion({
        name,
        description,
        type,
        scope,
        value: Number(value),
        couponCode: couponCode.trim() || undefined,
        autoApply: !couponCode.trim(),
        minOrderValue: Number(minOrderValue) || 0,
        minQuantity: type === 'quantity' ? Number(minQuantity) : undefined,
        targetCategory: scope === 'category' ? targetCategory : undefined,
        stackable,
        weekendOnly,
        status: 'active',
      });
      onPromotionsChanged((prev) => [res.promotion, ...prev]);
      onToast('success', `Promotion "${res.promotion.name}" is now active.`);
      setCreateOpen(false);
      setName('');
      setDescription('');
      setCouponCode('');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create promotion.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(promo: Promotion, nextStatus: Promotion['status']) {
    try {
      const res = await api.updatePromotion(promo.id, { status: nextStatus });
      onPromotionsChanged((prev) => prev.map((p) => (p.id === promo.id ? res.promotion : p)));
      onToast('info', `${promo.name} is now ${nextStatus}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update status.');
    }
  }

  function openDuplicate(promo: Promotion) {
    setName(`${promo.name} (Copy)`);
    setDescription(promo.description);
    setType(promo.type);
    setScope(promo.scope);
    setValue(String(promo.value));
    setCouponCode(promo.couponCode ? `${promo.couponCode}2` : '');
    setMinOrderValue(String(promo.minOrderValue));
    setStackable(promo.stackable);
    setWeekendOnly(Boolean(promo.weekendOnly));
    setCreateOpen(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Offers, Discounts & Loyalty
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Configure automatic deals, coupon codes, bundles, stacking rules, and loyalty rewards.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Create Offer
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setTab('campaigns')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 ${
              tab === 'campaigns'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Tag className="h-3.5 w-3.5" /> Campaigns & Rules ({promotions.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('analytics')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 ${
              tab === 'analytics'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" /> Promotion Analytics & Loyalty
          </button>
        </div>

        {tab === 'campaigns' && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter promotions by status"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">All Active & Past</option>
            <option value="active">Active</option>
            <option value="scheduled">Scheduled</option>
            <option value="paused">Paused</option>
            <option value="expired">Expired</option>
            <option value="archived">Archived</option>
          </select>
        )}
      </div>

      {tab === 'campaigns' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visiblePromotions.map((promo) => {
            const tone =
              promo.status === 'active'
                ? 'success'
                : promo.status === 'scheduled'
                  ? 'accent'
                  : promo.status === 'paused'
                    ? 'warning'
                    : 'neutral';

            return (
              <div
                key={promo.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {promo.name}
                      </h3>
                      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {promo.type.toUpperCase()} · {promo.scope.replace('_', ' ')}
                        {promo.couponCode && (
                          <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                            {' '}
                            · Code: {promo.couponCode}
                          </span>
                        )}
                        {!promo.couponCode && promo.autoApply && ' · Auto-apply'}
                      </div>
                    </div>
                    <StatusIndicator
                      tone={tone}
                      label={promo.status.charAt(0).toUpperCase() + promo.status.slice(1)}
                    />
                  </div>

                  <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {promo.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
                  <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {promo.usageCount} uses · {formatMoney(promo.revenueGenerated, sym)} rev
                    <div className="text-[10px] font-sans">
                      {formatShortDate(promo.startDate)} – {formatShortDate(promo.endDate)} ·{' '}
                      {promo.stackable ? 'Stackable' : 'Exclusive'}
                    </div>
                  </div>

                  {canWrite && (
                    <div className="flex items-center gap-1.5">
                      {promo.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => toggleStatus(promo, 'paused')}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Pause offer"
                        >
                          <Pause className="h-3.5 w-3.5" />
                        </button>
                      ) : promo.status === 'paused' || promo.status === 'scheduled' || promo.status === 'draft' ? (
                        <button
                          type="button"
                          onClick={() => toggleStatus(promo, 'active')}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-600"
                          title="Activate offer"
                        >
                          <Play className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => openDuplicate(promo)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Duplicate offer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Promotion Impact Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Campaign Revenue & Margin Impact
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">Campaign</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Redemptions</th>
                    <th className="py-3 px-3 text-right">Revenue Driven</th>
                    {canViewProfit && <th className="py-3 px-3 text-right">Discount Cost</th>}
                    <th className="py-3 px-4">Insight</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {promotions.map((pr) => {
                    const costRatio =
                      pr.revenueGenerated > 0
                        ? (pr.discountCostTotal / pr.revenueGenerated) * 100
                        : 0;
                    return (
                      <tr key={pr.id}>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {pr.name}
                        </td>
                        <td className="py-3 px-3 capitalize text-slate-500">{pr.status}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {pr.usageCount}
                          {pr.usageLimit ? ` / ${pr.usageLimit}` : ''}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums">
                          {formatMoney(pr.revenueGenerated, sym)}
                        </td>
                        {canViewProfit && (
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            -{formatMoney(pr.discountCostTotal, sym)}
                          </td>
                        )}
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {costRatio > 14
                            ? 'High volume, compressed margin (>14% discount cost).'
                            : pr.usageCount > 0
                              ? 'Healthy margin retention per redemption.'
                              : 'Awaiting first redemption.'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Loyalty Overview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center gap-2 mb-4">
              <Award className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Loyalty Program & Tier Distribution
              </h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Bronze</div>
                <div className="mt-1 font-mono text-lg font-semibold">{loyaltyStats.tiers.bronze}</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Silver (1.25x pts)</div>
                <div className="mt-1 font-mono text-lg font-semibold">{loyaltyStats.tiers.silver}</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Gold (1.5x pts)</div>
                <div className="mt-1 font-mono text-lg font-semibold">{loyaltyStats.tiers.gold}</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Platinum (2.0x pts)</div>
                <div className="mt-1 font-mono text-lg font-semibold">{loyaltyStats.tiers.platinum}</div>
              </div>
              <div className="p-3 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40">
                <div className="text-indigo-700 dark:text-indigo-300">Active Points</div>
                <div className="mt-1 font-mono text-lg font-semibold text-indigo-900 dark:text-indigo-100">
                  {loyaltyStats.totalPoints.toLocaleString()}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40">
                <div className="text-emerald-700 dark:text-emerald-300">Wallet Credit</div>
                <div className="mt-1 font-mono text-lg font-semibold text-emerald-900 dark:text-emerald-100">
                  {formatMoney(loyaltyStats.totalWallet, sym)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Promotion Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Promotional Offer"
        subtitle="Validated server-side at checkout against stacking and minimum selling price rules."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreatePromotion} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Offer Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Weekend Coffee Lovers 12% Off"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Offer Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as PromotionType)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="percentage">Percentage Discount (%)</option>
                <option value="fixed">Fixed Amount ({sym})</option>
                <option value="quantity">Quantity Tier (Buy N+ get % off)</option>
                <option value="bxgy">Buy X, Get Y Free</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {type === 'fixed' ? `Discount Amount (${sym})` : 'Discount %'}
              </label>
              <input
                type="number"
                required
                min="1"
                max={type === 'percentage' ? 75 : 1000}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Scope</label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as PromotionScope)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="store">Store-Wide</option>
                <option value="category">Specific Category</option>
                <option value="first_purchase">First Purchase Only</option>
                <option value="customer_tier">Gold & Platinum Tier</option>
              </select>
            </div>
            {scope === 'category' ? (
              <div>
                <label className="block text-xs font-medium mb-1">Category</label>
                <select
                  value={targetCategory}
                  onChange={(e) => setTargetCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Coupon Code (leave blank for Auto-Apply)
                </label>
                <input
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="e.g. SAVE15"
                  className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium mb-1">Min Order Value ({sym})</label>
              <input
                type="number"
                min="0"
                value={minOrderValue}
                onChange={(e) => setMinOrderValue(e.target.value)}
                className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
            {type === 'quantity' && (
              <div>
                <label className="block text-xs font-medium mb-1">Min Item Quantity</label>
                <input
                  type="number"
                  min="2"
                  value={minQuantity}
                  onChange={(e) => setMinQuantity(e.target.value)}
                  className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Plain-language summary shown at checkout"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={stackable}
                onChange={(e) => setStackable(e.target.checked)}
              />
              Allow combining with other stackable offers
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={weekendOnly}
                onChange={(e) => setWeekendOnly(e.target.checked)}
              />
              Weekends only (Sat & Sun)
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {saving ? 'Publishing...' : 'Publish Offer'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
