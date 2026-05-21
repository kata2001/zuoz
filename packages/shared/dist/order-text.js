export function buildOrderTxtContent(input) {
    const fileName = input.fileName ??
        (input.orderId !== undefined ? buildOrderTxtFileName(input.orderId) : "order.txt");
    return [
        `Filename: ${fileName}`,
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