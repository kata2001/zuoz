const USD_MINOR_DIGITS = 3n;
const USD_MINOR_FACTOR = 10n ** USD_MINOR_DIGITS;
const USD_DECIMAL_INPUT = /^-?\d+(?:\.\d{1,3})?$/;

export class MoneyInputError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function parseUsdInputToMinorUnits(value: string | number | bigint) {
  if (typeof value === "bigint") {
    return value;
  }

  const normalized = String(value).trim();

  if (!normalized) {
    throw new MoneyInputError("INVALID_MONEY_AMOUNT", "Amount is required.");
  }

  if (!USD_DECIMAL_INPUT.test(normalized)) {
    throw new MoneyInputError(
      "INVALID_MONEY_AMOUNT",
      "Amount must be a number with up to 3 decimal places."
    );
  }

  const sign = normalized.startsWith("-") ? -1n : 1n;
  const unsigned = sign < 0 ? normalized.slice(1) : normalized;
  const [wholePartRaw, fractionalPartRaw = ""] = unsigned.split(".");
  const wholePart = wholePartRaw || "0";
  const fractionalPart = `${fractionalPartRaw}000`.slice(0, 3);
  const minorUnits =
    BigInt(wholePart) * USD_MINOR_FACTOR + BigInt(fractionalPart || "0");

  return minorUnits * sign;
}

export function formatUsdMinorUnits(value: string | number | bigint) {
  const minorUnits = toMinorUnitsBigInt(value);
  const sign = minorUnits < 0n ? "-" : "";
  const absolute = minorUnits < 0n ? -minorUnits : minorUnits;
  const wholePart = absolute / USD_MINOR_FACTOR;
  const fractionalPart = String(absolute % USD_MINOR_FACTOR).padStart(3, "0");

  return `${sign}${wholePart.toString()}.${fractionalPart}`;
}

export function usdMinorUnitsToUsdtMicro(value: string | number | bigint) {
  const minorUnits = toMinorUnitsBigInt(value);

  return minorUnits * 1_000n;
}

export function usdMinorUnitsToTokenAtomicUnits(
  value: string | number | bigint,
  tokenDecimals: number
) {
  const minorUnits = toMinorUnitsBigInt(value);
  const decimals = normalizeTokenDecimals(tokenDecimals);

  if (decimals < Number(USD_MINOR_DIGITS)) {
    return minorUnits / 10n ** BigInt(Number(USD_MINOR_DIGITS) - decimals);
  }

  return minorUnits * 10n ** BigInt(decimals - Number(USD_MINOR_DIGITS));
}

export function formatTokenAtomicUnits(
  value: string | number | bigint,
  tokenDecimals: number
) {
  const atomicUnits = toMinorUnitsBigInt(value);
  const decimals = normalizeTokenDecimals(tokenDecimals);
  const sign = atomicUnits < 0n ? "-" : "";
  const absolute = atomicUnits < 0n ? -atomicUnits : atomicUnits;
  const factor = 10n ** BigInt(decimals);
  const wholePart = absolute / factor;
  const fractionalPart = String(absolute % factor).padStart(decimals, "0").replace(/0+$/, "");

  return fractionalPart ? `${sign}${wholePart.toString()}.${fractionalPart}` : `${sign}${wholePart.toString()}`;
}

export function ensurePositiveMinorUnits(value: bigint, errorCode = "INVALID_MONEY_AMOUNT") {
  if (value <= 0n) {
    throw new MoneyInputError(errorCode, "Amount must be greater than zero.");
  }

  return value;
}

export function ensureNonNegativeMinorUnits(
  value: bigint,
  errorCode = "INVALID_MONEY_AMOUNT"
) {
  if (value < 0n) {
    throw new MoneyInputError(errorCode, "Amount must not be negative.");
  }

  return value;
}

function toMinorUnitsBigInt(value: string | number | bigint) {
  if (typeof value === "bigint") {
    return value;
  }

  if (typeof value === "number") {
    return BigInt(Math.trunc(value));
  }

  return value.includes(".") ? parseUsdInputToMinorUnits(value) : BigInt(value);
}

function normalizeTokenDecimals(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 30) {
    throw new MoneyInputError("INVALID_TOKEN_DECIMALS", "Token decimals must be an integer between 0 and 30.");
  }

  return value;
}
