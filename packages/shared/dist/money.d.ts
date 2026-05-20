export declare class MoneyInputError extends Error {
    code: string;
    constructor(code: string, message: string);
}
export declare function parseUsdInputToMinorUnits(value: string | number | bigint): bigint;
export declare function formatUsdMinorUnits(value: string | number | bigint): string;
export declare function usdMinorUnitsToUsdtMicro(value: string | number | bigint): bigint;
export declare function usdMinorUnitsToTokenAtomicUnits(value: string | number | bigint, tokenDecimals: number): bigint;
export declare function formatTokenAtomicUnits(value: string | number | bigint, tokenDecimals: number): string;
export declare function ensurePositiveMinorUnits(value: bigint, errorCode?: string): bigint;
export declare function ensureNonNegativeMinorUnits(value: bigint, errorCode?: string): bigint;
//# sourceMappingURL=money.d.ts.map