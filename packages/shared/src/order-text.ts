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

export function buildOrderTxtContent(input: OrderTextInput) {
  const fileName =
    input.fileName ??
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

export function buildOrderTxtFileName(orderId: string | number | bigint) {
  return `order-${String(orderId)}.txt`;
}
