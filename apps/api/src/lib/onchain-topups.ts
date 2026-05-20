export type OnchainTopupMethodCode = "usdt_trc20" | "usdt_bep20";

export type OnchainTopupMethodConfig = {
  methodCode: OnchainTopupMethodCode;
  displayName: string;
  isEnabled: boolean;
  coin: string;
  network: string;
  tokenContract: string;
  tokenDecimals: number;
  topupTtlMinutes: number;
  addressReuseCooldownMinutes: number;
  pollIntervalMs: number;
  minConfirmations: number;
  apiBaseUrl?: string;
  rpcUrl?: string;
  lookbackBlocks?: number;
};

export type OnchainDepositRecord = {
  txId: string;
  address: string;
  addressTag?: string | null;
  amountUsdtMicro: bigint;
  timestampMs: number;
  confirmations: number;
};

const SCAN_CACHE_TTL_MS = 12_000;
const scanCache = new Map<string, { expiresAt: number; deposits: OnchainDepositRecord[] }>();

const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export async function findOnchainDepositForAddress(
  method: OnchainTopupMethodConfig,
  address: string
) {
  const cacheKey = `${method.methodCode}|${address}`;
  const cached = scanCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.deposits;
  }

  let deposits: OnchainDepositRecord[];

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

async function findTrc20Deposits(method: OnchainTopupMethodConfig, address: string) {
  if (!method.apiBaseUrl) {
    return [];
  }

  const url = new URL(
    `/v1/accounts/${encodeURIComponent(address)}/transactions/trc20`,
    method.apiBaseUrl
  );
  url.searchParams.set("limit", "50");
  url.searchParams.set("only_confirmed", "true");
  url.searchParams.set("contract_address", method.tokenContract);

  const response = await fetch(url);
  const text = await response.text();
  let payload: {
    data?: Array<{
      transaction_id?: string;
      block_timestamp?: number;
      to?: string;
      value?: string;
      token_info?: { address?: string };
    }>;
    error?: string;
    message?: string;
  };

  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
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
      txId: item.transaction_id!,
      address,
      amountUsdtMicro: BigInt(item.value!),
      timestampMs: Number(item.block_timestamp),
      confirmations: 1,
      addressTag: null
    }));
}

async function findBep20Deposits(method: OnchainTopupMethodConfig, address: string) {
  if (!method.rpcUrl) {
    return [];
  }

  const latestBlockHex = await rpcCall<string>(method.rpcUrl, "eth_blockNumber", []);
  const latestBlock = Number.parseInt(latestBlockHex, 16);
  const lookbackBlocks = Math.max(100, method.lookbackBlocks ?? 2500);
  const fromBlock = Math.max(0, latestBlock - lookbackBlocks);

  const normalizedAddress = address.toLowerCase().replace(/^0x/, "");
  const topicAddress = `0x${normalizedAddress.padStart(64, "0")}`;

  const logs = await rpcCall<
    Array<{
      address: string;
      blockNumber: string;
      transactionHash: string;
      data: string;
      topics: string[];
    }>
  >(method.rpcUrl, "eth_getLogs", [
    {
      fromBlock: toHex(fromBlock),
      toBlock: toHex(latestBlock),
      address: method.tokenContract,
      topics: [TRANSFER_TOPIC, null, topicAddress]
    }
  ]);

  const blockNumbers = [...new Set(logs.map((log) => log.blockNumber.toLowerCase()))];
  const timestamps = new Map<string, number>();

  for (const blockNumber of blockNumbers) {
    const block = await rpcCall<{ timestamp: string }>(method.rpcUrl, "eth_getBlockByNumber", [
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
    } satisfies OnchainDepositRecord;
  });
}

async function rpcCall<T>(rpcUrl: string, method: string, params: unknown[]) {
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

  const payload = (await response.json()) as {
    result?: T;
    error?: { message?: string };
  };

  if (!response.ok || payload.error || payload.result === undefined) {
    const message = payload.error?.message ?? `RPC_${method}_FAILED`;

    if (isRateLimitedMessage(message)) {
      throw new Error("RATE_LIMIT_EXCEEDED");
    }

    throw new Error(message);
  }

  return payload.result;
}

function sameText(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function toHex(value: number) {
  return `0x${value.toString(16)}`;
}

function isRateLimitedMessage(message: string) {
  const normalized = message.toLowerCase();

  return (
    normalized.includes("limit exceeded") ||
    normalized.includes("rate limit") ||
    normalized.includes("too many requests") ||
    normalized.includes("429")
  );
}
