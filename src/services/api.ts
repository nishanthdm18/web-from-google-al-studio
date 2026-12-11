import type {
  AssistantResponse,
  AuditLog,
  BusinessSettings,
  Customer,
  InventoryMovement,
  Order,
  Product,
  Promotion,
  PromotionEvaluationResult,
  PublicUser,
  Supplier,
  UserRole,
} from '../types/domain';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  data?: Record<string, unknown>;

  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryToken) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    if (!res.ok) {
      throw new ApiError('Failed to export CSV.', res.status);
    }
    return (await res.text()) as unknown as T;
  }

  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      (json.error as string) || `Request failed (${res.status})`,
      res.status,
      json,
    );
  }
  return json as T;
}

export interface BootstrapPayload {
  user: PublicUser;
  products: Product[];
  suppliers: Supplier[];
  customers: Customer[];
  promotions: Promotion[];
  orders: Order[];
  movements: InventoryMovement[];
  settings: BusinessSettings;
  users: PublicUser[];
  auditLogs: AuditLog[];
}

export const api = {
  me: () => request<{ user: PublicUser | null; demoLoginEnabled: boolean }>('/api/auth/me'),

  login: (body: { email: string; password: string; rememberMe: boolean }) =>
    request<{ user: PublicUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  demoSession: (role: UserRole) =>
    request<{ user: PublicUser; token: string }>('/api/auth/demo-session', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),

  register: (body: { name: string; email: string; password: string }) =>
    request<{ message: string; verificationPreviewToken?: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  verifyEmail: (token: string) =>
    request<{ message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),

  forgotPassword: (email: string) =>
    request<{ message: string; resetPreviewToken?: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  resetPassword: (body: { token: string; password: string }) =>
    request<{ message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  logout: () => request<{ message: string }>('/api/auth/logout', { method: 'POST' }),

  updateProfile: (body: Record<string, unknown>) =>
    request<{ user: PublicUser }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  bootstrap: () => request<BootstrapPayload>('/api/bootstrap'),

  createProduct: (body: Partial<Product>) =>
    request<{ product: Product }>('/api/products', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateProduct: (id: string, body: Partial<Product>) =>
    request<{ product: Product }>(`/api/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  bulkUpdateProducts: (body: { productIds: string[]; action: string; percent?: number; category?: string }) =>
    request<{ updatedCount: number; products: Product[] }>('/api/products/bulk-update', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  importProductsCsv: (csv: string) =>
    request<{ imported: number }>('/api/products/import', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    }),

  exportProductsCsv: () => request<string>('/api/products/export'),

  adjustInventory: (body: { productId: string; type: InventoryMovement['type']; quantity: number; reason: string }) =>
    request<{ product: Product; movement: InventoryMovement }>('/api/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  previewPos: (body: Record<string, unknown>) =>
    request<{ evaluation: PromotionEvaluationResult }>('/api/pos/preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  checkoutPos: (body: Record<string, unknown>) =>
    request<{ order: Order; products: Product[]; customers: Customer[] }>('/api/pos/checkout', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  refundOrder: (id: string, body: { reason: string; refundToWallet: boolean; restockItems: boolean }) =>
    request<{ order: Order }>(`/api/orders/${id}/refund`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createCustomer: (body: Partial<Customer>) =>
    request<{ customer: Customer }>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateCustomer: (id: string, body: Partial<Customer>) =>
    request<{ customer: Customer }>(`/api/customers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  createSupplier: (body: Partial<Supplier>) =>
    request<{ supplier: Supplier }>('/api/suppliers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createPromotion: (body: Partial<Promotion>) =>
    request<{ promotion: Promotion }>('/api/promotions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updatePromotion: (id: string, body: Partial<Promotion>) =>
    request<{ promotion: Promotion }>(`/api/promotions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  updateSettings: (body: Partial<BusinessSettings>) =>
    request<{ settings: BusinessSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  updateUserRole: (id: string, role: UserRole) =>
    request<{ user: PublicUser }>(`/api/users/${id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  askAssistant: (body: { prompt: string; history: Array<{ role: 'user' | 'assistant'; text: string }> }) =>
    request<AssistantResponse>('/api/assistant', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
