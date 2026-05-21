const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000/api";
export const CLIENT_API_BASE_URL = API_BASE_URL;

type ApiRequestError = Error & {
  code?: string;
  status?: number;
};

async function request<T>(
  path: string,
  init: RequestInit | undefined,
  options: {
    allowUnauthorized: true;
  }
): Promise<T | null>;
async function request<T>(
  path: string,
  init?: RequestInit,
  options?: {
    allowUnauthorized?: false;
  }
): Promise<T>;
async function request<T>(
  path: string,
  init?: RequestInit,
  options?: {
    allowUnauthorized?: boolean;
  }
) {
  const headers = new Headers(init?.headers);

  if (init?.body !== undefined && !(init.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    credentials: "include",
    ...init,
    headers
  });

  const text = await response.text();
  const data = text
    ? (JSON.parse(text) as T & {
        code?: string;
        message?: string;
      })
    : ({} as T & {
        code?: string;
        message?: string;
      });

  if (!response.ok) {
    if (options?.allowUnauthorized && response.status === 401) {
      return null;
    }

    const error = new Error(
      data.code ?? (response.status >= 500 ? "SERVER_ERROR" : data.message ?? "API_ERROR")
    ) as ApiRequestError;
    error.code = data.code;
    error.status = response.status;
    throw error;
  }

  return data;
}

