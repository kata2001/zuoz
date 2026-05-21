import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@bot-tele/db";
import { formatUsdMinorUnits } from "@bot-tele/shared";
import { getVisibleCatalog, getVisiblePlanDetail, getVisibleProductPlans } from "./catalog.js";
import { createOrderForUser, getOrderForUser, listOrdersForUser, OrderFlowError } from "./orders.js";
import { asBigInt } from "../lib/parsers.js";
import { isMailConfigured, sendPasswordResetMail } from "../lib/mail.js";
import { generateUserApiToken, requireClientApiUser } from "../lib/user-api-auth.js";
import { clearWebSession, hashPassword, needsPasswordRehash, requireWebSessionUser, setWebSession, verifyPassword } from "../lib/web-auth.js";
export async function registerWebClientModule(app) {
    app.post("/api/web/auth/register", async (request, reply) => {
        const body = request.body;
        const loginName = normalizeLoginName(body.loginName);
        const email = normalizeEmail(body.email);
        if (!loginName || !isValidLoginName(loginName) || !isValidPassword(body.password) || !isValidEmail(email)) {
            return reply.code(400).send({
                code: "INVALID_REGISTER_INPUT",
                message: "Login name, email, or password is invalid."
            });
        }
        const existingLogin = await prisma.user.findUnique({
            where: {
                loginName
            }
        });
        if (existingLogin) {
            return reply.code(409).send({
                code: "LOGIN_NAME_ALREADY_EXISTS",
                message: "That login name is already taken."
            });
        }
        const existingEmail = await prisma.user.findFirst({
            where: {
                email
            }
        });
        if (existingEmail) {
            return reply.code(409).send({
                code: "EMAIL_ALREADY_EXISTS",
                message: "That email address is already in use."
            });
        }
        const now = new Date();
        const passwordHash = await hashPassword(body.password);
        const apiToken = generateUserApiToken();
        const user = await prisma.$transaction(async (tx) => {
            const created = await tx.user.create({
                data: {
                    loginName,
                    email,
                    passwordHash,
                    username: body.displayName?.trim() || null,
                    languageCode: body.languageCode?.trim() || "vi",
                    apiToken,
                    apiTokenCreatedAt: now
                }
            });
            const wallet = await tx.userWallet.create({
                data: {
                    userId: created.id
                }
            });
            return {
                user: created,
                wallet
            };
        });
        setWebSession(reply, user.user.id);
        return serializeWebUser(user.user, user.wallet);
    });
    app.post("/api/web/auth/login", async (request, reply) => {
        const body = request.body;
        const loginName = normalizeLoginName(body.loginName);
        if (!loginName || !body.password) {
            return reply.code(400).send({
                code: "INVALID_LOGIN_INPUT",
                message: "Login name and password are required."
            });
        }
        const user = await prisma.user.findUnique({
            where: {
                loginName
            }
        });
        if (!user || !user.passwordHash || !(await verifyPassword(body.password, user.passwordHash))) {
            return reply.code(401).send({
                code: "INVALID_CREDENTIALS",
                message: "Login name or password is incorrect."
            });
        }
        const activeUser = needsPasswordRehash(user.passwordHash)
            ? await prisma.user.update({
                where: {
                    id: user.id
                },
                data: {
                    passwordHash: await hashPassword(body.password)
                }
            })
            : user;
        const wallet = await prisma.userWallet.upsert({
            where: {
                userId: activeUser.id
            },
            create: {
                userId: activeUser.id
            },
            update: {}
        });
        setWebSession(reply, activeUser.id);
        return serializeWebUser(activeUser, wallet);
    });
    app.post("/api/web/auth/logout", async (_request, reply) => {
        clearWebSession(reply);
        return { ok: true };
    });
    app.post("/api/web/auth/forgot-password", async (request, reply) => {
        if (!isMailConfigured()) {
            return reply.code(503).send({
                code: "MAIL_SEND_UNAVAILABLE",
                message: "Password reset email is unavailable right now."
            });
        }
        const body = request.body;
        const email = normalizeEmail(body.email);
        if (!isValidEmail(email)) {
            return reply.code(400).send({
                code: "INVALID_EMAIL",
                message: "Enter a valid email address."
            });
        }
        const user = await prisma.user.findFirst({
            where: {
                email
            }
        });
        if (user) {
            const token = randomBytes(32).toString("hex");
            const tokenHash = hashPasswordResetToken(token);
            const expiresAt = new Date(Date.now() + getPasswordResetTtlMinutes() * 60 * 1000);
            await prisma.user.update({
                where: {
                    id: user.id
                },
                data: {
                    passwordResetTokenHash: tokenHash,
                    passwordResetExpiresAt: expiresAt
                }
            });
            try {
                await sendPasswordResetMail({
                    to: email,
                    loginName: user.loginName ?? user.username ?? "customer",
                    resetUrl: `${resolveShopBaseUrl(request)}/reset-password?token=${encodeURIComponent(token)}`,
                    expiresAt
                });
            }
            catch (error) {
                app.log.error({ error, email }, "Failed to send password reset email.");
                return reply.code(503).send({
                    code: "MAIL_SEND_UNAVAILABLE",
                    message: "Password reset email is unavailable right now."
                });
            }
        }
        return {
            ok: true
        };
    });
    app.post("/api/web/auth/reset-password", async (request, reply) => {
        const body = request.body;
        const token = body.token?.trim();
        if (!token || !isValidPassword(body.password)) {
            return reply.code(400).send({
                code: "INVALID_RESET_INPUT",
                message: "Reset token or password is invalid."
            });
        }
        const user = await prisma.user.findFirst({
            where: {
                passwordResetTokenHash: hashPasswordResetToken(token),
                passwordResetExpiresAt: {
                    gt: new Date()
                }
            }
        });
        if (!user) {
            return reply.code(400).send({
                code: "INVALID_OR_EXPIRED_RESET_TOKEN",
                message: "This reset link is invalid or has expired."
            });
        }
        const passwordHash = await hashPassword(body.password);
        await prisma.user.update({
            where: {
                id: user.id
            },
            data: {
                passwordHash,
                passwordResetTokenHash: null,
                passwordResetExpiresAt: null
            }
        });
        return {
            ok: true
        };
    });
    app.get("/api/web/me", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const wallet = await prisma.userWallet.upsert({
            where: {
                userId: user.id
            },
            create: {
                userId: user.id
            },
            update: {}
        });
        return serializeWebUser(user, wallet);
    });
    app.post("/api/web/account/email", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const body = request.body;
        const email = normalizeEmail(body.email);
        if (!isValidEmail(email)) {
            return reply.code(400).send({
                code: "INVALID_EMAIL",
                message: "Enter a valid email address."
            });
        }
        const existing = await prisma.user.findFirst({
            where: {
                email,
                NOT: {
                    id: user.id
                }
            }
        });
        if (existing) {
            return reply.code(409).send({
                code: "EMAIL_ALREADY_EXISTS",
                message: "That email address is already in use."
            });
        }
        const updated = await prisma.user.update({
            where: {
                id: user.id
            },
            data: {
                email
            }
        });
        const wallet = await prisma.userWallet.upsert({
            where: {
                userId: user.id
            },
            create: {
                userId: user.id
            },
            update: {}
        });
        return serializeWebUser(updated, wallet);
    });
    app.post("/api/web/account/password", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const body = request.body;
        if (!body.currentPassword || !isValidPassword(body.newPassword)) {
            return reply.code(400).send({
                code: "INVALID_PASSWORD_CHANGE_INPUT",
                message: "Current password or new password is invalid."
            });
        }
        if (!user.passwordHash || !(await verifyPassword(body.currentPassword, user.passwordHash))) {
            return reply.code(401).send({
                code: "INVALID_CURRENT_PASSWORD",
                message: "Current password is incorrect."
            });
        }
        const passwordHash = await hashPassword(body.newPassword);
        await prisma.user.update({
            where: {
                id: user.id
            },
            data: {
                passwordHash,
                passwordResetTokenHash: null,
                passwordResetExpiresAt: null
            }
        });
        return {
            ok: true
        };
    });
    app.get("/api/web/wallet", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        return getWalletPayload(user.id);
    });
    app.post("/api/web/api-token/regenerate", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const apiToken = generateUserApiToken();
        const now = new Date();
        const updated = await prisma.user.update({
            where: {
                id: user.id
            },
            data: {
                apiToken,
                apiTokenCreatedAt: now,
                apiTokenLastUsedAt: null
            }
        });
        return {
            ok: true,
            apiToken: updated.apiToken,
            apiTokenCreatedAt: updated.apiTokenCreatedAt
        };
    });
    app.get("/api/web/catalog", async (request) => {
        const language = (request.query.language ?? "vi");
        return {
            ...(await getVisibleCatalog(language)),
            supportContact: getSupportContact()
        };
    });
    app.get("/api/web/products/:productId/plans", async (request, reply) => {
        const params = request.params;
        const language = (request.query.language ?? "vi");
        const result = await getVisibleProductPlans(asBigInt(params.productId), language);
        if (!result) {
            return reply.code(404).send({ code: "PRODUCT_NOT_FOUND" });
        }
        return result;
    });
    app.get("/api/web/plans/:planId", async (request, reply) => {
        const params = request.params;
        const language = (request.query.language ?? "vi");
        const result = await getVisiblePlanDetail(asBigInt(params.planId), language);
        if (!result) {
            return reply.code(404).send({ code: "PLAN_NOT_FOUND" });
        }
        return result;
    });
    app.get("/api/web/orders", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const query = request.query;
        return listOrdersForUser(user.id, query.q);
    });
    app.get("/api/web/orders/:orderId", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const params = request.params;
        const order = await getOrderForUser(user.id, params.orderId);
        if (!order) {
            return reply.code(404).send({ code: "ORDER_NOT_FOUND" });
        }
        return order;
    });
    app.post("/api/web/orders", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const body = request.body;
        if (!body?.planId) {
            return reply.code(400).send({ code: "INVALID_ORDER_REQUEST" });
        }
        try {
            const result = await createOrderForUser(user.id, body);
            return {
                ok: true,
                orderId: result.orderId,
                deliveredPayload: result.deliveredPayload,
                balanceAfter: result.balanceAfter,
                planName: result.planName,
                totalVnd: result.totalVnd
            };
        }
        catch (error) {
            if (error instanceof OrderFlowError) {
                return reply.code(error.httpStatus).send({
                    code: error.code
                });
            }
            throw error;
        }
    });
    app.get("/api/client/me", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        const wallet = await prisma.userWallet.upsert({
            where: {
                userId: user.id
            },
            create: {
                userId: user.id
            },
            update: {}
        });
        return serializeWebUser(user, wallet);
    });
    app.get("/api/client/wallet", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        return getWalletPayload(user.id);
    });
    app.get("/api/client/balance", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        const wallet = await prisma.userWallet.upsert({
            where: {
                userId: user.id
            },
            create: {
                userId: user.id
            },
            update: {}
        });
        return {
            balance: formatUsdMinorUnits(wallet.balanceVnd)
        };
    });
    app.get("/api/client/products", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        const language = (request.query.language ?? "vi");
        const catalog = await getVisibleCatalog(language);
        return catalog.products.map((product) => ({
            productId: product.id,
            productName: product.name,
            description: product.description ?? ""
        }));
    });
    app.get("/api/client/catalog", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        const language = (request.query.language ?? "vi");
        return getVisibleCatalog(language);
    });
    app.get("/api/client/products/:productId/plans", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        const params = request.params;
        const language = (request.query.language ?? "vi");
        const result = await getVisibleProductPlans(asBigInt(params.productId), language);
        if (!result) {
            return reply.code(404).send({ code: "PRODUCT_NOT_FOUND" });
        }
        return {
            productId: result.product.id,
            productName: result.product.name,
            description: result.product.description ?? "",
            plans: result.plans.map((plan) => ({
                planId: plan.id,
                planName: plan.name,
                description: plan.description ?? "",
                price: formatUsdMinorUnits(plan.defaultPriceVnd),
                stock: plan.availableStock
            }))
        };
    });
    app.get("/api/client/plans/:planId", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        const params = request.params;
        const language = (request.query.language ?? "vi");
        const result = await getVisiblePlanDetail(asBigInt(params.planId), language);
        if (!result) {
            return reply.code(404).send({ code: "PLAN_NOT_FOUND" });
        }
        return {
            planId: result.id,
            productName: result.productName,
            planName: result.name,
            description: result.description ?? "",
            price: formatUsdMinorUnits(result.defaultPriceVnd),
            stock: result.availableStock
        };
    });
    app.get("/api/client/orders", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        const query = request.query;
        return listOrdersForUser(user.id, query.q);
    });
    app.get("/api/client/orders/:orderId", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        const params = request.params;
        const order = await getOrderForUser(user.id, params.orderId);
        if (!order) {
            return reply.code(404).send({ code: "ORDER_NOT_FOUND" });
        }
        return order;
    });
    app.post("/api/client/orders", async (request, reply) => {
        const user = await requireClientApiUser(request, reply);
        if (!user) {
            return reply;
        }
        const body = request.body;
        if (!body?.planId) {
            return reply.code(400).send({ code: "INVALID_ORDER_REQUEST" });
        }
        try {
            const result = await createOrderForUser(user.id, body);
            return {
                ok: true,
                ...result
            };
        }
        catch (error) {
            if (error instanceof OrderFlowError) {
                return reply.code(error.httpStatus).send({
                    code: error.code
                });
            }
            throw error;
        }
    });
}
async function getWalletPayload(userId) {
    const [wallet, recentLedger] = await Promise.all([
        prisma.userWallet.upsert({
            where: { userId },
            create: { userId },
            update: {}
        }),
        prisma.balanceLedger.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
            take: 10
        })
    ]);
    return {
        wallet,
        recentLedger
    };
}
function serializeWebUser(user, wallet) {
    return {
        id: user.id,
        loginName: user.loginName,
        email: user.email,
        displayName: user.username,
        telegramUserId: user.telegramUserId,
        languageCode: user.languageCode,
        wallet,
        apiToken: user.apiToken,
        apiTokenCreatedAt: user.apiTokenCreatedAt,
        apiTokenLastUsedAt: user.apiTokenLastUsedAt,
        createdAt: user.createdAt
    };
}
function normalizeLoginName(value) {
    return value?.trim().toLowerCase() ?? "";
}
function normalizeEmail(value) {
    return value?.trim().toLowerCase() ?? "";
}
function isValidLoginName(value) {
    return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(value);
}
function isValidEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function isValidPassword(value) {
    return Boolean(value && value.length >= 6);
}
function hashPasswordResetToken(value) {
    return createHash("sha256").update(value).digest("hex");
}
function resolveShopBaseUrl(request) {
    const configured = process.env.SHOP_BASE_URL?.trim();
    if (configured) {
        return configured.replace(/\/+$/, "");
    }
    const origin = request.headers.origin?.trim();
    if (origin) {
        return origin.replace(/\/+$/, "");
    }
    const host = request.headers.host?.trim();
    if (host) {
        return `https://${host}`;
    }
    return "http://localhost:5173";
}
function getPasswordResetTtlMinutes() {
    const minutes = Number(process.env.PASSWORD_RESET_TTL_MINUTES ?? 60);
    return Number.isFinite(minutes) ? Math.max(5, minutes) : 60;
}
function getSupportContact() {
    return process.env.SUPPORT_CONTACT?.trim() || "@suportsbgm";
}
//# sourceMappingURL=web-client.js.map