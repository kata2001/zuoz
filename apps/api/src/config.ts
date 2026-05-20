import { prisma } from "@bot-tele/db";

export interface ApiConfig {
  port: number;
  binance: {
    enabled: boolean;
    apiBaseUrl: string;
    apiKey: string;
    apiSecret: string;
    coin: string;
    network: string;
    topupTtlMinutes: number;
    addressReuseCooldownMinutes: number;
    pollIntervalMs: number;
    recvWindow: number;
  };
}

function toPositiveNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function toNonNegativeNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function loadConfig(): ApiConfig {
  const apiBaseUrl = process.env.BINANCE_API_BASE_URL?.trim() || "https://api.binance.com";
  const apiKey = process.env.BINANCE_API_KEY?.trim() ?? "";
  const apiSecret = process.env.BINANCE_API_SECRET?.trim() ?? "";
  const coin = process.env.BINANCE_TOPUP_COIN?.trim().toUpperCase() || "USDT";
  const network = process.env.BINANCE_TOPUP_NETWORK?.trim().toUpperCase() || "TRX";
  const topupTtlMinutes = toPositiveNumber(process.env.BINANCE_TOPUP_TTL_MINUTES, 15);
  const addressReuseCooldownMinutes = toNonNegativeNumber(
    process.env.BINANCE_ADDRESS_REUSE_COOLDOWN_MINUTES,
    60
  );
  const pollIntervalMs = toPositiveNumber(process.env.BINANCE_TOPUP_POLL_INTERVAL_MS, 30000);
  const recvWindow = toPositiveNumber(process.env.BINANCE_RECV_WINDOW, 5000);
  const envEnabled = process.env.BINANCE_ENABLED?.trim().toLowerCase();
  const binanceReady = [apiBaseUrl, apiKey, apiSecret, coin, network].every(Boolean);
  const enabled =
    envEnabled === "true" ? binanceReady : envEnabled === "false" ? false : binanceReady;

  return {
    port: Number(process.env.API_PORT ?? 3000),
    binance: {
      enabled,
      apiBaseUrl,
      apiKey,
      apiSecret,
      coin,
      network,
      topupTtlMinutes,
      addressReuseCooldownMinutes,
      pollIntervalMs,
      recvWindow
    }
  };
}

export async function loadRuntimeConfig(): Promise<ApiConfig> {
  const envConfig = loadConfig();
  const paymentMethod = await prisma.paymentMethodConfig.findUnique({
    where: {
      methodCode: "binance"
    }
  });

  if (!paymentMethod) {
    return envConfig;
  }

  const providerConfig = toObject(paymentMethod.providerConfig);
  const apiBaseUrl = pickString(providerConfig.apiBaseUrl, envConfig.binance.apiBaseUrl);
  const apiKey = pickString(providerConfig.apiKey, envConfig.binance.apiKey);
  const apiSecret = pickString(providerConfig.apiSecret, envConfig.binance.apiSecret);
  const coin = pickString(providerConfig.coin, envConfig.binance.coin).toUpperCase();
  const network = pickString(providerConfig.network, envConfig.binance.network).toUpperCase();
  const topupTtlMinutes = pickPositiveNumber(
    providerConfig.topupTtlMinutes,
    envConfig.binance.topupTtlMinutes
  );
  const normalizedAddressReuseCooldownMinutes = pickNonNegativeNumber(
    providerConfig.addressReuseCooldownMinutes,
    envConfig.binance.addressReuseCooldownMinutes
  );
  const pollIntervalMs = pickPositiveNumber(
    providerConfig.pollIntervalMs,
    envConfig.binance.pollIntervalMs
  );
  const recvWindow = pickPositiveNumber(providerConfig.recvWindow, envConfig.binance.recvWindow);
  const enabled =
    paymentMethod.isEnabled && [apiBaseUrl, apiKey, apiSecret, coin, network].every(Boolean);

  return {
    ...envConfig,
    binance: {
      enabled,
      apiBaseUrl,
      apiKey,
      apiSecret,
      coin,
      network,
      topupTtlMinutes,
      addressReuseCooldownMinutes: normalizedAddressReuseCooldownMinutes,
      pollIntervalMs,
      recvWindow
    }
  };
}

function pickPositiveNumber(value: unknown, fallback: number) {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;

  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function pickNonNegativeNumber(value: unknown, fallback: number) {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;

  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function pickString(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function toObject(value: unknown) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}
