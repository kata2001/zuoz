export interface BotApiConfig {
  apiBaseUrl: string;
}

export function createApiClient(config: BotApiConfig) {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`${config.apiBaseUrl}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init?.headers ?? {})
      }
    });

    const data = (await response.json()) as T & {
      code?: string;
      message?: string;
    };

    if (!response.ok) {
      throw new Error(data.code ?? data.message ?? "API_ERROR");
    }

    return data;
  }

  return {
    getTopupMethods: () =>
      request<
        Array<{
          methodCode: string;
          displayName: string;
          isEnabled: boolean;
          coin: string;
          network: string;
        }>
      >("/bot/topup-methods"),

    upsertUser: (payload: {
      telegramUserId: string;
      username?: string;
      firstName?: string;
      lastName?: string;
      languageCode?: string;
    }) =>
      request("/bot/users/upsert", {
        method: "POST",
        body: JSON.stringify(payload)
      }),

    getWallet: (telegramUserId: string) => request<{
      wallet: {
        balanceVnd: string;
      };
      recentLedger: Array<{
        id: string;
        ledgerType: string;
        amount: string;
        createdAt: string;
      }>;
      }>(`/bot/users/${telegramUserId}/wallet`),

    createTopup: (telegramUserId: string, payload: {
      amountUsd: string;
      paymentMethodCode?: string;
    }) =>
      request<{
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
      }>(`/bot/users/${telegramUserId}/topups`, {
        method: "POST",
        body: JSON.stringify(payload)
      }),

    getTopup: (telegramUserId: string, topupId: string) =>
      request<{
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
      }>(`/bot/users/${telegramUserId}/topups/${topupId}`),

    getCatalog: () =>
      request<{
        products: Array<{ id: string; name: string; plansCount: number }>;
        standalonePlans: Array<{ id: string; name: string; defaultPriceVnd: string }>;
      }>("/bot/catalog"),

    getPlansByProduct: (productId: string) =>
      request<{
        product: { id: string; name: string };
        plans: Array<{
          id: string;
          name: string;
          defaultPriceVnd: string;
          availableStock: number;
          deliveryType: string;
        }>;
      }>(`/bot/products/${productId}/plans`),

    getPlan: (planId: string) =>
      request<{
        id: string;
        name: string;
        descriptionHtml?: string;
        defaultPriceVnd: string;
        availableStock: number;
        deliveryType: string;
      }>(`/bot/plans/${planId}`),

    createOrder: (payload: {
      telegramUserId: string;
      planId: string;
      quantity: number;
    }) =>
      request<{
        orderId: string;
        deliveredPayload: string;
        balanceAfter: string;
        planName: string;
        totalVnd: string;
      }>("/bot/orders", {
        method: "POST",
        body: JSON.stringify(payload)
      }),

    listOrders: (telegramUserId: string) =>
      request<
        Array<{
          id: string;
          status: string;
          totalVnd: string;
          quantity: number;
          planName: string;
          createdAt: string;
        }>
      >(`/bot/orders?telegramUserId=${encodeURIComponent(telegramUserId)}`),

    getOrder: (telegramUserId: string, orderId: string) =>
      request<{
        id: string;
        status: string;
        totalVnd: string;
        quantity: number;
        planName: string;
        createdAt: string;
        deliveredPayload?: string | null;
      }>(`/bot/orders/${orderId}?telegramUserId=${encodeURIComponent(telegramUserId)}`),

    resendOrder: (telegramUserId: string, orderId: string) =>
      request<{
        deliveredPayload: string;
      }>(`/bot/orders/${orderId}/resend-delivery`, {
        method: "POST",
        body: JSON.stringify({ telegramUserId })
      })
  };
}
