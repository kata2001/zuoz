export interface BotApiConfig {
    apiBaseUrl: string;
}
export declare function createApiClient(config: BotApiConfig): {
    getTopupMethods: () => Promise<{
        methodCode: string;
        displayName: string;
        isEnabled: boolean;
        coin: string;
        network: string;
    }[]>;
    upsertUser: (payload: {
        telegramUserId: string;
        username?: string;
        firstName?: string;
        lastName?: string;
        languageCode?: string;
    }) => Promise<unknown>;
    getWallet: (telegramUserId: string) => Promise<{
        wallet: {
            balanceVnd: string;
        };
        recentLedger: Array<{
            id: string;
            ledgerType: string;
            amount: string;
            createdAt: string;
        }>;
    }>;
    createTopup: (telegramUserId: string, payload: {
        amountUsd: string;
        paymentMethodCode?: string;
    }) => Promise<{
        id: string;
        reused: boolean;
        status: string;
        requestedAmountVnd: string;
        expectedWalletCreditVnd: string;
        sourceCoin?: string | null;
        sourceNetwork?: string | null;
        sourceAmountUsdtMicro?: string | null;
        tokenDecimals?: number | null;
        paymentUrl?: string | null;
        depositAddress?: string | null;
        depositAddressTag?: string | null;
        expiresAt?: string | null;
    }>;
    getTopup: (telegramUserId: string, topupId: string) => Promise<{
        id: string;
        status: string;
        requestedAmountVnd: string;
        expectedWalletCreditVnd: string;
        sourceCoin?: string | null;
        sourceNetwork?: string | null;
        sourceAmountUsdtMicro?: string | null;
        tokenDecimals?: number | null;
        paymentUrl?: string | null;
        depositAddress?: string | null;
        depositAddressTag?: string | null;
        expiresAt?: string | null;
        completedAt?: string | null;
    }>;
    getCatalog: () => Promise<{
        products: Array<{
            id: string;
            name: string;
            plansCount: number;
        }>;
        standalonePlans: Array<{
            id: string;
            name: string;
            defaultPriceVnd: string;
        }>;
    }>;
    getPlansByProduct: (productId: string) => Promise<{
        product: {
            id: string;
            name: string;
        };
        plans: Array<{
            id: string;
            name: string;
            defaultPriceVnd: string;
            availableStock: number;
            deliveryType: string;
        }>;
    }>;
    getPlan: (planId: string) => Promise<{
        id: string;
        name: string;
        descriptionHtml?: string;
        defaultPriceVnd: string;
        availableStock: number;
        deliveryType: string;
    }>;
    createOrder: (payload: {
        telegramUserId: string;
        planId: string;
        quantity: number;
    }) => Promise<{
        orderId: string;
        deliveredPayload: string;
        balanceAfter: string;
        planName: string;
        totalVnd: string;
    }>;
    listOrders: (telegramUserId: string) => Promise<{
        id: string;
        status: string;
        totalVnd: string;
        quantity: number;
        planName: string;
        createdAt: string;
    }[]>;
    getOrder: (telegramUserId: string, orderId: string) => Promise<{
        id: string;
        status: string;
        totalVnd: string;
        quantity: number;
        planName: string;
        createdAt: string;
        deliveredPayload?: string | null;
    }>;
    resendOrder: (telegramUserId: string, orderId: string) => Promise<{
        deliveredPayload: string;
    }>;
};
//# sourceMappingURL=api.d.ts.map