import { formatUsdMinorUnits } from "./money.js";
export function buildOrderTxtContent(input) {
    const createdAt = input.createdAt instanceof Date
        ? input.createdAt.toISOString()
        : input.createdAt
            ? new Date(input.createdAt).toISOString()
            : null;
    return [
        `Order ID: ${input.orderId}`,
        `Plan: ${input.planName}`,
        `Status: ${input.status}`,
        `Quantity: ${input.quantity}`,
        `Total: $${formatUsdMinorUnits(String(input.totalVnd))}`,
        createdAt ? `Created at: ${createdAt}` : "",
        "",
        "Delivered payload:",
        input.deliveredPayload?.trim() || "(empty)"
    ]
        .filter(Boolean)
        .join("\n");
}
export function buildOrderTxtFileName(orderId) {
    return `order-${String(orderId)}.txt`;
}
//# sourceMappingURL=order-text.js.map