import type { FastifyInstance } from "fastify";
export declare function registerOrdersModule(app: FastifyInstance): Promise<void>;
export declare function createOrderForUser(userId: bigint, body: {
    planId?: string | number;
    quantity?: number;
    couponCode?: string;
}): Promise<{
    orderId: string;
    deliveredPayload: string;
    balanceAfter: bigint;
    planName: string;
    totalVnd: bigint;
}>;
export declare function listOrdersForUser(userId: bigint, q?: string): Promise<{
    id: string;
    status: import("@bot-tele/db").$Enums.OrderStatus;
    totalVnd: bigint;
    quantity: number;
    planName: string;
    createdAt: Date;
    hasDelivery: boolean;
}[]>;
export declare function getOrderForUser(userId: bigint, orderId: string): Promise<{
    id: string;
    status: import("@bot-tele/db").$Enums.OrderStatus;
    totalVnd: bigint;
    quantity: number;
    planName: string;
    createdAt: Date;
    deliveredPayload: string | null;
} | null>;
export declare class OrderFlowError extends Error {
    code: string;
    httpStatus: number;
    constructor(code: string, httpStatus: number);
}
//# sourceMappingURL=orders.d.ts.map