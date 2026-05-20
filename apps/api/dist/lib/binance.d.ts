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
export declare function getBinanceDepositAddressPool(config: ApiConfig): Promise<BinanceDepositAddress[]>;
export declare function getBinanceSuccessfulDeposits(config: ApiConfig, input: {
    startTime: number;
    endTime?: number;
    txId?: string;
}): Promise<BinanceDepositRecord[]>;
//# sourceMappingURL=binance.d.ts.map