type OrderTextInput = {
    orderId?: string | number | bigint;
    fileName?: string;
    planName?: string;
    status?: string;
    quantity?: number;
    totalVnd?: string | number | bigint;
    createdAt?: string | Date | null;
    deliveredPayload?: string | null;
};
export declare function buildOrderTxtContent(input: OrderTextInput): string;
export declare function buildOrderTxtFileName(orderId: string | number | bigint): string;
export {};
//# sourceMappingURL=order-text.d.ts.map