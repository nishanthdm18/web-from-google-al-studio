import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  Copy,
  Download,
  Edit3,
  History,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import type {
  BusinessSettings,
  InventoryMovement,
  Product,
  PublicUser,
  Supplier,
} from '../types/domain';
import { api } from '../services/api';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  ProductThumbnail,
  StatusIndicator,
  formatDateTime,
  formatMoney,
} from './ui/Primitives';

export function ProductsView({
  user,
  products,
  suppliers,
  movements,
  settings,
  initialFilter,
  openCreateTrigger,
  onProductsChanged,
  onMovementAdded,
  onToast,
}: {
  user: PublicUser;
  products: Product[];
  suppliers: Supplier[];
  movements: InventoryMovement[];
  settings: BusinessSettings;
  initialFilter?: string;
  openCreateTrigger: number;
  onProductsChanged: (updater: (prev: Product[]) => Product[]) => void;
  onMovementAdded: (mov: InventoryMovement) => void;
  onToast: (tone: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<'catalog' | 'movements'>('catalog');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState(initialFilter || 'all');
  const [sortBy, setSortBy] = useState<'name' | 'stock' | 'price'>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const pageSize = 8;

  // Modals
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustType, setAdjustType] = useState<InventoryMovement['type']>('stock_in');
  const [adjustQty, setAdjustQty] = useState('10');
  const [adjustReason, setAdjustReason] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [csvInput, setCsvInput] = useState(
    'Name,SKU,Category,CostPrice,SellingPrice,Stock\nArtisan Matcha Whisk,KST-MTC-020,Coffee & Brewing,11,28,25',
  );
  const [archiveTarget, setArchiveTarget] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  const canWrite = user.permissions.includes('products:write');
  const canAdjust = user.permissions.includes('inventory:adjust');
  const canViewCost = user.permissions.includes('products:view_cost');
  const sym = settings.currencySymbol;

  useEffect(() => {
    if (initialFilter) {
      setStatusFilter(initialFilter);
      setSubTab('catalog');
    }
  }, [initialFilter]);

  useEffect(() => {
    if (openCreateTrigger > 0 && canWrite) {
      openNewProductModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCreateTrigger]);

  function openNewProductModal(duplicateFrom?: Product) {
    setFormDirty(false);
    if (duplicateFrom) {
      setEditingProduct({
        name: `${duplicateFrom.name} (Copy)`,
        sku: `${duplicateFrom.sku}-CPY`,
        category: duplicateFrom.category,
        supplierId: duplicateFrom.supplierId,
        unit: duplicateFrom.unit,
        costPrice: duplicateFrom.costPrice,
        sellingPrice: duplicateFrom.sellingPrice,
        minSellingPrice: duplicateFrom.minSellingPrice,
        stock: 0,
        reorderLevel: duplicateFrom.reorderLevel,
        description: duplicateFrom.description,
      });
    } else {
      setEditingProduct({
        name: '',
        sku: '',
        category: 'Coffee & Brewing',
        supplierId: suppliers[0]?.id || 'sup_1',
        unit: 'unit',
        costPrice: 15,
        sellingPrice: 35,
        minSellingPrice: 22,
        stock: 10,
        reorderLevel: 5,
        description: '',
      });
    }
  }

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category))).sort(),
    [products],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (statusFilter === 'active' && p.status !== 'active') return false;
      if (statusFilter === 'archived' && p.status !== 'archived') return false;
      if (statusFilter === 'low_stock' && (p.status !== 'active' || p.stock > p.reorderLevel)) return false;
      if (statusFilter === 'out_of_stock' && (p.status !== 'active' || p.stock > 0)) return false;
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

    list.sort((a, b) => {
      const dir = sortAsc ? 1 : -1;
      if (sortBy === 'stock') return (a.stock - b.stock) * dir;
      if (sortBy === 'price') return (a.sellingPrice - b.sellingPrice) * dir;
      return a.name.localeCompare(b.name) * dir;
    });
    return list;
  }, [products, search, categoryFilter, statusFilter, sortBy, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  function toggleSort(col: 'name' | 'stock' | 'price') {
    if (sortBy === col) setSortAsc((v) => !v);
    else {
      setSortBy(col);
      setSortAsc(true);
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProduct) return;
    setSaving(true);
    try {
      if (editingProduct.id) {
        const res = await api.updateProduct(editingProduct.id, editingProduct);
        onProductsChanged((prev) => prev.map((p) => (p.id === res.product.id ? res.product : p)));
        onToast('success', `Updated ${res.product.name}.`);
      } else {
        const res = await api.createProduct(editingProduct);
        onProductsChanged((prev) => [res.product, ...prev]);
        onToast('success', `Added ${res.product.name} (${res.product.sku}).`);
      }
      setEditingProduct(null);
      setFormDirty(false);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAdjustStock(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;
    setSaving(true);
    try {
      const res = await api.adjustInventory({
        productId: adjustTarget.id,
        type: adjustType,
        quantity: Number(adjustQty),
        reason: adjustReason,
      });
      onProductsChanged((prev) => prev.map((p) => (p.id === res.product.id ? res.product : p)));
      onMovementAdded(res.movement);
      onToast('success', `Updated stock for ${res.product.name} to ${res.product.stock}.`);
      setAdjustTarget(null);
      setAdjustReason('');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to adjust stock.');
    } finally {
      setSaving(false);
    }
  }

  async function handleBulk(action: string, extra?: { percent?: number }) {
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      const res = await api.bulkUpdateProducts({
        productIds: selectedIds,
        action,
        ...extra,
      });
      const updatedMap = new Map(res.products.map((p) => [p.id, p]));
      onProductsChanged((prev) => prev.map((p) => updatedMap.get(p.id) ?? p));
      onToast('success', `Updated ${res.updatedCount} products.`);
      setSelectedIds([]);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Bulk update failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleExportCsv() {
    try {
      const csv = await api.exportProductsCsv();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kestrel-inventory.csv';
      a.click();
      URL.revokeObjectURL(url);
      onToast('success', 'Inventory CSV downloaded.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Export failed.');
    }
  }

  async function handleImportCsv(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.importProductsCsv(csvInput);
      const boot = await api.bootstrap();
      onProductsChanged(() => boot.products);
      onToast('success', `Imported ${res.imported} new products.`);
      setImportOpen(false);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleArchiveConfirm() {
    if (!archiveTarget) return;
    setSaving(true);
    try {
      const nextStatus = archiveTarget.status === 'archived' ? 'active' : 'archived';
      const res = await api.updateProduct(archiveTarget.id, { status: nextStatus });
      onProductsChanged((prev) => prev.map((p) => (p.id === res.product.id ? res.product : p)));
      onToast('info', `${res.product.name} marked as ${nextStatus}.`);
      setArchiveTarget(null);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Products & Inventory
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Manage SKUs, pricing floors, reorder levels, and full stock movement audit trails.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" />
                Import CSV
              </button>
              <button
                type="button"
                onClick={() => openNewProductModal()}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Product
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
        <button
          type="button"
          onClick={() => setSubTab('catalog')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
            subTab === 'catalog'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Package className="h-3.5 w-3.5" />
          Catalog ({products.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('movements')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
            subTab === 'movements'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Stock Movements ({movements.length})
        </button>
      </div>

      {subTab === 'catalog' ? (
        <div className="space-y-4">
          {/* Filters & Bulk Actions */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by product name, SKU, or barcode..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-2 focus:outline-indigo-600"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by category"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="all">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by stock status"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="low_stock">Low Stock</option>
                <option value="out_of_stock">Out of Stock</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          {canWrite && selectedIds.length > 0 && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-indigo-900 dark:text-indigo-200">
                {selectedIds.length} products selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleBulk('price_percent', { percent: 5 })}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50"
                >
                  +5% Price
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleBulk('archive')}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-rose-700 dark:text-rose-400 hover:bg-rose-50"
                >
                  Archive Selected
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-xs text-slate-600 dark:text-slate-400 px-2"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {paginated.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No matching products found"
              description="Try clearing your search or category filter, or add a new SKU to the catalog."
              actionLabel={canWrite ? 'Add Product' : undefined}
              onAction={canWrite ? () => openNewProductModal() : undefined}
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {canWrite && (
                        <th className="py-3 pl-4 pr-2 w-8">
                          <input
                            type="checkbox"
                            aria-label="Select all visible products"
                            checked={
                              paginated.length > 0 &&
                              paginated.every((p) => selectedIds.includes(p.id))
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedIds(paginated.map((p) => p.id));
                              } else {
                                setSelectedIds([]);
                              }
                            }}
                          />
                        </th>
                      )}
                      <th className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => toggleSort('name')}
                          className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          Product <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-3 px-3">Category · Supplier</th>
                      {canViewCost && <th className="py-3 px-3 text-right">Cost</th>}
                      <th className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort('price')}
                          className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          Selling <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort('stock')}
                          className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          Stock <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="py-3 px-3">Status</th>
                      {(canAdjust || canWrite) && <th className="py-3 px-4 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {paginated.map((p) => {
                      const supplierName =
                        suppliers.find((s) => s.id === p.supplierId)?.name || 'Direct';
                      const stockTone =
                        p.status === 'archived'
                          ? 'neutral'
                          : p.stock === 0
                            ? 'danger'
                            : p.stock <= p.reorderLevel
                              ? 'warning'
                              : 'success';
                      const stockLabel =
                        p.status === 'archived'
                          ? 'Archived'
                          : p.stock === 0
                            ? 'Out of stock'
                            : p.stock <= p.reorderLevel
                              ? 'Low stock'
                              : 'In stock';

                      return (
                        <tr
                          key={p.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          {canWrite && (
                            <td className="py-3 pl-4 pr-2">
                              <input
                                type="checkbox"
                                aria-label={`Select ${p.name}`}
                                checked={selectedIds.includes(p.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedIds((prev) => [...prev, p.id]);
                                  } else {
                                    setSelectedIds((prev) => prev.filter((id) => id !== p.id));
                                  }
                                }}
                              />
                            </td>
                          )}
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <ProductThumbnail
                                name={p.name}
                                category={p.category}
                                imageUrl={p.imageUrl}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[230px]">
                                  {p.name}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                  {p.sku}
                                  {p.variants.length > 0 && ` · ${p.variants.length} variants`}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                            <div>{p.category}</div>
                            <div className="text-[11px] text-slate-400">{supplierName}</div>
                          </td>
                          {canViewCost && (
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {formatMoney(p.costPrice, sym)}
                            </td>
                          )}
                          <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatMoney(p.sellingPrice, sym)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {p.stock} {p.unit}
                            </div>
                            <div className="text-[10px] text-slate-400">Min {p.reorderLevel}</div>
                          </td>
                          <td className="py-3 px-3">
                            <StatusIndicator tone={stockTone} label={stockLabel} />
                          </td>
                          {(canAdjust || canWrite) && (
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {canAdjust && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAdjustTarget(p);
                                      setAdjustType('stock_in');
                                      setAdjustQty('10');
                                      setAdjustReason('');
                                    }}
                                    title="Adjust Stock"
                                    className="px-2 py-1 rounded-md text-[11px] font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                                  >
                                    <SlidersHorizontal className="h-3 w-3" />
                                    Stock
                                  </button>
                                )}
                                {canWrite && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setFormDirty(false);
                                        setEditingProduct({ ...p });
                                      }}
                                      aria-label={`Edit ${p.name}`}
                                      className="p-1.5 rounded-md text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openNewProductModal(p)}
                                      aria-label={`Duplicate ${p.name}`}
                                      className="p-1.5 rounded-md text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      <Copy className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setArchiveTarget(p)}
                                      aria-label={`Archive ${p.name}`}
                                      className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      <Archive className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} of{' '}
                  {filtered.length} products
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="px-2 font-mono">
                    {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Inventory Movements Audit Trail */
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-3">Product</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3 text-right">Change</th>
                  <th className="py-3 px-3 text-right">Stock Before → After</th>
                  <th className="py-3 px-3">Reason</th>
                  <th className="py-3 px-4">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {movements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(m.createdAt)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{m.productName}</div>
                      <div className="text-[11px] font-mono text-slate-400">{m.sku}</div>
                    </td>
                    <td className="py-3 px-3">
                      <StatusIndicator
                        tone={m.quantityDelta >= 0 ? 'success' : 'warning'}
                        label={m.type.replace('_', ' ')}
                      />
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums">
                      <span className={m.quantityDelta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {m.previousStock} → {m.newStock}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300 max-w-xs">{m.reason}</td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {m.performedByName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Product Modal */}
      <Modal
        open={Boolean(editingProduct)}
        onClose={() => {
          if (formDirty) setDiscardConfirmOpen(true);
          else setEditingProduct(null);
        }}
        title={editingProduct?.id ? 'Edit Product' : 'Add New Product'}
        subtitle="All prices are validated against minimum selling floor rules."
        maxWidth="max-w-2xl"
      >
        {editingProduct && (
          <form onSubmit={handleSaveProduct} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={editingProduct.name ?? ''}
                  onChange={(e) => {
                    setFormDirty(true);
                    setEditingProduct({ ...editingProduct, name: e.target.value });
                  }}
                  placeholder="e.g. Precision Scale"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  SKU *
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingProduct.id)}
                  value={editingProduct.sku ?? ''}
                  onChange={(e) => {
                    setFormDirty(true);
                    setEditingProduct({ ...editingProduct, sku: e.target.value.toUpperCase() });
                  }}
                  placeholder="KST-SCL-015"
                  className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Category
                </label>
                <input
                  type="text"
                  value={editingProduct.category ?? ''}
                  onChange={(e) => {
                    setFormDirty(true);
                    setEditingProduct({ ...editingProduct, category: e.target.value });
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Supplier
                </label>
                <select
                  value={editingProduct.supplierId ?? ''}
                  onChange={(e) => {
                    setFormDirty(true);
                    setEditingProduct({ ...editingProduct, supplierId: e.target.value });
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Purchase Cost ({sym})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={editingProduct.costPrice ?? 0}
                  onChange={(e) => {
                    setFormDirty(true);
                    setEditingProduct({ ...editingProduct, costPrice: Number(e.target.value) });
                  }}
                  className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Selling Price ({sym})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={editingProduct.sellingPrice ?? 0}
                  onChange={(e) => {
                    setFormDirty(true);
                    setEditingProduct({ ...editingProduct, sellingPrice: Number(e.target.value) });
                  }}
                  className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Minimum Selling Price ({sym})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={editingProduct.minSellingPrice ?? 0}
                  onChange={(e) => {
                    setFormDirty(true);
                    setEditingProduct({ ...editingProduct, minSellingPrice: Number(e.target.value) });
                  }}
                  className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                {!editingProduct.id && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Opening Stock
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={editingProduct.stock ?? 0}
                      onChange={(e) => {
                        setFormDirty(true);
                        setEditingProduct({ ...editingProduct, stock: Number(e.target.value) });
                      }}
                      className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                    />
                  </div>
                )}
                <div className={editingProduct.id ? 'col-span-2' : ''}>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Reorder Level
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editingProduct.reorderLevel ?? 5}
                    onChange={(e) => {
                      setFormDirty(true);
                      setEditingProduct({ ...editingProduct, reorderLevel: Number(e.target.value) });
                    }}
                    className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={editingProduct.description ?? ''}
                onChange={(e) => {
                  setFormDirty(true);
                  setEditingProduct({ ...editingProduct, description: e.target.value });
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  if (formDirty) setDiscardConfirmOpen(true);
                  else setEditingProduct(null);
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingProduct.id ? 'Save Changes' : 'Create Product'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={`Adjust Stock · ${adjustTarget?.name ?? ''}`}
        subtitle={`Current stock: ${adjustTarget?.stock ?? 0} ${adjustTarget?.unit ?? 'units'}`}
      >
        <form onSubmit={handleAdjustStock} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Movement Type
              </label>
              <select
                value={adjustType}
                onChange={(e) => setAdjustType(e.target.value as InventoryMovement['type'])}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="stock_in">Stock In (Receive)</option>
                <option value="stock_out">Stock Out</option>
                <option value="adjustment">Cycle Adjustment (+/-)</option>
                <option value="return">Supplier / Customer Return</option>
                <option value="transfer">Warehouse Transfer Out</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Quantity
              </label>
              <input
                type="number"
                required
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                className="w-full font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Reason for Audit Trail *
            </label>
            <input
              type="text"
              required
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="e.g. Received PO #8890 from supplier"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setAdjustTarget(null)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {saving ? 'Recording...' : 'Record Movement'}
            </button>
          </div>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Products from CSV"
        subtitle="Max 100 rows per batch. Duplicate SKUs are automatically skipped."
      >
        <form onSubmit={handleImportCsv} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Upload .csv file (optional) or paste below
            </label>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 512_000) {
                  onToast('error', 'CSV file must be under 500 KB.');
                  return;
                }
                const reader = new FileReader();
                reader.onload = () => setCsvInput(String(reader.result ?? ''));
                reader.readAsText(file);
              }}
              className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-indigo-50 file:text-indigo-700"
            />
          </div>
          <textarea
            rows={5}
            value={csvInput}
            onChange={(e) => setCsvInput(e.target.value)}
            className="w-full font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3"
          />
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {saving ? 'Importing...' : 'Import Products'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={archiveTarget?.status === 'archived' ? 'Restore Product' : 'Archive Product'}
        message={`Are you sure you want to ${archiveTarget?.status === 'archived' ? 'restore' : 'archive'} "${archiveTarget?.name}"? Archived products are hidden from POS checkout.`}
        confirmLabel={archiveTarget?.status === 'archived' ? 'Restore' : 'Archive'}
        tone={archiveTarget?.status === 'archived' ? 'primary' : 'danger'}
        loading={saving}
        onConfirm={handleArchiveConfirm}
        onCancel={() => setArchiveTarget(null)}
      />

      <ConfirmDialog
        open={discardConfirmOpen}
        title="Discard unsaved changes?"
        message="You have unsaved product edits. Closing now will discard those changes."
        confirmLabel="Discard"
        onConfirm={() => {
          setDiscardConfirmOpen(false);
          setEditingProduct(null);
          setFormDirty(false);
        }}
        onCancel={() => setDiscardConfirmOpen(false)}
      />
    </div>
  );
}
