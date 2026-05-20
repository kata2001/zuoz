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
export declare function findOnchainDepositForAddress(method: OnchainTopupMethodConfig, address: string): Promise<OnchainDepositRecord[]>;
//# sourceMappingURL=onchain-topups.d.ts.map