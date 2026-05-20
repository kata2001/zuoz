import { Prisma } from "@bot-tele/db";
export function toJsonSafe(payload) {
    if (payload === null || payload === undefined) {
        return payload;
    }
    if (typeof payload === "bigint") {
        return payload.toString();
    }
    if (payload instanceof Date) {
        return payload.toISOString();
    }
    if (payload instanceof Prisma.Decimal) {
        return payload.toString();
    }
    if (Buffer.isBuffer(payload) || payload instanceof Uint8Array) {
        return payload;
    }
    if (Array.isArray(payload)) {
        return payload.map((item) => toJsonSafe(item));
    }
    if (typeof payload === "object") {
        const entries = Object.entries(payload).map(([key, value]) => [
            key,
            toJsonSafe(value)
        ]);
        return Object.fromEntries(entries);
    }
    return payload;
}
//# sourceMappingURL=safe-json.js.map