import { createHmac } from "node:crypto";
const SERVER_TIME_TTL_MS = 60_000;
let cachedServerTimeOffsetMs = 0;
let cachedServerTimeAt = 0;
export async function getBinanceDepositAddressPool(config) {
    const list = await signedGet(config, "/sapi/v1/capital/deposit/address/list", {
        coin: config.binance.coin,
        network: config.binance.network
    });
    if (list.length > 0) {
        return dedupeAddresses(list);
    }
    const single = await signedGet(config, "/sapi/v1/capital/deposit/address", {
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
export async function getBinanceSuccessfulDeposits(config, input) {
    return signedGet(config, "/sapi/v1/capital/deposit/hisrec", {
        coin: config.binance.coin,
        status: 1,
        startTime: input.startTime,
        endTime: input.endTime,
        txId: input.txId,
        includeSource: false,
        limit: 1000
    });
}
async function signedGet(config, path, params) {
    try {
        return await performSignedGet(config, path, params);
    }
    catch (error) {
        if (!isTimestampSkewError(error)) {
            throw error;
        }
        await syncServerTimeOffset(config, true);
        return performSignedGet(config, path, params);
    }
}
async function performSignedGet(config, path, params) {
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
    let payload;
    try {
        payload = JSON.parse(text);
    }
    catch {
        throw new Error(`BINANCE_INVALID_JSON:${text}`);
    }
    if (!response.ok) {
        const errorPayload = payload;
        if (errorPayload.code === -1021) {
            throw new Error(errorPayload.msg ?? "Timestamp for this request is outside of the recvWindow.");
        }
        throw new Error(errorPayload.msg ?? `BINANCE_HTTP_${response.status}`);
    }
    return payload;
}
async function buildSignedTimestamp(config) {
    await syncServerTimeOffset(config);
    return Date.now() + cachedServerTimeOffsetMs;
}
async function syncServerTimeOffset(config, force = false) {
    const now = Date.now();
    if (!force && cachedServerTimeAt && now - cachedServerTimeAt < SERVER_TIME_TTL_MS) {
        return;
    }
    const response = await fetch(`${config.binance.apiBaseUrl}/api/v3/time`);
    const text = await response.text();
    let payload;
    try {
        payload = JSON.parse(text);
    }
    catch {
        throw new Error(`BINANCE_INVALID_JSON:${text}`);
    }
    if (!response.ok || typeof payload !== "object" || payload === null || !("serverTime" in payload)) {
        throw new Error("Could not read Binance server time.");
    }
    const serverTime = Number(payload.serverTime);
    if (!Number.isFinite(serverTime)) {
        throw new Error("Invalid Binance server time response.");
    }
    cachedServerTimeOffsetMs = serverTime - Date.now();
    cachedServerTimeAt = now;
}
function isTimestampSkewError(error) {
    if (!(error instanceof Error)) {
        return false;
    }
    return (error.message.includes("ahead of the server's time") ||
        error.message.includes("outside of the recvWindow") ||
        error.message.includes("Timestamp for this request"));
}
function dedupeAddresses(addresses) {
    const seen = new Set();
    const deduped = [];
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
//# sourceMappingURL=binance.js.map