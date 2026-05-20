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
export declare function loadConfig(): ApiConfig;
export declare function loadRuntimeConfig(): Promise<ApiConfig>;
//# sourceMappingURL=config.d.ts.map