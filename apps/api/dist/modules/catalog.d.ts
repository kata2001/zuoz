import type { FastifyInstance } from "fastify";
export type LanguageCode = "vi" | "en";
export declare function registerCatalogModule(app: FastifyInstance): Promise<void>;
export declare function getVisibleCatalog(language: LanguageCode): Promise<{
    products: {
        id: bigint;
        slug: string;
        iconUrl: string | null;
        name: string;
        description: string;
        plansCount: number;
    }[];
    standalonePlans: {
        id: bigint;
        slug: string;
        iconUrl: string | null;
        name: string;
        description: string;
        defaultPriceVnd: bigint;
        deliveryType: import("@bot-tele/db").$Enums.DeliveryType;
        availableStock: number;
    }[];
}>;
export declare function getVisibleProductPlans(productId: bigint, language: LanguageCode): Promise<{
    product: {
        id: bigint;
        slug: string;
        iconUrl: string | null;
        name: string;
        description: string;
    };
    plans: {
        id: bigint;
        slug: string;
        iconUrl: string | null;
        name: string;
        description: string;
        defaultPriceVnd: bigint;
        defaultPriceUsdtMicro: bigint | null;
        deliveryType: import("@bot-tele/db").$Enums.DeliveryType;
        availableStock: number;
        quantityPrices: {
            id: bigint;
            planId: bigint;
            unitPriceVnd: bigint;
            minQuantity: number;
            unitPriceUsdtMicro: bigint | null;
        }[];
    }[];
} | null>;
export declare function getVisiblePlanDetail(planId: bigint, language: LanguageCode): Promise<{
    id: bigint;
    productId: bigint | null;
    productName: string | null;
    slug: string;
    iconUrl: string | null;
    name: string;
    description: string;
    defaultPriceVnd: bigint;
    defaultPriceUsdtMicro: bigint | null;
    deliveryType: import("@bot-tele/db").$Enums.DeliveryType;
    quantityPrices: {
        id: bigint;
        planId: bigint;
        unitPriceVnd: bigint;
        minQuantity: number;
        unitPriceUsdtMicro: bigint | null;
    }[];
    availableStock: number;
} | null>;
//# sourceMappingURL=catalog.d.ts.map