export function createApiClient(config) {
    async function request(path, init) {
        const response = await fetch(`${config.apiBaseUrl}${path}`, {
            ...init,
            headers: {
                "content-type": "application/json",
                ...(init?.headers ?? {})
            }
        });
        const data = (await response.json());
        if (!response.ok) {
            throw new Error(data.code ?? data.message ?? "API_ERROR");
        }
        return data;
    }
    return {
        getTopupMethods: () => request("/bot/topup-methods"),
        upsertUser: (payload) => request("/bot/users/upsert", {
            method: "POST",
            body: JSON.stringify(payload)
        }),
        getWallet: (telegramUserId) => request(`/bot/users/${telegramUserId}/wallet`),
        createTopup: (telegramUserId, payload) => request(`/bot/users/${telegramUserId}/topups`, {
            method: "POST",
            body: JSON.stringify(payload)
        }),
        getTopup: (telegramUserId, topupId) => request(`/bot/users/${telegramUserId}/topups/${topupId}`),
        getCatalog: () => request("/bot/catalog"),
        getPlansByProduct: (productId) => request(`/bot/products/${productId}/plans`),
        getPlan: (planId) => request(`/bot/plans/${planId}`),
        createOrder: (payload) => request("/bot/orders", {
            method: "POST",
            body: JSON.stringify(payload)
        }),
        listOrders: (telegramUserId) => request(`/bot/orders?telegramUserId=${encodeURIComponent(telegramUserId)}`),
        getOrder: (telegramUserId, orderId) => request(`/bot/orders/${orderId}?telegramUserId=${encodeURIComponent(telegramUserId)}`),
        resendOrder: (telegramUserId, orderId) => request(`/bot/orders/${orderId}/resend-delivery`, {
            method: "POST",
            body: JSON.stringify({ telegramUserId })
        })
    };
}
//# sourceMappingURL=api.js.map