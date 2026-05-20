import { createHmac } from "node:crypto";
import type { ApiConfig } from "../config.js";

export type BinanceDepositAddress = {
  coin: string;
  address: string;
  tag: string;
  isDefault: boolean;
};

export type BinanceDepositRecord = {
  id: string;
  amount: string;
  coin: string;
  network: string;
  status: number;
  address: string;
  addressTag: string;
  txId: string;
  insertTime: number;
  completeTime?: number;
  travelRuleStatus?: number;
};

type SignedValue = string | number | boolean | undefined;
type BinanceErrorPayload = {
  code?: number;
  msg?: string;
};

const SERVER_TIME_TTL_MS = 60_000;
let cachedServerTimeOffsetMs = 0;
let cachedServerTimeAt = 0;

export async function getBinanceDepositAddressPool(config: ApiConfig) {
  const list = await signedGet<BinanceDepositAddress[]>(config, "/sapi/v1/capital/deposit/address/list", {
    coin: config.binance.coin,
    network: config.binance.network
  });

  if (list.length > 0) {
    return dedupeAddresses(list);
  }

  const single = await signedGet<{
    address: string;
    coin: string;
    tag: string;
  }>(config, "/sapi/v1/capital/deposit/address", {
    coin: config.binance.coin,
    network: config.binance.network
  });

  return dedupeAddresses([
    {
      coin: single.coin,
      address: single.address,
      tag: single.tag ?? "",
      isDefault: true
    }
  ]);
}

export async function getBinanceSuccessfulDeposits(
  config: ApiConfig,
  input: {
    startTime: number;
    endTime?: number;
    txId?: string;
  }
) {
  return signedGet<BinanceDepositRecord[]>(config, "/sapi/v1/capital/deposit/hisrec", {
    coin: config.binance.coin,
    status: 1,
    startTime: input.startTime,
    endTime: input.endTime,
    txId: input.txId,
    includeSource: false,
    limit: 1000
  });
}

async function signedGet<T>(
  config: ApiConfig,
  path: string,
  params: Record<string, SignedValue>
) {
  try {
    return await performSignedGet<T>(config, path, params);
  } catch (error) {
    if (!isTimestampSkewError(error)) {
      throw error;
    }

    await syncServerTimeOffset(config, true);
    return performSignedGet<T>(config, path, params);
  }
}

async function performSignedGet<T>(
  config: ApiConfig,
  path: string,
  params: Record<string, SignedValue>
) {
  const timestamp = await buildSignedTimestamp(config);
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries({
    ...params,
    recvWindow: config.binance.recvWindow,
    timestamp
  })) {
    if (value !== undefined) {
      search.append(key, String(value));
    }
  }

  const signature = createHmac("sha256", config.binance.apiSecret)
    .update(search.toString())
    .digest("hex");

  search.append("signature", signature);

  const response = await fetch(`${config.binance.apiBaseUrl}${path}?${search.toString()}`, {
    headers: {
      "X-MBX-APIKEY": config.binance.apiKey
    }
  });

  const text = await response.text();
  let payload: unknown;

  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`BINANCE_INVALID_JSON:${text}`);
  }

  if (!response.ok) {
    const errorPayload = payload as BinanceErrorPayload;

    if (errorPayload.code === -1021) {
      throw new Error(errorPayload.msg ?? "Timestamp for this request is outside of the recvWindow.");
    }

    throw new Error(errorPayload.msg ?? `BINANCE_HTTP_${response.status}`);
  }

  return payload as T;
}

async function buildSignedTimestamp(config: ApiConfig) {
  await syncServerTimeOffset(config);
  return Date.now() + cachedServerTimeOffsetMs;
}

async function syncServerTimeOffset(config: ApiConfig, force = false) {
  const now = Date.now();

  if (!force && cachedServerTimeAt && now - cachedServerTimeAt < SERVER_TIME_TTL_MS) {
    return;
  }

  const response = await fetch(`${config.binance.apiBaseUrl}/api/v3/time`);
  const text = await response.text();
  let payload: unknown;

  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`BINANCE_INVALID_JSON:${text}`);
  }

  if (!response.ok || typeof payload !== "object" || payload === null || !("serverTime" in payload)) {
    throw new Error("Could not read Binance server time.");
  }

  const serverTime = Number((payload as { serverTime: number }).serverTime);

  if (!Number.isFinite(serverTime)) {
    throw new Error("Invalid Binance server time response.");
  }

  cachedServerTimeOffsetMs = serverTime - Date.now();
  cachedServerTimeAt = now;
}

function isTimestampSkewError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return (
    error.message.includes("ahead of the server's time") ||
    error.message.includes("outside of the recvWindow") ||
    error.message.includes("Timestamp for this request")
  );
}

function dedupeAddresses(addresses: BinanceDepositAddress[]) {
  const seen = new Set<string>();
  const deduped: BinanceDepositAddress[] = [];

  for (const item of addresses) {
    const key = `${item.coin}|${item.address}|${item.tag ?? ""}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    deduped.push({
      coin: item.coin,
      address: item.address,
      tag: item.tag ?? "",
      isDefault: Boolean(item.isDefault)
    });
  }

  return deduped;
}
