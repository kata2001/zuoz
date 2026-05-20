import type { ApiConfig } from "../config.js";
export type EffectivePaymentMethod = {
    methodCode: string;
    displayName: string;
    isEnabled: boolean;
    providerConfig: Record<string, unknown>;
};
export declare function getDefaultPaymentMethods(config: ApiConfig): EffectivePaymentMethod[];
export declare function getEffectivePaymentMethods(config: ApiConfig): Promise<{
    methodCode: string;
    displayName: string;
    isEnabled: boolean;
    providerConfig: {
        [x: string]: unknown;
    };
}[]>;
//# sourceMappingURL=payment-methods.d.ts.map