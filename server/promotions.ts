import type {
  BusinessSettings,
  Customer,
  Order,
  Product,
  Promotion,
  PromotionEvaluationResult,
} from '../src/types/domain.ts';

export interface CartItemInput {
  productId: string;
  quantity: number;
  note?: string;
}

export interface EvaluateCartParams {
  items: CartItemInput[];
  products: Product[];
  promotions: Promotion[];
  customer?: Customer | null;
  orders: Order[];
  couponCode?: string;
  manualDiscountPercent?: number;
  manualDiscountReason?: string;
  managerApproved?: boolean;
  redeemPoints?: number;
  removedPromotionIds?: string[];
  settings: BusinessSettings;
  now?: Date;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function isPromotionWithinSchedule(promo: Promotion, now: Date): boolean {
  if (promo.status !== 'active') return false;
  const start = new Date(promo.startDate).getTime();
  const end = new Date(promo.endDate).getTime();
  const ts = now.getTime();
  if (!Number.isNaN(start) && ts < start) return false;
  if (!Number.isNaN(end) && ts > end) return false;
  if (promo.weekendOnly) {
    const day = now.getDay();
    if (day !== 0 && day !== 6) {
      return false;
    }
  }
  return true;
}

function matchesScope(
  promo: Promotion,
  product: Product,
  customer: Customer | null | undefined,
  isFirstPurchase: boolean,
): boolean {
  switch (promo.scope) {
    case 'store':
      return true;
    case 'category':
      return Boolean(promo.targetCategory && product.category.toLowerCase() === promo.targetCategory.toLowerCase());
    case 'product':
      return Boolean(promo.targetProductIds?.includes(product.id));
    case 'supplier':
      return Boolean(promo.targetSupplierId && product.supplierId === promo.targetSupplierId);
    case 'customer_tier':
      return Boolean(customer && promo.targetTiers?.includes(customer.loyaltyTier));
    case 'first_purchase':
      return isFirstPurchase;
    default:
      return false;
  }
}

export function evaluateCartPricing(params: EvaluateCartParams): PromotionEvaluationResult {
  const now = params.now ?? new Date();
  const productMap = new Map(params.products.map((p) => [p.id, p]));
  const removedIds = new Set(params.removedPromotionIds ?? []);
  const warnings: string[] = [];

  let subtotal = 0;
  let minAllowedSubtotal = 0;
  const validItems: Array<{ product: Product; quantity: number; lineGross: number; lineMin: number }> = [];

  for (const item of params.items) {
    const product = productMap.get(item.productId);
    if (!product || item.quantity <= 0) continue;
    const qty = Math.floor(item.quantity);
    const lineGross = roundMoney(product.sellingPrice * qty);
    const lineMin = roundMoney(product.minSellingPrice * qty);
    subtotal = roundMoney(subtotal + lineGross);
    minAllowedSubtotal = roundMoney(minAllowedSubtotal + lineMin);
    validItems.push({ product, quantity: qty, lineGross, lineMin });
  }

  const isFirstPurchase = Boolean(
    params.customer &&
      params.customer.orderCount === 0 &&
      !params.orders.some((o) => o.customerId === params.customer?.id && o.orderStatus !== 'cancelled'),
  );

  const normalizedCoupon = params.couponCode?.trim().toUpperCase();
  let couponError: string | undefined;

  if (normalizedCoupon) {
    const couponMatch = params.promotions.find(
      (p) => p.couponCode && p.couponCode.toUpperCase() === normalizedCoupon,
    );
    if (!couponMatch) {
      couponError = `Coupon "${normalizedCoupon}" was not found.`;
    } else if (couponMatch.status === 'expired' || new Date(couponMatch.endDate).getTime() < now.getTime()) {
      couponError = `Coupon "${normalizedCoupon}" has expired.`;
    } else if (couponMatch.status !== 'active') {
      couponError = `Coupon "${normalizedCoupon}" is currently ${couponMatch.status}.`;
    } else if (couponMatch.usageLimit && couponMatch.usageCount >= couponMatch.usageLimit) {
      couponError = `Coupon "${normalizedCoupon}" has reached its usage limit.`;
    } else if (subtotal < couponMatch.minOrderValue) {
      couponError = `Coupon "${normalizedCoupon}" requires a minimum order of ${params.settings.currencySymbol}${couponMatch.minOrderValue.toFixed(2)}.`;
    } else if (
      couponMatch.oneTimePerCustomer &&
      params.customer &&
      params.orders.some(
        (o) =>
          o.customerId === params.customer?.id &&
          o.couponCode?.toUpperCase() === normalizedCoupon &&
          o.orderStatus !== 'cancelled',
      )
    ) {
      couponError = `Coupon "${normalizedCoupon}" can only be used once per customer.`;
    } else if (couponMatch.scope === 'customer_tier' && (!params.customer || !couponMatch.targetTiers?.includes(params.customer.loyaltyTier))) {
      couponError = `Coupon "${normalizedCoupon}" is restricted to ${couponMatch.targetTiers?.join(', ')} tier members.`;
    } else if (couponMatch.scope === 'first_purchase' && !isFirstPurchase) {
      couponError = `Coupon "${normalizedCoupon}" is only valid on a customer's first order.`;
    }
  }

  const eligibleCandidates: Array<{ promo: Promotion; discountAmount: number; lineMap: Record<string, number> }> = [];

  for (const promo of params.promotions) {
    if (removedIds.has(promo.id)) continue;
    if (!isPromotionWithinSchedule(promo, now)) continue;
    if (promo.usageLimit && promo.usageCount >= promo.usageLimit) continue;
    if (subtotal < promo.minOrderValue) continue;

    // Coupon-gated promos require the matching coupon
    if (promo.couponCode) {
      if (!normalizedCoupon || promo.couponCode.toUpperCase() !== normalizedCoupon) {
        continue;
      }
      if (couponError) continue;
    } else if (!promo.autoApply) {
      continue;
    }

    if (promo.scope === 'customer_tier' && (!params.customer || !promo.targetTiers?.includes(params.customer.loyaltyTier))) {
      continue;
    }
    if (promo.scope === 'first_purchase' && !isFirstPurchase) {
      continue;
    }

    let rawDiscount = 0;
    const lineMap: Record<string, number> = {};

    if (promo.type === 'bundle' && promo.bundleProductIds && promo.bundleProductIds.length >= 2) {
      const counts = new Map(validItems.map((vi) => [vi.product.id, vi.quantity]));
      const bundleSets = Math.min(...promo.bundleProductIds.map((pid) => counts.get(pid) ?? 0));
      if (bundleSets > 0) {
        rawDiscount = roundMoney(promo.value * bundleSets);
        const perProductShare = roundMoney(rawDiscount / promo.bundleProductIds.length);
        for (const pid of promo.bundleProductIds) {
          lineMap[pid] = perProductShare;
        }
      }
    } else if (promo.type === 'bxgy') {
      const buyQty = Math.max(1, promo.buyQty ?? 2);
      const getQty = Math.max(1, promo.getQty ?? 1);
      const groupSize = buyQty + getQty;
      for (const vi of validItems) {
        if (!matchesScope(promo, vi.product, params.customer, isFirstPurchase)) continue;
        const freeUnits = Math.floor(vi.quantity / groupSize) * getQty;
        if (freeUnits > 0) {
          const disc = roundMoney(freeUnits * vi.product.sellingPrice);
          rawDiscount = roundMoney(rawDiscount + disc);
          lineMap[vi.product.id] = disc;
        }
      }
    } else if (promo.type === 'quantity') {
      const minQty = Math.max(2, promo.minQuantity ?? 3);
      for (const vi of validItems) {
        if (!matchesScope(promo, vi.product, params.customer, isFirstPurchase)) continue;
        if (vi.quantity >= minQty) {
          const disc = roundMoney((vi.lineGross * promo.value) / 100);
          rawDiscount = roundMoney(rawDiscount + disc);
          lineMap[vi.product.id] = disc;
        }
      }
    } else if (promo.type === 'percentage') {
      for (const vi of validItems) {
        if (!matchesScope(promo, vi.product, params.customer, isFirstPurchase)) continue;
        const disc = roundMoney((vi.lineGross * promo.value) / 100);
        rawDiscount = roundMoney(rawDiscount + disc);
        lineMap[vi.product.id] = disc;
      }
    } else if (promo.type === 'fixed') {
      const matchingItems = validItems.filter((vi) =>
        matchesScope(promo, vi.product, params.customer, isFirstPurchase),
      );
      const matchingSubtotal = matchingItems.reduce((sum, vi) => sum + vi.lineGross, 0);
      if (matchingSubtotal > 0) {
        rawDiscount = Math.min(promo.value, matchingSubtotal);
        for (const vi of matchingItems) {
          lineMap[vi.product.id] = roundMoney((vi.lineGross / matchingSubtotal) * rawDiscount);
        }
      }
    }

    if (rawDiscount > 0) {
      eligibleCandidates.push({ promo, discountAmount: roundMoney(rawDiscount), lineMap });
    }
  }

  // Sort by priority desc, then highest discount desc
  eligibleCandidates.sort((a, b) => {
    if (b.promo.priority !== a.promo.priority) return b.promo.priority - a.promo.priority;
    return b.discountAmount - a.discountAmount;
  });

  const appliedPromotions: PromotionEvaluationResult['appliedPromotions'] = [];
  const lineDiscounts: Record<string, { discountAmount: number; promoName?: string }> = {};
  let promoDiscountTotal = 0;
  let hasExclusiveApplied = false;

  for (const candidate of eligibleCandidates) {
    if (hasExclusiveApplied) {
      continue;
    }
    if (!candidate.promo.stackable && appliedPromotions.length > 0) {
      // Only allow non-stackable promo if it beats current total promo discount and replaces nothing stackable improperly
      if (candidate.discountAmount <= promoDiscountTotal) {
        continue;
      }
      // Replace weaker previously selected offers
      appliedPromotions.length = 0;
      for (const key of Object.keys(lineDiscounts)) delete lineDiscounts[key];
      promoDiscountTotal = 0;
    }

    appliedPromotions.push({
      id: candidate.promo.id,
      name: candidate.promo.name,
      discountAmount: candidate.discountAmount,
      type: candidate.promo.type,
    });
    promoDiscountTotal = roundMoney(promoDiscountTotal + candidate.discountAmount);
    for (const [pid, amt] of Object.entries(candidate.lineMap)) {
      const prev = lineDiscounts[pid] ?? { discountAmount: 0 };
      lineDiscounts[pid] = {
        discountAmount: roundMoney(prev.discountAmount + amt),
        promoName: prev.promoName ? `${prev.promoName} + ${candidate.promo.name}` : candidate.promo.name,
      };
    }

    if (!candidate.promo.stackable) {
      hasExclusiveApplied = true;
    }
  }

  // Manual discount handling
  const requestedManualPct = Math.max(0, Math.min(80, Number(params.manualDiscountPercent ?? 0)));
  const threshold = params.settings.manualDiscountApprovalThresholdPercent;
  const requiresManagerApproval = requestedManualPct > threshold && !params.managerApproved;

  let manualDiscountTotal = 0;
  if (requestedManualPct > 0) {
    if (requiresManagerApproval) {
      warnings.push(`Manual discounts above ${threshold}% require Manager or Admin approval.`);
    } else {
      const remainingAfterPromo = Math.max(0, roundMoney(subtotal - promoDiscountTotal));
      manualDiscountTotal = roundMoney((remainingAfterPromo * requestedManualPct) / 100);
    }
  }

  // Loyalty points redemption
  let pointsRedeemed = 0;
  let loyaltyDiscountTotal = 0;
  if (params.settings.loyaltyEnabled && params.customer && (params.redeemPoints ?? 0) > 0) {
    const requestedPts = Math.floor(params.redeemPoints ?? 0);
    const availablePts = Math.max(0, params.customer.loyaltyPoints);
    const maxRedeemValue = roundMoney((subtotal * params.settings.maxPointsRedeemPercent) / 100);
    const maxPtsByOrder = Math.floor(maxRedeemValue / Math.max(0.001, params.settings.pointValueInCurrency));
    pointsRedeemed = Math.min(requestedPts, availablePts, maxPtsByOrder);
    loyaltyDiscountTotal = roundMoney(pointsRedeemed * params.settings.pointValueInCurrency);
  }

  // Guard against violating minimum selling price floor or negative totals
  const maxAllowedTotalDiscount = Math.max(0, roundMoney(subtotal - minAllowedSubtotal));
  let totalDiscount = roundMoney(promoDiscountTotal + manualDiscountTotal + loyaltyDiscountTotal);

  if (totalDiscount > maxAllowedTotalDiscount && subtotal > 0) {
    warnings.push(
      `Combined discounts were capped at ${params.settings.currencySymbol}${maxAllowedTotalDiscount.toFixed(2)} to protect minimum selling price rules.`,
    );
    const ratio = maxAllowedTotalDiscount / totalDiscount;
    promoDiscountTotal = roundMoney(promoDiscountTotal * ratio);
    manualDiscountTotal = roundMoney(manualDiscountTotal * ratio);
    loyaltyDiscountTotal = roundMoney(maxAllowedTotalDiscount - promoDiscountTotal - manualDiscountTotal);
    totalDiscount = maxAllowedTotalDiscount;
  }

  const discountedSubtotal = Math.max(0, roundMoney(subtotal - totalDiscount));
  const taxAmount = roundMoney((discountedSubtotal * params.settings.taxRatePercent) / 100);
  const total = roundMoney(discountedSubtotal + taxAmount);

  // Loyalty points earned
  let pointsEarned = 0;
  if (params.settings.loyaltyEnabled && params.customer) {
    const tierMultiplier =
      params.customer.loyaltyTier === 'platinum'
        ? 2.0
        : params.customer.loyaltyTier === 'gold'
          ? 1.5
          : params.customer.loyaltyTier === 'silver'
            ? 1.25
            : 1.0;
    pointsEarned = Math.floor(discountedSubtotal * params.settings.pointsPerCurrencyUnit * tierMultiplier);
  }

  return {
    subtotal,
    promoDiscountTotal,
    manualDiscountTotal,
    loyaltyDiscountTotal,
    totalDiscount,
    taxAmount,
    total,
    pointsEarned,
    pointsRedeemed,
    appliedPromotions,
    lineDiscounts,
    requiresManagerApproval,
    couponError,
    warnings,
  };
}
