export const deliveryTypes = ["code", "account", "support"] as const;
export type DeliveryType = (typeof deliveryTypes)[number];

export const orderStatuses = [
  "pending",
  "paid",
  "delivering",
  "completed",
  "delivery_failed",
  "cancelled",
  "refunded"
] as const;
export type OrderStatus = (typeof orderStatuses)[number];

export const topupStatuses = [
  "pending",
  "awaiting_confirmation",
  "completed",
  "failed",
  "cancelled",
  "expired"
] as const;
export type TopupStatus = (typeof topupStatuses)[number];

export const paymentMethodCodes = [
  "wallet",
  "bank_transfer",
  "binance",
  "binance_bep20",
  "bybit",
  "sepay"
] as const;
export type PaymentMethodCode = (typeof paymentMethodCodes)[number];

export interface ProductSummary {
  id: number;
  slug: string;
  name: string;
  descriptionHtml?: string;
  isVisible: boolean;
}

export interface PlanSummary {
  id: number;
  productId: number | null;
  slug: string;
  name: string;
  descriptionHtml?: string;
  deliveryType: DeliveryType;
  // Legacy name: this field currently stores USD thousandths until the Prisma schema is renamed.
  defaultPriceVnd: number;
  defaultPriceUsdtMicro?: number;
  isVisible: boolean;
}

export interface WalletSnapshot {
  userId: number;
  // Legacy name: this field currently stores USD thousandths until the Prisma schema is renamed.
  balanceVnd: number;
  balanceUsdtMicro: number;
}