export const clientApi = {
  getMe: () =>
    request<{
      id: string;
      loginName: string | null;
      email: string | null;
      displayName: string | null;
      wallet: { balanceVnd: string; balanceUsdtMicro: string };
      apiToken: string | null;
      apiTokenCreatedAt?: string | null;
      apiTokenLastUsedAt?: string | null;
    }>("/web/me", undefined, { allowUnauthorized: true }),

  register: (payload: {
    loginName: string;
    email: string;
    password: string;
    displayName?: string;
  }) =>
    request<{
      id: string;
      loginName: string | null;
      email: string | null;
      displayName: string | null;
      wallet: { balanceVnd: string; balanceUsdtMicro: string };
      apiToken: string | null;
      apiTokenCreatedAt?: string | null;
      apiTokenLastUsedAt?: string | null;
    }>("/web/auth/register", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  login: (payload: { loginName: string; password: string }) =>
    request<{
      id: string;
      loginName: string | null;
      email: string | null;
      displayName: string | null;
      wallet: { balanceVnd: string; balanceUsdtMicro: string };
      apiToken: string | null;
      apiTokenCreatedAt?: string | null;
      apiTokenLastUsedAt?: string | null;
    }>("/web/auth/login", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  logout: () =>
    request<{ ok: true }>("/web/auth/logout", {
      method: "POST"
    }),

  forgotPassword: (payload: { email: string }) =>
    request<{ ok: true }>("/web/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  resetPassword: (payload: { token: string; password: string }) =>
    request<{ ok: true }>("/web/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  getWallet: () =>
    request<{
      wallet: { balanceVnd: string; balanceUsdtMicro: string };
      recentLedger: Array<{ id: string; ledgerType: string; amount: string; createdAt: string }>;
    }>("/web/wallet"),

  updateEmail: (payload: { email: string }) =>
    request<{
      id: string;
      loginName: string | null;
      email: string | null;
      displayName: string | null;
      wallet: { balanceVnd: string; balanceUsdtMicro: string };
      apiToken: string | null;
      apiTokenCreatedAt?: string | null;
      apiTokenLastUsedAt?: string | null;
    }>("/web/account/email", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ ok: true }>("/web/account/password", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  getTopupMethods: () =>
    request<
      Array<{
        methodCode: string;
        displayName: string;
        isEnabled: boolean;
        coin: string;
        network: string;
      }>
    >("/web/topup-methods"),

  listTopups: () =>
    request<
      Array<{
        id: string;
        paymentMethodCode: string;
        requestedAmountVnd: string;
        expectedWalletCreditVnd: string;
        status: string;
        transactionId?: string | null;
        paymentReference?: string | null;
        paymentUrl?: string | null;
        sourceCoin?: string | null;
        sourceNetwork?: string | null;
        sourceAmountUsdtMicro?: string | null;
        tokenDecimals?: number | null;
        depositAddress?: string | null;
        depositAddressTag?: string | null;
        expiresAt?: string | null;
        createdAt?: string;
        updatedAt?: string;
        completedAt?: string | null;
        reused?: boolean;
      }>
    >("/web/topups"),

  createTopup: (payload: { amountUsd: string; paymentMethodCode?: string }) =>
    request<{
      id: string;
      paymentMethodCode: string;
      requestedAmountVnd: string;
      expectedWalletCreditVnd: string;
      status: string;
      transactionId?: string | null;
      paymentReference?: string | null;
      paymentUrl?: string | null;
      sourceCoin?: string | null;
      sourceNetwork?: string | null;
      sourceAmountUsdtMicro?: string | null;
      tokenDecimals?: number | null;
      depositAddress?: string | null;
      depositAddressTag?: string | null;
      expiresAt?: string | null;
      createdAt?: string;
      updatedAt?: string;
      completedAt?: string | null;
      reused?: boolean;
    }>("/web/topups", {
      method: "POST",
      body: JSON.stringify(payload)
    }),

  getTopup: (topupId: string) =>
    request<{
      id: string;
      paymentMethodCode: string;
      requestedAmountVnd: string;
      expectedWalletCreditVnd: string;
      status: string;
      transactionId?: string | null;
      paymentReference?: string | null;
      paymentUrl?: string | null;
      sourceCoin?: string | null;
      sourceNetwork?: string | null;
      sourceAmountUsdtMicro?: string | null;
      tokenDecimals?: number | null;
      depositAddress?: string | null;
      depositAddressTag?: string | null;
      expiresAt?: string | null;
      createdAt?: string;
      updatedAt?: string;
      completedAt?: string | null;
      reused?: boolean;
    }>(`/web/topups/${topupId}`),

  regenerateApiToken: () =>
    request<{
      ok: true;
      apiToken: string;
      apiTokenCreatedAt: string | null;
    }>("/web/api-token/regenerate", {
      method: "POST"
    }),

  getCatalog: () =>
    request<{
      supportContact?: string | null;
      products: Array<{ id: string; slug: string; iconUrl?: string | null; name: string; description?: string; plansCount: number }>;
      standalonePlans: Array<{ id: string; slug: string; iconUrl?: string | null; name: string; description?: string; defaultPriceVnd: string; deliveryType: string; availableStock: number }>;
    }>("/web/catalog"),

  getPlansByProduct: (productId: string) =>
    request<{
      product: { id: string; slug: string; iconUrl?: string | null; name: string; description?: string };
      plans: Array<{
        id: string;
        slug: string;
        iconUrl?: string | null;
        name: string;
        description?: string;
        defaultPriceVnd: string;
        defaultPriceUsdtMicro?: string | null;
        deliveryType: string;
        availableStock: number;
        quantityPrices: Array<{ minQuantity: number; unitPriceVnd: string }>;
      }>;
    }>(`/web/products/${productId}/plans`),

  getPlan: (planId: string) =>
    request<{
      id: string;
      productId: string | null;
      productName: string | null;
      slug: string;
      iconUrl?: string | null;
      name: string;
      description?: string;
      defaultPriceVnd: string;
      defaultPriceUsdtMicro?: string | null;
      deliveryType: string;
      availableStock: number;
      quantityPrices: Array<{ minQuantity: number; unitPriceVnd: string }>;
    }>(`/web/plans/${planId}`),

  listOrders: (query?: { q?: string }) =>
    request<
      Array<{
        id: string;
        status: string;
        totalVnd: string;
        quantity: number;
        planName: string;
        createdAt: string;
        hasDelivery: boolean;
      }>
    >(`/web/orders${query?.q?.trim() ? `?q=${encodeURIComponent(query.q.trim())}` : ""}`),

  getOrder: (orderId: string) =>
    request<{
      id: string;
      status: string;
      totalVnd: string;
      quantity: number;
      planName: string;
      createdAt: string;
      deliveredPayload?: string | null;
    }>(`/web/orders/${orderId}`),

  createOrder: (payload: { planId: string; quantity: number; couponCode?: string }) =>
    request<{
      ok: true;
      orderId: string;
      deliveredPayload: string;
      balanceAfter: string;
      planName: string;
      totalVnd: string;
    }>("/web/orders", {
      method: "POST",
      body: JSON.stringify(payload)
    })
};
