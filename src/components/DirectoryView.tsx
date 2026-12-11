import React, { useMemo, useState } from 'react';
import { Building2, Plus, Search, Users } from 'lucide-react';
import type {
  BusinessSettings,
  Customer,
  Order,
  Product,
  PublicUser,
  Supplier,
} from '../types/domain';
import { api } from '../services/api';
import { Modal, formatMoney, formatShortDate } from './ui/Primitives';

export function DirectoryView({
  user,
  customers,
  suppliers,
  orders,
  products,
  settings,
  onCustomersChanged,
  onSuppliersChanged,
  onToast,
}: {
  user: PublicUser;
  customers: Customer[];
  suppliers: Supplier[];
  orders: Order[];
  products: Product[];
  settings: BusinessSettings;
  onCustomersChanged: (updater: (prev: Customer[]) => Customer[]) => void;
  onSuppliersChanged: (updater: (prev: Supplier[]) => Supplier[]) => void;
  onToast: (tone: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState<'customers' | 'suppliers'>('customers');
  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [addCustOpen, setAddCustOpen] = useState(false);
  const [addSupOpen, setAddSupOpen] = useState(false);

  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const sym = settings.currencySymbol;
  const canWriteCust = user.permissions.includes('customers:write');
  const canWriteSup = user.permissions.includes('suppliers:write');
  const canViewSup = user.permissions.includes('suppliers:view');

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.loyaltyTier.toLowerCase().includes(q),
    );
  }, [customers, search]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.contactName.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q),
    );
  }, [suppliers, search]);

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.createCustomer({
        name: formName,
        email: formEmail,
        phone: formPhone,
        notes: formNotes,
      });
      onCustomersChanged((prev) => [res.customer, ...prev]);
      setAddCustOpen(false);
      setFormName('');
      setFormEmail('');
      setFormPhone('');
      setFormNotes('');
      onToast('success', `Customer ${res.customer.name} created.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to add customer.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.createSupplier({
        name: formName,
        contactName: formName,
        email: formEmail,
        phone: formPhone,
        notes: formNotes,
      });
      onSuppliersChanged((prev) => [res.supplier, ...prev]);
      setAddSupOpen(false);
      setFormName('');
      setFormEmail('');
      setFormPhone('');
      setFormNotes('');
      onToast('success', `Supplier ${res.supplier.name} created.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to add supplier.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Customers & Suppliers
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Manage loyalty profiles, store credit wallets, supplier lead times, and transaction history.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {tab === 'customers' && canWriteCust && (
            <button
              type="button"
              onClick={() => setAddCustOpen(true)}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" /> Add Customer
            </button>
          )}
          {tab === 'suppliers' && canWriteSup && (
            <button
              type="button"
              onClick={() => setAddSupOpen(true)}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" /> Add Supplier
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setTab('customers')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 ${
              tab === 'customers'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Users className="h-3.5 w-3.5" /> Customers ({customers.length})
          </button>
          {canViewSup && (
            <button
              type="button"
              onClick={() => setTab('suppliers')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 ${
                tab === 'suppliers'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" /> Suppliers ({suppliers.length})
            </button>
          )}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${tab}...`}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-xs"
          />
        </div>
      </div>

      {tab === 'customers' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-3">Loyalty Tier</th>
                  <th className="py-3 px-3 text-right">Points</th>
                  <th className="py-3 px-3 text-right">Wallet Credit</th>
                  <th className="py-3 px-3 text-right">Orders</th>
                  <th className="py-3 px-4 text-right">Total Spent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredCustomers.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedCustomer(c)}
                    className="cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{c.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.email} · {c.phone}
                      </div>
                    </td>
                    <td className="py-3 px-3 capitalize font-medium text-indigo-600 dark:text-indigo-400">
                      {c.loyaltyTier}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {c.loyaltyPoints.toLocaleString()} pts
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatMoney(c.walletBalance, sym)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{c.orderCount}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                      {formatMoney(c.totalSpent, sym)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSuppliers.map((sup) => {
            const supProducts = products.filter((p) => p.supplierId === sup.id);
            return (
              <div
                key={sup.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {sup.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Contact: {sup.contactName} · {sup.email}
                    </p>
                  </div>
                  <div className="text-right text-xs font-mono tabular-nums">
                    <div className="text-slate-500 text-[11px]">Balance Owed</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {formatMoney(sup.balanceOwed, sym)}
                    </div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{sup.notes}</p>
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {sup.paymentTerms} · {sup.leadTimeDays}d lead time
                  </span>
                  <span className="font-mono">{supProducts.length} active SKUs</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Customer Detail Modal */}
      <Modal
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        title={selectedCustomer?.name ?? ''}
        subtitle={
          selectedCustomer
            ? `${selectedCustomer.loyaltyTier.toUpperCase()} Member · ${selectedCustomer.email}`
            : undefined
        }
      >
        {selectedCustomer && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Available Points</div>
                <div className="font-mono text-base font-semibold mt-0.5">
                  {selectedCustomer.loyaltyPoints}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Store Credit</div>
                <div className="font-mono text-base font-semibold mt-0.5">
                  {formatMoney(selectedCustomer.walletBalance, sym)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">Lifetime Spend</div>
                <div className="font-mono text-base font-semibold mt-0.5">
                  {formatMoney(selectedCustomer.totalSpent, sym)}
                </div>
              </div>
            </div>

            {selectedCustomer.notes && (
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                {selectedCustomer.notes}
              </div>
            )}

            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Purchase History
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {orders.filter((o) => o.customerId === selectedCustomer.id).length === 0 ? (
                  <p className="p-4 text-center text-slate-500">No orders recorded yet.</p>
                ) : (
                  orders
                    .filter((o) => o.customerId === selectedCustomer.id)
                    .map((ord) => (
                      <div key={ord.id} className="p-3 flex items-center justify-between">
                        <div>
                          <div className="font-mono font-medium">{ord.orderNumber}</div>
                          <div className="text-[11px] text-slate-500">
                            {formatShortDate(ord.createdAt)} · {ord.items.length} items
                          </div>
                        </div>
                        <div className="font-mono font-semibold">{formatMoney(ord.total, sym)}</div>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Customer Modal */}
      <Modal
        open={addCustOpen}
        onClose={() => setAddCustOpen(false)}
        title="Add Customer Profile"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateCustomer} className="space-y-3">
          <input
            type="text"
            required
            placeholder="Full Name *"
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <input
            type="email"
            required
            placeholder="Email *"
            value={formEmail}
            onChange={(e) => setFormEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <input
            type="tel"
            placeholder="Phone"
            value={formPhone}
            onChange={(e) => setFormPhone(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <textarea
            rows={2}
            placeholder="Notes / Preferences"
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddCustOpen(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white"
            >
              {saving ? 'Saving...' : 'Create Customer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Supplier Modal */}
      <Modal
        open={addSupOpen}
        onClose={() => setAddSupOpen(false)}
        title="Add Supplier Profile"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateSupplier} className="space-y-3">
          <input
            type="text"
            required
            placeholder="Supplier Name *"
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <input
            type="email"
            required
            placeholder="Contact Email *"
            value={formEmail}
            onChange={(e) => setFormEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <input
            type="tel"
            placeholder="Phone"
            value={formPhone}
            onChange={(e) => setFormPhone(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <textarea
            rows={2}
            placeholder="Payment terms / Notes"
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddSupOpen(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white"
            >
              {saving ? 'Saving...' : 'Create Supplier'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
