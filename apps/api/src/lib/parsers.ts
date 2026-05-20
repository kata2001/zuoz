export function asBigInt(value: string | number | bigint) {
  return typeof value === "bigint" ? value : BigInt(value);
}

export function asOptionalBigInt(value: unknown) {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }

  return BigInt(String(value));
}

export function asNumber(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function splitStockLines(input: string) {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

