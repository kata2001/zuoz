export declare const deliveryTypes: readonly ["code", "account", "support"];
export type DeliveryType = (typeof deliveryTypes)[number];
export declare const orderStatuses: readonly ["pending", "paid", "delivering", "completed", "delivery_failed", "cancelled", "refunded"];
export type OrderStatus = (typeof orderStatuses)[number];
export declare const topupStatuses: readonly ["pending", "awaiting_confirmation", "completed", "failed", "cancelled", "expired"];
export type TopupStatus = (typeof topupStatuses)[number];
export declare const paymentMethodCodes: readonly ["wallet", "bank_transfer", "binance", "binance_bep20", "bybit", "sepay"];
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
    defaultPriceVnd: number;
    defaultPriceUsdtMicro?: number;
    isVisible: boolean;
}
export interface WalletSnapshot {
    userId: number;
    balanceVnd: number;
    balanceUsdtMicro: number;
}
//# sourceMappingURL=domain.d.ts.map