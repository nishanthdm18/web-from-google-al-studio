import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  Bot,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  Search,
  Settings,
  ShoppingCart,
  Store,
  Sun,
  Tag,
  Users,
  X,
} from 'lucide-react';
import type {
  AuditLog,
  BusinessSettings,
  Customer,
  InventoryMovement,
  Order,
  Product,
  Promotion,
  PublicUser,
  Supplier,
} from './types/domain';
import { api, setAuthToken } from './services/api';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView, type NavSection } from './components/DashboardView';
import { ProductsView } from './components/ProductsView';
import { PosView } from './components/PosView';
import { OrdersView } from './components/OrdersView';
import { OffersView } from './components/OffersView';
import { DirectoryView } from './components/DirectoryView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { AssistantPanel } from './components/AssistantPanel';
import { Modal, ToastContainer, type ToastItem } from './components/ui/Primitives';

export default function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [demoLoginEnabled, setDemoLoginEnabled] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [section, setSection] = useState<NavSection>('dashboard');
  const [sectionFilter, setSectionFilter] = useState<string | undefined>(undefined);
  const [newProductTrigger, setNewProductTrigger] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [assistantDrawerOpen, setAssistantDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return typeof window !== 'undefined' && localStorage.getItem('kestrel_theme') === 'dark'
      ? 'dark'
      : 'light';
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback(
    (tone: ToastItem['tone'], message: string) => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, tone, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [],
  );

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('kestrel_theme', theme);
  }, [theme]);

  const loadWorkspace = useCallback(async () => {
    const boot = await api.bootstrap();
    setUser(boot.user);
    setProducts(boot.products);
    setSuppliers(boot.suppliers);
    setCustomers(boot.customers);
    setPromotions(boot.promotions);
    setOrders(boot.orders);
    setMovements(boot.movements);
    setSettings(boot.settings);
    setUsers(boot.users);
    setAuditLogs(boot.auditLogs);
  }, []);

  // Initial session check
  useEffect(() => {
    api
      .me()
      .then(async (res) => {
        setDemoLoginEnabled(res.demoLoginEnabled);
        if (res.user) {
          await loadWorkspace();
        }
      })
      .catch(() => {
        // Not signed in
      })
      .finally(() => setAuthLoading(false));
  }, [loadWorkspace]);

  // Global keyboard shortcuts (Cmd/Ctrl+K for search)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function handleAuthenticated(authedUser: PublicUser) {
    setUser(authedUser);
    await loadWorkspace();
    pushToast('success', `Signed in as ${authedUser.name} (${authedUser.role}).`);
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setSection('dashboard');
  }

  function navigateTo(next: NavSection, filterHint?: string) {
    setSection(next);
    setSectionFilter(filterHint);
    setMobileNavOpen(false);
    setQuickActionsOpen(false);
    setNotifOpen(false);
  }

  const notifications = useMemo(() => {
    const list: Array<{ id: string; title: string; target: NavSection; filter?: string }> = [];
    const lowStock = products.filter((p) => p.status === 'active' && p.stock <= p.reorderLevel);
    if (lowStock.length > 0) {
      list.push({
        id: 'n_low',
        title: `${lowStock.length} products are low or out of stock`,
        target: 'products',
        filter: 'low_stock',
      });
    }
    const pending = orders.filter((o) => o.orderStatus === 'pending');
    if (pending.length > 0) {
      list.push({
        id: 'n_pend',
        title: `${pending.length} order awaiting customer pickup`,
        target: 'orders',
        filter: 'pending',
      });
    }
    const scheduled = promotions.filter((p) => p.status === 'scheduled');
    if (scheduled.length > 0) {
      list.push({
        id: 'n_sched',
        title: `${scheduled.length} scheduled promotion upcoming`,
        target: 'offers',
      });
    }
    return list;
  }, [products, orders, promotions]);

  const globalResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return { products: [], orders: [], customers: [] };
    return {
      products: products
        .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
        .slice(0, 4),
      orders: orders
        .filter((o) => o.orderNumber.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q))
        .slice(0, 4),
      customers: customers
        .filter((c) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
        .slice(0, 4),
    };
  }, [globalQuery, products, orders, customers]);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120]">
        <div className="text-xs font-medium text-slate-500">Loading Kestrel workspace...</div>
      </div>
    );
  }

  if (!user || !settings) {
    return (
      <>
        <AuthScreen demoLoginEnabled={demoLoginEnabled} onAuthenticated={handleAuthenticated} />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: true },
    { id: 'pos', label: 'Point of Sale', icon: ShoppingCart, visible: user.permissions.includes('pos:sell') },
    { id: 'products', label: 'Products & Stock', icon: Package, visible: user.permissions.includes('products:view') },
    { id: 'orders', label: 'Orders & History', icon: Receipt, visible: user.permissions.includes('orders:view') },
    { id: 'offers', label: 'Offers & Loyalty', icon: Tag, visible: user.permissions.includes('promotions:view') },
    { id: 'directory', label: 'Customers & Suppliers', icon: Users, visible: user.permissions.includes('customers:view') },
    { id: 'reports', label: 'Reports', icon: BarChart3, visible: user.permissions.includes('reports:view') },
    { id: 'assistant', label: 'Inventory Assistant', icon: Bot, visible: user.permissions.includes('assistant:use') },
    { id: 'settings', label: 'Settings', icon: Settings, visible: true },
  ];

  const currentNavLabel = navItems.find((n) => n.id === section)?.label || 'Workspace';

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 no-print">
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Store className="h-4 w-4" />
          </div>
          <span className="font-display text-base font-bold tracking-tight truncate">
            Kestrel
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 px-2 py-2">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="h-8 w-8 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center text-xs font-semibold shrink-0">
                {user.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">{user.name}</div>
              <div className="text-[11px] text-slate-500 capitalize">{user.role}</div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col z-10">
            <div className="h-16 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="font-display text-base font-bold">Kestrel</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 rounded-lg text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems
                .filter((i) => i.visible)
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium ${
                        section === item.id
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </nav>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-rose-600"
              >
                <LogOut className="h-4 w-4" /> Sign out ({user.name})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Wrapper */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
              <span className="hidden sm:inline">{settings.businessName}</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-500 dark:text-slate-300 hover:border-slate-300 whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Search</span>
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                ⌘K
              </kbd>
            </button>

            {/* Quick Actions Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setQuickActionsOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Quick Actions</span>
              </button>

              {quickActionsOpen && (
                <div className="absolute right-0 mt-2 w-52 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg py-1.5 z-40 text-xs">
                  {user.permissions.includes('pos:sell') && (
                    <button
                      type="button"
                      onClick={() => navigateTo('pos')}
                      className="w-full text-left px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      New POS Sale
                    </button>
                  )}
                  {user.permissions.includes('products:write') && (
                    <button
                      type="button"
                      onClick={() => {
                        navigateTo('products');
                        setNewProductTrigger((n) => n + 1);
                      }}
                      className="w-full text-left px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Add New Product
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigateTo('products', 'low_stock')}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    View Low-Stock Items
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('reports')}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Generate Business Report
                  </button>
                </div>
              )}
            </div>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setQuickActionsOpen(false);
                }}
                aria-label="Notifications"
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" />
                {notifications.length > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-amber-600 text-white text-[10px] font-mono flex items-center justify-center">
                    {notifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg p-3 z-40 space-y-2 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 pb-1 border-b border-slate-100 dark:border-slate-800">
                    Actionable Reminders
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-slate-500 py-2">All caught up.</p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => navigateTo(n.target, n.filter)}
                        className="w-full text-left p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        {n.title}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label="Toggle light or dark mode"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {section === 'dashboard' && (
            <DashboardView
              user={user}
              products={products}
              orders={orders}
              promotions={promotions}
              settings={settings}
              onNavigate={navigateTo}
              onOpenNewProduct={() => {
                navigateTo('products');
                setNewProductTrigger((n) => n + 1);
              }}
              onDismissOnboarding={async () => {
                const res = await api.updateSettings({ onboardingCompleted: true });
                setSettings(res.settings);
                pushToast('success', 'Setup checklist completed.');
              }}
            />
          )}

          {section === 'pos' && (
            <PosView
              user={user}
              products={products}
              customers={customers}
              settings={settings}
              onOrderCompleted={(ord, nextProds, nextCusts) => {
                setOrders((prev) => [ord, ...prev]);
                setProducts(nextProds);
                setCustomers(nextCusts);
                loadWorkspace();
              }}
              onCustomerAdded={(c) => setCustomers((prev) => [c, ...prev])}
              onToast={pushToast}
            />
          )}

          {section === 'products' && (
            <ProductsView
              user={user}
              products={products}
              suppliers={suppliers}
              movements={movements}
              settings={settings}
              initialFilter={sectionFilter}
              openCreateTrigger={newProductTrigger}
              onProductsChanged={setProducts}
              onMovementAdded={(m) => setMovements((prev) => [m, ...prev])}
              onToast={pushToast}
            />
          )}

          {section === 'orders' && (
            <OrdersView
              user={user}
              orders={orders}
              settings={settings}
              initialFilter={sectionFilter}
              onOrderUpdated={(updated) => {
                setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
                loadWorkspace();
              }}
              onToast={pushToast}
            />
          )}

          {section === 'offers' && (
            <OffersView
              user={user}
              promotions={promotions}
              products={products}
              customers={customers}
              settings={settings}
              onPromotionsChanged={setPromotions}
              onToast={pushToast}
            />
          )}

          {section === 'directory' && (
            <DirectoryView
              user={user}
              customers={customers}
              suppliers={suppliers}
              orders={orders}
              products={products}
              settings={settings}
              onCustomersChanged={setCustomers}
              onSuppliersChanged={setSuppliers}
              onToast={pushToast}
            />
          )}

          {section === 'reports' && (
            <ReportsView
              user={user}
              products={products}
              orders={orders}
              customers={customers}
              movements={movements}
              settings={settings}
              onToast={pushToast}
            />
          )}

          {section === 'assistant' && (
            <div className="space-y-4">
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-tight">
                  Inventory Assistant
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Ask questions, review slow-moving inventory, or draft offers with confirmation safeguards.
                </p>
              </div>
              <AssistantPanel
                user={user}
                embedded
                onPromotionCreated={(promo) => setPromotions((prev) => [promo, ...prev])}
                onToast={pushToast}
              />
            </div>
          )}

          {section === 'settings' && (
            <SettingsView
              user={user}
              settings={settings}
              users={users}
              auditLogs={auditLogs}
              theme={theme}
              onToggleTheme={setTheme}
              onSettingsUpdated={setSettings}
              onUserUpdated={setUser}
              onTeamUpdated={(u) => setUsers((prev) => prev.map((item) => (item.id === u.id ? u : item)))}
              onToast={pushToast}
            />
          )}
        </main>
      </div>

      {/* Floating Inventory Assistant Button & Drawer */}
      {section !== 'assistant' && user.permissions.includes('assistant:use') && (
        <div className="no-print">
          {!assistantDrawerOpen ? (
            <button
              type="button"
              onClick={() => setAssistantDrawerOpen(true)}
              className="fixed bottom-5 right-5 z-40 h-12 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg inline-flex items-center gap-2 text-xs font-semibold transition-transform hover:scale-[1.02]"
            >
              <Bot className="h-4 w-4" />
              <span>Inventory Assistant</span>
            </button>
          ) : (
            <div className="fixed bottom-4 right-4 z-50 w-[92vw] sm:w-[420px] h-[560px] max-h-[82vh] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
              <AssistantPanel
                user={user}
                onClose={() => setAssistantDrawerOpen(false)}
                onPromotionCreated={(promo) => setPromotions((prev) => [promo, ...prev])}
                onToast={pushToast}
              />
            </div>
          )}
        </div>
      )}

      {/* Global Search Modal (Cmd+K) */}
      <Modal
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        title="Global Workspace Search"
        subtitle="Jump to products, SKUs, orders, or customers"
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <input
            type="search"
            autoFocus
            value={globalQuery}
            onChange={(e) => setGlobalQuery(e.target.value)}
            placeholder="Type product name, SKU, order #, or customer..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm"
          />

          <div className="space-y-3 text-xs">
            {globalResults.products.length > 0 && (
              <div>
                <div className="font-semibold text-slate-500 mb-1">Products</div>
                {globalResults.products.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setGlobalSearchOpen(false);
                      navigateTo('products');
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex justify-between"
                  >
                    <span>{p.name}</span>
                    <span className="font-mono text-slate-400">{p.sku} · {p.stock} left</span>
                  </button>
                ))}
              </div>
            )}
            {globalResults.orders.length > 0 && (
              <div>
                <div className="font-semibold text-slate-500 mb-1">Orders</div>
                {globalResults.orders.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setGlobalSearchOpen(false);
                      navigateTo('orders');
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex justify-between"
                  >
                    <span className="font-mono">{o.orderNumber}</span>
                    <span className="text-slate-500">{o.customerName}</span>
                  </button>
                ))}
              </div>
            )}
            {globalResults.customers.length > 0 && (
              <div>
                <div className="font-semibold text-slate-500 mb-1">Customers</div>
                {globalResults.customers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setGlobalSearchOpen(false);
                      navigateTo('directory');
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex justify-between"
                  >
                    <span>{c.name}</span>
                    <span className="text-slate-400 capitalize">{c.loyaltyTier}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
