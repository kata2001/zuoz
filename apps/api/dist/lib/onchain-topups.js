const SCAN_CACHE_TTL_MS = 12_000;
const scanCache = new Map();
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
export async function findOnchainDepositForAddress(method, address) {
    const cacheKey = `${method.methodCode}|${address}`;
    const cached = scanCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.deposits;
    }
    let deposits;
    switch (method.methodCode) {
        case "usdt_trc20":
            deposits = await findTrc20Deposits(method, address);
            break;
        case "usdt_bep20":
            deposits = await findBep20Deposits(method, address);
            break;
    }
    scanCache.set(cacheKey, {
        deposits,
        expiresAt: Date.now() + SCAN_CACHE_TTL_MS
    });
    return deposits;
}
async function findTrc20Deposits(method, address) {
    if (!method.apiBaseUrl) {
        return [];
    }
    const url = new URL(`/v1/accounts/${encodeURIComponent(address)}/transactions/trc20`, method.apiBaseUrl);
    url.searchParams.set("limit", "50");
    url.searchParams.set("only_confirmed", "true");
    url.searchParams.set("contract_address", method.tokenContract);
    const response = await fetch(url);
    const text = await response.text();
    let payload;
    try {
        payload = JSON.parse(text);
    }
    catch {
        throw new Error(`TRON_INVALID_JSON:${text}`);
    }
    if (!response.ok) {
        const message = payload.error || payload.message || text;
        if (isRateLimitedMessage(message)) {
            throw new Error("RATE_LIMIT_EXCEEDED");
        }
        throw new Error(message || `TRON_HTTP_${response.status}`);
    }
    const items = payload.data ?? [];
    return items
        .filter((item) => (item.to ?? "").trim() === address)
        .filter((item) => !item.token_info?.address || sameText(item.token_info.address, method.tokenContract))
        .filter((item) => item.transaction_id && item.block_timestamp && item.value)
        .map((item) => ({
        txId: item.transaction_id,
        address,
        amountUsdtMicro: BigInt(item.value),
        timestampMs: Number(item.block_timestamp),
        confirmations: 1,
        addressTag: null
    }));
}
async function findBep20Deposits(method, address) {
    if (!method.rpcUrl) {
        return [];
    }
    const latestBlockHex = await rpcCall(method.rpcUrl, "eth_blockNumber", []);
    const latestBlock = Number.parseInt(latestBlockHex, 16);
    const lookbackBlocks = Math.max(100, method.lookbackBlocks ?? 2500);
    const fromBlock = Math.max(0, latestBlock - lookbackBlocks);
    const normalizedAddress = address.toLowerCase().replace(/^0x/, "");
    const topicAddress = `0x${normalizedAddress.padStart(64, "0")}`;
    const logs = await rpcCall(method.rpcUrl, "eth_getLogs", [
        {
            fromBlock: toHex(fromBlock),
            toBlock: toHex(latestBlock),
            address: method.tokenContract,
            topics: [TRANSFER_TOPIC, null, topicAddress]
        }
    ]);
    const blockNumbers = [...new Set(logs.map((log) => log.blockNumber.toLowerCase()))];
    const timestamps = new Map();
    for (const blockNumber of blockNumbers) {
        const block = await rpcCall(method.rpcUrl, "eth_getBlockByNumber", [
            blockNumber,
            false
        ]);
        timestamps.set(blockNumber, Number.parseInt(block.timestamp, 16) * 1000);
    }
    return logs.map((log) => {
        const blockNumber = Number.parseInt(log.blockNumber, 16);
        return {
            txId: log.transactionHash,
            address,
            amountUsdtMicro: BigInt(log.data),
            timestampMs: timestamps.get(log.blockNumber.toLowerCase()) ?? Date.now(),
            confirmations: Math.max(0, latestBlock - blockNumber + 1),
            addressTag: null
        };
    });
}
async function rpcCall(rpcUrl, method, params) {
    const response = await fetch(rpcUrl, {
        method: "POST",
        headers: {
            "content-type": "application/json"
        },
        body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method,
            params
        })
    });
    const payload = (await response.json());
    if (!response.ok || payload.error || payload.result === undefined) {
        const message = payload.error?.message ?? `RPC_${method}_FAILED`;
        if (isRateLimitedMessage(message)) {
            throw new Error("RATE_LIMIT_EXCEEDED");
        }
        throw new Error(message);
    }
    return payload.result;
}
function sameText(left, right) {
    return left.trim().toLowerCase() === right.trim().toLowerCase();
}
function toHex(value) {
    return `0x${value.toString(16)}`;
}
function isRateLimitedMessage(message) {
    const normalized = message.toLowerCase();
    return (normalized.includes("limit exceeded") ||
        normalized.includes("rate limit") ||
        normalized.includes("too many requests") ||
        normalized.includes("429"));
}
//# sourceMappingURL=onchain-topups.js.map