import { formatUsdMinorUnits } from "./money.js";

type OrderTextInput = {
  orderId: string | number | bigint;
  planName: string;
  status: string;
  quantity: number;
  totalVnd: string | number | bigint;
  createdAt?: string | Date | null;
  deliveredPayload?: string | null;
};

export function buildOrderTxtContent(input: OrderTextInput) {
  const createdAt =
    input.createdAt instanceof Date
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

export function buildOrderTxtFileName(orderId: string | number | bigint) {
  return `order-${String(orderId)}.txt`;
}
