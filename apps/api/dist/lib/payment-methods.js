import { prisma } from "@bot-tele/db";
export function getDefaultPaymentMethods(config) {
    return [
        { methodCode: "wallet", displayName: "Wallet", isEnabled: true, providerConfig: {} },
        { methodCode: "bank_transfer", displayName: "Bank transfer", isEnabled: false, providerConfig: {} },
        {
            methodCode: "usdt_trc20",
            displayName: "USDT TRC20",
            isEnabled: false,
            providerConfig: {
                coin: "USDT",
                network: "TRC20",
                tokenContract: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
                tokenDecimals: 6,
                apiBaseUrl: "https://api.trongrid.io",
                topupTtlMinutes: 15,
                addressReuseCooldownMinutes: 60,
                pollIntervalMs: 30000,
                minConfirmations: 1,
                settlementCurrency: "USD",
                settlementScale: 2
            }
        },
        {
            methodCode: "usdt_bep20",
            displayName: "USDT BEP20",
            isEnabled: false,
            providerConfig: {
                coin: "USDT",
                network: "BEP20",
                tokenContract: "0x55d398326f99059fF775485246999027B3197955",
                tokenDecimals: 18,
                rpcUrl: "https://bsc.publicnode.com",
                topupTtlMinutes: 15,
                addressReuseCooldownMinutes: 60,
                pollIntervalMs: 30000,
                minConfirmations: 3,
                lookbackBlocks: 2500,
                settlementCurrency: "USD",
                settlementScale: 2
            }
        },
        {
            methodCode: "binance",
            displayName: "Binance Deposit (legacy)",
            isEnabled: false,
            providerConfig: {
                apiBaseUrl: config.binance.apiBaseUrl,
                apiKey: config.binance.apiKey,
                apiSecret: config.binance.apiSecret,
                coin: config.binance.coin,
                network: config.binance.network,
                topupTtlMinutes: config.binance.topupTtlMinutes,
                addressReuseCooldownMinutes: config.binance.addressReuseCooldownMinutes,
                pollIntervalMs: config.binance.pollIntervalMs,
                recvWindow: config.binance.recvWindow
            }
        },
        {
            methodCode: "binance_bep20",
            displayName: "Binance BSC/BEP20 (legacy)",
            isEnabled: false,
            providerConfig: {}
        },
        { methodCode: "bybit", displayName: "Bybit", isEnabled: false, providerConfig: {} },
        { methodCode: "sepay", displayName: "SePay", isEnabled: false, providerConfig: {} }
    ];
}
export async function getEffectivePaymentMethods(config) {
    const configs = await prisma.paymentMethodConfig.findMany({
        orderBy: { methodCode: "asc" }
    });
    const defaults = getDefaultPaymentMethods(config);
    return defaults.map((item) => {
        const match = configs.find((configItem) => configItem.methodCode === item.methodCode);
        return {
            methodCode: item.methodCode,
            displayName: match?.displayName ?? item.displayName,
            isEnabled: match?.isEnabled ?? item.isEnabled,
            providerConfig: {
                ...item.providerConfig,
                ...(toObject(match?.providerConfig) ?? {})
            }
        };
    });
}
function toObject(value) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        return value;
    }
    return undefined;
}
//# sourceMappingURL=payment-methods.js.map