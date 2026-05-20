export declare const tableNames: {
    readonly users: "users";
    readonly userWallets: "user_wallets";
    readonly balanceLedger: "balance_ledger";
    readonly products: "products";
    readonly productTranslations: "product_translations";
    readonly plans: "plans";
    readonly planTranslations: "plan_translations";
    readonly quantityPrices: "quantity_prices";
    readonly stockItems: "stock_items";
    readonly orders: "orders";
    readonly orderDeliveries: "order_deliveries";
    readonly topupRequests: "topup_requests";
    readonly topupEvents: "topup_events";
    readonly coupons: "coupons";
    readonly couponRedemptions: "coupon_redemptions";
    readonly couponWhitelistUsers: "coupon_whitelist_users";
    readonly supportTopics: "support_topics";
    readonly localizedContent: "localized_content";
    readonly contactButtons: "contact_buttons";
    readonly bonusTopupPresets: "bonus_topup_presets";
    readonly paymentMethodConfigs: "payment_method_configs";
};
export interface RepositoryContext {
    requestId: string;
    actorType: "system" | "bot" | "admin" | "reseller";
    actorId?: string;
}
//# sourceMappingURL=schema.d.ts.map