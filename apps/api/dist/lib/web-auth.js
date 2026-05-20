import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import bcrypt from "bcryptjs";
import { prisma } from "@bot-tele/db";
const scrypt = promisify(scryptCallback);
const sessionCookieName = process.env.WEB_SESSION_COOKIE_NAME?.trim() || "bottele_client_session";
const sessionSecret = process.env.WEB_SESSION_SECRET?.trim() ||
    process.env.ADMIN_API_TOKEN ||
    "dev-web-session-secret";
const sessionTtlSeconds = Math.max(60, Number(process.env.WEB_SESSION_TTL_SECONDS ?? 60 * 60 * 24 * 30));
export async function hashPassword(password) {
    const salt = randomBytes(16).toString("hex");
    const derived = (await scrypt(password, salt, 64));
    return `scrypt:${salt}:${derived.toString("hex")}`;
}
export async function verifyPassword(password, storedHash) {
    if (isLegacyBcryptHash(storedHash)) {
        return bcrypt.compareSync(password, normalizeLegacyBcryptHash(storedHash));
    }
    const [algorithm, salt, digest] = storedHash.split(":");
    if (algorithm !== "scrypt" || !salt || !digest) {
        return false;
    }
    const derived = (await scrypt(password, salt, 64));
    const expected = Buffer.from(digest, "hex");
    if (derived.length !== expected.length) {
        return false;
    }
    return timingSafeEqual(derived, expected);
}
export function needsPasswordRehash(storedHash) {
    return isLegacyBcryptHash(storedHash);
}
export function setWebSession(reply, userId) {
    const expiresAt = Math.floor(Date.now() / 1000) + sessionTtlSeconds;
    const payload = encodeBase64Url(JSON.stringify({ userId: userId.toString(), expiresAt }));
    const signature = signValue(payload);
    reply.header("set-cookie", serializeCookie(`${payload}.${signature}`, sessionTtlSeconds));
}
export function clearWebSession(reply) {
    reply.header("set-cookie", `${sessionCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}
export async function requireWebSessionUser(request, reply) {
    const token = parseCookies(request.headers.cookie ?? "")[sessionCookieName];
    if (!token) {
        await reply.code(401).send({
            code: "WEB_AUTH_REQUIRED",
            message: "Please sign in first."
        });
        return null;
    }
    const payload = verifySessionToken(token);
    if (!payload) {
        clearWebSession(reply);
        await reply.code(401).send({
            code: "INVALID_WEB_SESSION",
            message: "Your session is invalid. Please sign in again."
        });
        return null;
    }
    const user = await prisma.user.findUnique({
        where: {
            id: BigInt(payload.userId)
        }
    });
    if (!user) {
        clearWebSession(reply);
        await reply.code(401).send({
            code: "USER_NOT_FOUND",
            message: "The signed-in user no longer exists."
        });
        return null;
    }
    return user;
}
function verifySessionToken(token) {
    const [payload, signature] = token.split(".");
    if (!payload || !signature) {
        return null;
    }
    const expectedSignature = signValue(payload);
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expectedSignature);
    if (actualBuffer.length !== expectedBuffer.length) {
        return null;
    }
    if (!timingSafeEqual(actualBuffer, expectedBuffer)) {
        return null;
    }
    try {
        const decoded = JSON.parse(decodeBase64Url(payload));
        if (!decoded.userId || !decoded.expiresAt || decoded.expiresAt < Math.floor(Date.now() / 1000)) {
            return null;
        }
        return {
            userId: decoded.userId,
            expiresAt: decoded.expiresAt
        };
    }
    catch {
        return null;
    }
}
function signValue(value) {
    return createHmac("sha256", sessionSecret).update(value).digest("base64url");
}
function isLegacyBcryptHash(value) {
    return /^\$2[aby]\$\d{2}\$/.test(value);
}
function normalizeLegacyBcryptHash(value) {
    return value.startsWith("$2y$") ? `$2b$${value.slice(4)}` : value;
}
function encodeBase64Url(value) {
    return Buffer.from(value, "utf8").toString("base64url");
}
function decodeBase64Url(value) {
    return Buffer.from(value, "base64url").toString("utf8");
}
function serializeCookie(value, maxAgeSeconds) {
    return `${sessionCookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}
function parseCookies(cookieHeader) {
    return cookieHeader
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean)
        .reduce((accumulator, part) => {
        const [name, ...rest] = part.split("=");
        if (name) {
            accumulator[name] = rest.join("=");
        }
        return accumulator;
    }, {});
}
//# sourceMappingURL=web-auth.js.map