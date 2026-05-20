import { prisma } from "@bot-tele/db";
import { MoneyInputError, ensurePositiveMinorUnits, parseUsdInputToMinorUnits } from "@bot-tele/shared";
import { generateUserApiToken } from "../lib/user-api-auth.js";
import { asBigInt, asNumber } from "../lib/parsers.js";
export async function registerUsersModule(app) {
    app.post("/api/bot/users/upsert", async (request, reply) => {
        const body = request.body;
        if (!body?.telegramUserId) {
            return reply.code(400).send({ code: "MISSING_TELEGRAM_USER_ID" });
        }
        const telegramUserId = asBigInt(body.telegramUserId);
        const user = await prisma.$transaction(async (tx) => {
            const now = new Date();
            const existing = await tx.user.findUnique({
                where: { telegramUserId }
            });
            const userData = {
                username: body.username?.trim() || null,
                firstName: body.firstName?.trim() || null,
                lastName: body.lastName?.trim() || null,
                languageCode: body.languageCode?.trim() || "vi"
            };
            const record = existing
                ? await tx.user.update({
                    where: {
                        id: existing.id
                    },
                    data: {
                        ...userData,
                        ...(existing.apiToken
                            ? {}
                            : {
                                apiToken: generateUserApiToken(),
                                apiTokenCreatedAt: now
                            })
                    }
                })
                : await tx.user.create({
                    data: {
                        telegramUserId,
                        ...userData,
                        apiToken: generateUserApiToken(),
                        apiTokenCreatedAt: now
                    }
                });
            await tx.userWallet.upsert({
                where: { userId: record.id },
                create: {
                    userId: record.id
                },
                update: {}
            });
            return record;
        });
        return user;
    });
    app.get("/api/bot/users/:telegramUserId/profile", async (request, reply) => {
        const params = request.params;
        const user = await prisma.user.findUnique({
            where: {
                telegramUserId: asBigInt(params.telegramUserId)
            },
            include: {
                wallet: true,
                supportTopic: true
            }
        });
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        return {
            id: user.id,
            telegramUserId: user.telegramUserId,
            username: user.username,
            loginName: user.loginName,
            firstName: user.firstName,
            lastName: user.lastName,
            languageCode: user.languageCode,
            isOrderBlocked: user.isOrderBlocked,
            wallet: user.wallet,
            supportTopic: user.supportTopic
        };
    });
    app.get("/api/bot/users/:telegramUserId/wallet", async (request, reply) => {
        const params = request.params;
        const user = await prisma.user.findUnique({
            where: {
                telegramUserId: asBigInt(params.telegramUserId)
            }
        });
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        const [wallet, ledger] = await Promise.all([
            prisma.userWallet.findUnique({
                where: { userId: user.id }
            }),
            prisma.balanceLedger.findMany({
                where: { userId: user.id },
                orderBy: { createdAt: "desc" },
                take: 10
            })
        ]);
        return {
            wallet: wallet ?? {
                userId: user.id,
                balanceVnd: 0n,
                balanceUsdtMicro: 0n
            },
            recentLedger: ledger
        };
    });
    app.get("/api/admin/users", async (request) => {
        const query = request.query;
        const page = Math.max(1, asNumber(query.page, 1));
        const pageSize = Math.min(Math.max(1, asNumber(query.pageSize, 20)), 100);
        const search = query.q?.trim();
        const isNumeric = search ? /^\d+$/.test(search) : false;
        const where = {
            ...(query.orderBlocked === "true" ? { isOrderBlocked: true } : {}),
            ...(query.orderBlocked === "false" ? { isOrderBlocked: false } : {}),
            ...(search
                ? {
                    OR: [
                        { loginName: { contains: search, mode: "insensitive" } },
                        { username: { contains: search, mode: "insensitive" } },
                        { firstName: { contains: search, mode: "insensitive" } },
                        { lastName: { contains: search, mode: "insensitive" } },
                        ...(isNumeric ? [{ telegramUserId: asBigInt(search) }] : [])
                    ]
                }
                : {})
        };
        const [total, users] = await Promise.all([
            prisma.user.count({ where }),
            prisma.user.findMany({
                where,
                include: {
                    wallet: true,
                    _count: {
                        select: {
                            orders: true
                        }
                    }
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * pageSize,
                take: pageSize
            })
        ]);
        return {
            items: users.map((user) => ({
                id: user.id,
                loginName: user.loginName,
                telegramUserId: user.telegramUserId,
                username: user.username,
                firstName: user.firstName,
                lastName: user.lastName,
                isOrderBlocked: user.isOrderBlocked,
                wallet: user.wallet,
                ordersCount: user._count.orders,
                apiToken: user.apiToken,
                apiTokenCreatedAt: user.apiTokenCreatedAt,
                apiTokenLastUsedAt: user.apiTokenLastUsedAt,
                createdAt: user.createdAt
            })),
            total,
            page,
            pageSize,
            totalPages: total === 0 ? 1 : Math.ceil(total / pageSize)
        };
    });
    app.post("/api/admin/users/:id/api-token/regenerate", async (request, reply) => {
        const params = request.params;
        const userId = asBigInt(params.id);
        const user = await prisma.user.findUnique({
            where: {
                id: userId
            }
        });
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        const apiToken = generateUserApiToken();
        const now = new Date();
        const updated = await prisma.user.update({
            where: {
                id: userId
            },
            data: {
                apiToken,
                apiTokenCreatedAt: now,
                apiTokenLastUsedAt: null
            }
        });
        return {
            ok: true,
            userId: updated.id,
            apiToken: updated.apiToken,
            apiTokenCreatedAt: updated.apiTokenCreatedAt
        };
    });
    app.post("/api/admin/users/:id/block-orders", async (request) => {
        const params = request.params;
        await prisma.user.update({
            where: { id: asBigInt(params.id) },
            data: {
                isOrderBlocked: true
            }
        });
        return { ok: true };
    });
    app.post("/api/admin/users/:id/unblock-orders", async (request) => {
        const params = request.params;
        await prisma.user.update({
            where: { id: asBigInt(params.id) },
            data: {
                isOrderBlocked: false
            }
        });
        return { ok: true };
    });
    app.post("/api/admin/users/:id/wallet-adjustments", async (request, reply) => {
        const params = request.params;
        const body = request.body;
        const userId = asBigInt(params.id);
        if (!body.direction || (body.amountUsd === undefined && body.amountVnd === undefined)) {
            return reply.code(400).send({ code: "INVALID_WALLET_ADJUSTMENT" });
        }
        let amountMinor;
        try {
            amountMinor = ensurePositiveMinorUnits(parseUsdInputToMinorUnits(body.amountUsd ?? body.amountVnd ?? ""), "INVALID_WALLET_AMOUNT");
        }
        catch (error) {
            if (error instanceof MoneyInputError) {
                return reply.code(400).send({ code: error.code });
            }
            throw error;
        }
        try {
            const result = await prisma.$transaction(async (tx) => {
                const user = await tx.user.findUnique({
                    where: {
                        id: userId
                    },
                    select: {
                        id: true
                    }
                });
                if (!user) {
                    throw new MoneyInputError("USER_NOT_FOUND", "User not found.");
                }
                const wallet = await tx.userWallet.upsert({
                    where: { userId },
                    create: { userId },
                    update: {}
                });
                const balanceBefore = wallet.balanceVnd;
                const delta = body.direction === "credit" ? amountMinor : -amountMinor;
                const balanceAfter = balanceBefore + delta;
                if (balanceAfter < 0n) {
                    throw new MoneyInputError("INSUFFICIENT_BALANCE_FOR_ADMIN_DEBIT", "User balance is too low for this debit.");
                }
                const updatedWallet = await tx.userWallet.update({
                    where: { userId },
                    data: {
                        balanceVnd: balanceAfter
                    }
                });
                await tx.balanceLedger.create({
                    data: {
                        userId,
                        ledgerType: body.direction === "credit" ? "admin_adjust_credit" : "admin_adjust_debit",
                        currencyCode: "USD",
                        amount: delta,
                        balanceBefore,
                        balanceAfter,
                        referenceType: "admin_adjustment",
                        note: body.note?.trim() || null
                    }
                });
                return updatedWallet;
            });
            return {
                ok: true,
                wallet: result
            };
        }
        catch (error) {
            if (error instanceof MoneyInputError) {
                const statusCode = error.code === "USER_NOT_FOUND" ? 404 : 400;
                return reply.code(statusCode).send({ code: error.code });
            }
            throw error;
        }
    });
}
//# sourceMappingURL=users.js.map