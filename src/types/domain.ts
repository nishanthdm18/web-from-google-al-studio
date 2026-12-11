export type UserRole = 'admin' | 'manager' | 'cashier' | 'viewer';

export type Permission =
  | 'dashboard:view'
  | 'products:view'
  | 'products:view_cost'
  | 'products:write'
  | 'inventory:adjust'
  | 'pos:sell'
  | 'pos:approve_discount'
  | 'pos:override_stock'
  | 'orders:view'
  | 'orders:refund'
  | 'customers:view'
  | 'customers:write'
  | 'suppliers:view'
  | 'suppliers:write'
  | 'promotions:view'
  | 'promotions:write'
  | 'reports:view'
  | 'reports:view_profit'
  | 'reports:export'
  | 'settings:view'
  | 'settings:write'
  | 'users:manage'
  | 'audit:view'
  | 'assistant:use';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl?: string;
  emailVerified: boolean;
  passwordHash: string | null;
  status: 'active' | 'disabled';
  language: string;
  themePreference: 'light' | 'dark' | 'system';
  notificationsEnabled: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export type PublicUser = Omit<User, 'passwordHash'> & {
  permissions: Permission[];
  isDemoSession?: boolean;
};

export interface ProductVariant {
  id: string;
  label: string;
  skuSuffix: string;
  stock: number;
  priceDelta: number;
}

export type ProductStatus = 'active' | 'archived';

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  supplierId: string;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  minSellingPrice: number;
  stock: number;
  reorderLevel: number;
  status: ProductStatus;
  imageUrl?: string;
  description?: string;
  variants: ProductVariant[];
  updatedAt: string;
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
  paymentTerms: string;
  leadTimeDays: number;
  balanceOwed: number;
  notes: string;
  createdAt: string;
}

export type LoyaltyTier = 'bronze' | 'silver' | 'gold' | 'platinum';

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  segment: 'regular' | 'vip' | 'wholesale' | 'new';
  loyaltyTier: LoyaltyTier;
  loyaltyPoints: number;
  walletBalance: number;
  totalSpent: number;
  orderCount: number;
  birthday?: string;
  notes: string;
  lastOrderAt?: string;
  createdAt: string;
}

export type PromotionType = 'percentage' | 'fixed' | 'bxgy' | 'quantity' | 'bundle';
export type PromotionScope = 'store' | 'category' | 'product' | 'supplier' | 'customer_tier' | 'first_purchase';
export type PromotionStatus = 'draft' | 'scheduled' | 'active' | 'paused' | 'expired' | 'archived';

export interface Promotion {
  id: string;
  name: string;
  description: string;
  type: PromotionType;
  scope: PromotionScope;
  status: PromotionStatus;
  value: number; // percentage (e.g. 15) or fixed currency amount
  couponCode?: string;
  autoApply: boolean;
  stackable: boolean;
  priority: number;
  minOrderValue: number;
  minQuantity?: number;
  buyQty?: number;
  getQty?: number;
  targetCategory?: string;
  targetProductIds?: string[];
  bundleProductIds?: string[];
  targetSupplierId?: string;
  targetTiers?: LoyaltyTier[];
  scheduleLabel?: string;
  weekendOnly?: boolean;
  oneTimePerCustomer?: boolean;
  usageLimit?: number;
  usageCount: number;
  revenueGenerated: number;
  discountCostTotal: number;
  startDate: string;
  endDate: string;
  createdBy: string;
  createdAt: string;
}

export interface OrderItem {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  discountAmount: number;
  appliedPromoName?: string;
  finalLineTotal: number;
  note?: string;
}

export type PaymentMethod = 'cash' | 'card' | 'upi' | 'split' | 'wallet';
export type PaymentStatus = 'paid' | 'pending' | 'refunded' | 'partially_refunded';
export type OrderStatus = 'completed' | 'pending' | 'cancelled' | 'refunded';

export interface SplitPayment {
  method: 'cash' | 'card' | 'upi' | 'wallet';
  amount: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId?: string;
  customerName: string;
  cashierId: string;
  cashierName: string;
  items: OrderItem[];
  subtotal: number;
  promoDiscountTotal: number;
  manualDiscountTotal: number;
  manualDiscountReason?: string;
  approvedByUserName?: string;
  loyaltyDiscountTotal: number;
  pointsRedeemed: number;
  pointsEarned: number;
  appliedPromotionIds: string[];
  appliedPromotionNames: string[];
  couponCode?: string;
  taxRate: number;
  taxAmount: number;
  total: number;
  totalCost: number;
  profit: number;
  paymentMethod: PaymentMethod;
  splitPayments?: SplitPayment[];
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  notes?: string;
  refundReason?: string;
  refundedAt?: string;
  createdAt: string;
}

export type MovementType = 'stock_in' | 'stock_out' | 'sale' | 'return' | 'adjustment' | 'transfer';

export interface InventoryMovement {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  type: MovementType;
  quantityDelta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  referenceId?: string;
  performedById: string;
  performedByName: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType: 'auth' | 'product' | 'inventory' | 'order' | 'promotion' | 'customer' | 'supplier' | 'settings' | 'user';
  targetId?: string;
  summary: string;
  createdAt: string;
}

export interface BusinessSettings {
  businessName: string;
  legalName: string;
  email: string;
  phone: string;
  address: string;
  currencyCode: string;
  currencySymbol: string;
  taxName: string;
  taxRatePercent: number;
  receiptFooter: string;
  showSkuOnReceipt: boolean;
  lowStockEmailAlerts: boolean;
  dailySummaryAlerts: boolean;
  manualDiscountApprovalThresholdPercent: number;
  loyaltyEnabled: boolean;
  pointsPerCurrencyUnit: number;
  pointValueInCurrency: number;
  maxPointsRedeemPercent: number;
  onboardingCompleted: boolean;
}

export interface PromotionEvaluationResult {
  subtotal: number;
  promoDiscountTotal: number;
  manualDiscountTotal: number;
  loyaltyDiscountTotal: number;
  totalDiscount: number;
  taxAmount: number;
  total: number;
  pointsEarned: number;
  pointsRedeemed: number;
  appliedPromotions: Array<{
    id: string;
    name: string;
    discountAmount: number;
    type: PromotionType;
  }>;
  lineDiscounts: Record<string, { discountAmount: number; promoName?: string }>;
  requiresManagerApproval: boolean;
  couponError?: string;
  warnings: string[];
}

export interface AssistantActionProposal {
  id: string;
  actionType: 'create_promotion' | 'adjust_stock' | 'archive_product';
  title: string;
  description: string;
  impactSummary: string;
  riskNote?: string;
  payload: Record<string, unknown>;
}

export interface AssistantResponse {
  reply: string;
  provider: 'gemini' | 'local-advisor';
  insights?: string[];
  proposedAction?: AssistantActionProposal | null;
}
