export const tableNames = {
  users: "users",
  userWallets: "user_wallets",
  balanceLedger: "balance_ledger",
  products: "products",
  productTranslations: "product_translations",
  plans: "plans",
  planTranslations: "plan_translations",
  quantityPrices: "quantity_prices",
  stockItems: "stock_items",
  orders: "orders",
  orderDeliveries: "order_deliveries",
  topupRequests: "topup_requests",
  topupEvents: "topup_events",
  coupons: "coupons",
  couponRedemptions: "coupon_redemptions",
  couponWhitelistUsers: "coupon_whitelist_users",
  supportTopics: "support_topics",
  localizedContent: "localized_content",
  contactButtons: "contact_buttons",
  bonusTopupPresets: "bonus_topup_presets",
  paymentMethodConfigs: "payment_method_configs"
} as const;

export interface RepositoryContext {
  requestId: string;
  actorType: "system" | "bot" | "admin" | "reseller";
  actorId?: string;
}

