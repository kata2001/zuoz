export function asBigInt(value) {
    return typeof value === "bigint" ? value : BigInt(value);
}
export function asOptionalBigInt(value) {
    if (value === null || value === undefined || value === "") {
        return undefined;
    }
    return BigInt(String(value));
}
export function asNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}
export function splitStockLines(input) {
    return input
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
}
//# sourceMappingURL=parsers.js.map