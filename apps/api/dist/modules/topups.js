import { randomUUID } from "node:crypto";
import { prisma } from "@bot-tele/db";
import { MoneyInputError, ensurePositiveMinorUnits, parseUsdInputToMinorUnits, usdMinorUnitsToTokenAtomicUnits } from "@bot-tele/shared";
import QRCode from "qrcode";
import { loadConfig } from "../config.js";
import { findOnchainDepositForAddress } from "../lib/onchain-topups.js";
import { getEffectivePaymentMethods } from "../lib/payment-methods.js";
import { asBigInt } from "../lib/parsers.js";
import { requireWebSessionUser } from "../lib/web-auth.js";
const ONCHAIN_METHOD_CODES = new Set(["usdt_trc20", "usdt_bep20"]);
const activeTopupStatuses = ["pending", "awaiting_confirmation"];
const disabledResponse = {
    code: "TOPUP_DISABLED",
    message: "This top-up network is not configured yet."
};
export async function registerTopupsModule(app) {
    let maintenanceTimer = null;
    let closed = false;
    const scheduleMaintenance = (delayMs) => {
        maintenanceTimer = setTimeout(async () => {
            if (closed) {
                return;
            }
            let nextDelay = 30000;
            try {
                const methodMap = await getOnchainMethodMap();
                await reconcilePendingOnchainTopups(methodMap);
                nextDelay = getNextPollDelay(methodMap);
            }
            catch (error) {
                if (!isRateLimitError(error)) {
                    app.log.error({ error }, "Could not reconcile on-chain top-ups.");
                }
            }
            finally {
                if (!closed) {
                    scheduleMaintenance(nextDelay);
                }
            }
        }, delayMs);
    };
    scheduleMaintenance(0);
    app.addHook("onClose", async () => {
        closed = true;
        if (maintenanceTimer) {
            clearTimeout(maintenanceTimer);
        }
    });
    app.post("/api/bot/users/:telegramUserId/topups", async (request, reply) => {
        const params = request.params;
        const body = request.body;
        if (body.amountUsd === undefined && body.amountVnd === undefined) {
            return reply.code(400).send({ code: "INVALID_TOPUP_AMOUNT" });
        }
        let amountMinor;
        try {
            amountMinor = ensurePositiveMinorUnits(parseUsdInputToMinorUnits(body.amountUsd ?? body.amountVnd ?? ""), "INVALID_TOPUP_AMOUNT");
        }
        catch (error) {
            if (error instanceof MoneyInputError) {
                return reply.code(400).send({ code: error.code });
            }
            throw error;
        }
        const [user, methodMap] = await Promise.all([
            prisma.user.findUnique({
                where: {
                    telegramUserId: asBigInt(params.telegramUserId)
                }
            }),
            getOnchainMethodMap()
        ]);
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        const selectedMethodCode = pickRequestedMethodCode(body.paymentMethodCode, methodMap);
        const method = methodMap.get(selectedMethodCode);
        if (!method || !method.isEnabled) {
            return reply.code(400).send(disabledResponse);
        }
        try {
            await reconcilePendingOnchainTopups(methodMap, {
                userId: user.id
            });
        }
        catch (error) {
            if (!isRateLimitError(error)) {
                throw error;
            }
        }
        try {
            const result = await prisma.$transaction(async (tx) => {
                const now = new Date();
                await expireActiveUserTopupsInTransaction(tx, user.id, now);
                const topup = await tx.topupRequest.create({
                    data: {
                        userId: user.id,
                        paymentMethodCode: method.methodCode,
                        requestedAmountVnd: amountMinor,
                        expectedWalletCreditVnd: amountMinor,
                        status: "pending",
                        paymentReference: buildTopupReference(),
                        sourceCoin: method.coin,
                        sourceNetwork: method.network,
                        sourceAmountUsdtMicro: null,
                        expiresAt: addMinutes(now, method.topupTtlMinutes)
                    }
                });
                const lockedAddress = await lockAddressForTopup(tx, topup.id, method, now);
                if (!lockedAddress) {
                    throw new NoAvailableDepositAddressError();
                }
                const updatedTopup = await tx.topupRequest.update({
                    where: {
                        id: topup.id
                    },
                    data: {
                        status: "awaiting_confirmation",
                        depositAddressId: lockedAddress.id,
                        depositAddressText: lockedAddress.address,
                        depositAddressTag: lockedAddress.addressTag,
                        qrPayload: lockedAddress.address
                    }
                });
                return {
                    reused: false,
                    topup: updatedTopup
                };
            });
            return serializeTopup(result.topup, result.reused, method);
        }
        catch (error) {
            if (error instanceof NoAvailableDepositAddressError) {
                return reply.code(409).send({
                    code: "NO_AVAILABLE_DEPOSIT_ADDRESS",
                    message: "All deposit addresses for this network are currently busy."
                });
            }
            throw error;
        }
    });
    app.get("/api/bot/users/:telegramUserId/topups", async (request, reply) => {
        const params = request.params;
        const user = await prisma.user.findUnique({
            where: {
                telegramUserId: asBigInt(params.telegramUserId)
            }
        });
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        try {
            await reconcilePendingOnchainTopups(await getOnchainMethodMap(), {
                userId: user.id
            });
        }
        catch (error) {
            if (!isRateLimitError(error)) {
                throw error;
            }
        }
        const methodMap = await getOnchainMethodMap();
        const topups = await prisma.topupRequest.findMany({
            where: {
                userId: user.id
            },
            orderBy: { createdAt: "desc" },
            take: 20
        });
        return topups.map((topup) => serializeTopup(topup, false, methodMap.get(topup.paymentMethodCode)));
    });
    app.get("/api/bot/users/:telegramUserId/topups/:topupId", async (request, reply) => {
        const params = request.params;
        const user = await prisma.user.findUnique({
            where: {
                telegramUserId: asBigInt(params.telegramUserId)
            }
        });
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        const topupId = asBigInt(params.topupId);
        try {
            await reconcilePendingOnchainTopups(await getOnchainMethodMap(), {
                userId: user.id,
                topupId
            });
        }
        catch (error) {
            if (!isRateLimitError(error)) {
                throw error;
            }
        }
        const topup = await prisma.topupRequest.findFirst({
            where: {
                id: topupId,
                userId: user.id
            }
        });
        if (!topup) {
            return reply.code(404).send({ code: "TOPUP_NOT_FOUND" });
        }
        return serializeTopup(topup, false, (await getOnchainMethodMap()).get(topup.paymentMethodCode));
    });
    app.post("/api/bot/users/:telegramUserId/topups/:topupId/submit-proof", async (_request, reply) => reply.code(400).send({
        code: "TOPUP_PROOF_NOT_SUPPORTED",
        message: "This payment flow is checked automatically from the assigned on-chain address."
    }));
    app.get("/api/bot/topup-methods", async () => {
        const methodMap = await getOnchainMethodMap();
        return [...methodMap.values()].map((method) => ({
            methodCode: method.methodCode,
            displayName: method.displayName,
            isEnabled: method.isEnabled,
            coin: method.coin,
            network: method.network
        }));
    });
    app.post("/api/web/topups", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const body = request.body;
        try {
            const amountMinor = parseRequestedTopupAmountMinor(body.amountUsd ?? body.amountVnd);
            return await createTopupForKnownUser(user.id, amountMinor, body.paymentMethodCode);
        }
        catch (error) {
            return handleTopupFlowError(reply, error);
        }
    });
    app.get("/api/web/topups", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        try {
            await reconcilePendingOnchainTopups(await getOnchainMethodMap(), {
                userId: user.id
            });
        }
        catch (error) {
            if (!isRateLimitError(error)) {
                throw error;
            }
        }
        const methodMap = await getOnchainMethodMap();
        const topups = await prisma.topupRequest.findMany({
            where: {
                userId: user.id
            },
            orderBy: { createdAt: "desc" },
            take: 20
        });
        return topups.map((topup) => serializeTopup(topup, false, methodMap.get(topup.paymentMethodCode)));
    });
    app.get("/api/web/topups/:topupId", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const params = request.params;
        const topupId = asBigInt(params.topupId);
        try {
            await reconcilePendingOnchainTopups(await getOnchainMethodMap(), {
                userId: user.id,
                topupId
            });
        }
        catch (error) {
            if (!isRateLimitError(error)) {
                throw error;
            }
        }
        const topup = await prisma.topupRequest.findFirst({
            where: {
                id: topupId,
                userId: user.id
            }
        });
        if (!topup) {
            return reply.code(404).send({ code: "TOPUP_NOT_FOUND" });
        }
        return serializeTopup(topup, false, (await getOnchainMethodMap()).get(topup.paymentMethodCode));
    });
    app.get("/api/web/topups/:topupId/qr", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const params = request.params;
        const topupId = asBigInt(params.topupId);
        const topup = await prisma.topupRequest.findFirst({
            where: {
                id: topupId,
                userId: user.id
            }
        });
        if (!topup) {
            return reply.code(404).send({ code: "TOPUP_NOT_FOUND" });
        }
        const qrPayload = topup.qrPayload || topup.depositAddressText;
        if (!qrPayload) {
            return reply.code(404).send({ code: "TOPUP_QR_NOT_AVAILABLE" });
        }
        const buffer = await QRCode.toBuffer(qrPayload, {
            type: "png",
            width: 360,
            margin: 1,
            color: {
                dark: "#17202d",
                light: "#ffffffff"
            }
        });
        reply.header("cache-control", "no-store");
        reply.type("image/png");
        return reply.send(buffer);
    });
    app.get("/api/web/topup-methods", async (request, reply) => {
        const user = await requireWebSessionUser(request, reply);
        if (!user) {
            return reply;
        }
        const methodMap = await getOnchainMethodMap();
        return [...methodMap.values()].map((method) => ({
            methodCode: method.methodCode,
            displayName: method.displayName,
            isEnabled: method.isEnabled,
            coin: method.coin,
            network: method.network
        }));
    });
    app.get("/api/admin/topups", async (request) => {
        const query = request.query;
        const methodMap = await getOnchainMethodMap();
        const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
        const pageSize = Math.min(100, Math.max(10, Number.parseInt(query.pageSize ?? "20", 10) || 20));
        const q = query.q?.trim() ?? "";
        const numericQuery = /^\d+$/.test(q) ? BigInt(q) : null;
        const where = q
            ? {
                OR: [
                    ...(numericQuery
                        ? [{ id: numericQuery }, { user: { telegramUserId: numericQuery } }]
                        : []),
                    { user: { username: { contains: q, mode: "insensitive" } } },
                    { user: { loginName: { contains: q, mode: "insensitive" } } }
                ]
            }
            : {};
        const [total, topups] = await Promise.all([
            prisma.topupRequest.count({ where }),
            prisma.topupRequest.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * pageSize,
                take: pageSize,
                include: {
                    user: true
                }
            })
        ]);
        return {
            items: topups.map((topup) => ({
                ...serializeTopup(topup, false, methodMap.get(topup.paymentMethodCode)),
                telegramUserId: topup.user.telegramUserId,
                username: topup.user.username,
                loginName: topup.user.loginName
            })),
            total,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil(total / pageSize))
        };
    });
}
async function createTopupForKnownUser(userId, amountMinor, paymentMethodCode) {
    const methodMap = await getOnchainMethodMap();
    const selectedMethodCode = pickRequestedMethodCode(paymentMethodCode, methodMap);
    const method = methodMap.get(selectedMethodCode);
    if (!method || !method.isEnabled) {
        throw new TopupFlowError("TOPUP_DISABLED", 400, disabledResponse.message);
    }
    try {
        await reconcilePendingOnchainTopups(methodMap, {
            userId
        });
    }
    catch (error) {
        if (!isRateLimitError(error)) {
            throw error;
        }
    }
    try {
        const result = await prisma.$transaction(async (tx) => {
            const now = new Date();
            await expireActiveUserTopupsInTransaction(tx, userId, now);
            const topup = await tx.topupRequest.create({
                data: {
                    userId,
                    paymentMethodCode: method.methodCode,
                    requestedAmountVnd: amountMinor,
                    expectedWalletCreditVnd: amountMinor,
                    status: "pending",
                    paymentReference: buildTopupReference(),
                    sourceCoin: method.coin,
                    sourceNetwork: method.network,
                    sourceAmountUsdtMicro: null,
                    expiresAt: addMinutes(now, method.topupTtlMinutes)
                }
            });
            const lockedAddress = await lockAddressForTopup(tx, topup.id, method, now);
            if (!lockedAddress) {
                throw new NoAvailableDepositAddressError();
            }
            const updatedTopup = await tx.topupRequest.update({
                where: {
                    id: topup.id
                },
                data: {
                    status: "awaiting_confirmation",
                    depositAddressId: lockedAddress.id,
                    depositAddressText: lockedAddress.address,
                    depositAddressTag: lockedAddress.addressTag,
                    qrPayload: lockedAddress.address
                }
            });
            return {
                reused: false,
                topup: updatedTopup
            };
        });
        return serializeTopup(result.topup, result.reused, method);
    }
    catch (error) {
        if (error instanceof NoAvailableDepositAddressError) {
            throw new TopupFlowError("NO_AVAILABLE_DEPOSIT_ADDRESS", 409, "All deposit addresses for this network are currently busy.");
        }
        throw error;
    }
}
function parseRequestedTopupAmountMinor(value) {
    if (value === undefined) {
        throw new TopupFlowError("INVALID_TOPUP_AMOUNT", 400);
    }
    try {
        return ensurePositiveMinorUnits(parseUsdInputToMinorUnits(value), "INVALID_TOPUP_AMOUNT");
    }
    catch (error) {
        if (error instanceof MoneyInputError) {
            throw new TopupFlowError(error.code, 400);
        }
        throw error;
    }
}
function handleTopupFlowError(reply, error) {
    if (error instanceof TopupFlowError) {
        return reply.code(error.httpStatus).send({
            code: error.code,
            ...(error.message ? { message: error.message } : {})
        });
    }
    throw error;
}
async function reconcilePendingOnchainTopups(methodMap, filter) {
    const activeTopups = await prisma.topupRequest.findMany({
        where: {
            paymentMethodCode: {
                in: [...ONCHAIN_METHOD_CODES]
            },
            status: {
                in: [...activeTopupStatuses]
            },
            ...(filter?.userId ? { userId: filter.userId } : {}),
            ...(filter?.topupId ? { id: filter.topupId } : {})
        },
        orderBy: { createdAt: "asc" }
    });
    if (activeTopups.length === 0) {
        return;
    }
    const now = new Date();
    for (const topup of activeTopups) {
        const method = methodMap.get(topup.paymentMethodCode);
        if (topup.expiresAt && topup.expiresAt <= now) {
            await expireTopup(topup.id, topup.depositAddressId);
            continue;
        }
        if (!method) {
            continue;
        }
        if (!topup.depositAddressText) {
            continue;
        }
        const deposits = (await findOnchainDepositForAddress(method, topup.depositAddressText)).sort((left, right) => left.timestampMs - right.timestampMs);
        const match = deposits.find((deposit) => depositMatchesTopup(deposit, topup, method));
        if (match) {
            await completeTopupFromDeposit(topup.id, match);
            continue;
        }
    }
}
async function getOnchainMethodMap() {
    const paymentMethods = await getEffectivePaymentMethods(loadConfig());
    const methodMap = new Map();
    for (const method of paymentMethods) {
        if (!ONCHAIN_METHOD_CODES.has(method.methodCode)) {
            continue;
        }
        const providerConfig = toObject(method.providerConfig);
        const code = method.methodCode;
        methodMap.set(code, {
            methodCode: code,
            displayName: method.displayName,
            isEnabled: method.isEnabled,
            coin: stringValue(providerConfig.coin, "USDT").toUpperCase(),
            network: stringValue(providerConfig.network, code === "usdt_trc20" ? "TRC20" : "BEP20").toUpperCase(),
            tokenContract: stringValue(providerConfig.tokenContract, code === "usdt_trc20"
                ? "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"
                : "0x55d398326f99059fF775485246999027B3197955"),
            topupTtlMinutes: positiveNumber(providerConfig.topupTtlMinutes, 15),
            addressReuseCooldownMinutes: nonNegativeNumber(providerConfig.addressReuseCooldownMinutes, 60),
            pollIntervalMs: positiveNumber(providerConfig.pollIntervalMs, 30000),
            minConfirmations: positiveNumber(providerConfig.minConfirmations, code === "usdt_trc20" ? 1 : 3),
            tokenDecimals: positiveNumber(providerConfig.tokenDecimals, code === "usdt_trc20" ? 6 : 18),
            apiBaseUrl: stringValue(providerConfig.apiBaseUrl, "https://api.trongrid.io"),
            rpcUrl: stringValue(providerConfig.rpcUrl, "https://bsc-dataseed.binance.org"),
            lookbackBlocks: positiveNumber(providerConfig.lookbackBlocks, 2500)
        });
    }
    return methodMap;
}
function getNextPollDelay(methodMap) {
    const delays = [...methodMap.values()].map((method) => method.pollIntervalMs);
    return delays.length > 0 ? Math.max(5000, Math.min(...delays)) : 30000;
}
function pickRequestedMethodCode(value, methodMap) {
    const requested = (value?.trim().toLowerCase() || "usdt_trc20");
    if (methodMap.has(requested)) {
        return requested;
    }
    return "usdt_trc20";
}
async function expireActiveUserTopupsInTransaction(tx, userId, now) {
    const openTopups = await tx.topupRequest.findMany({
        where: {
            userId,
            status: {
                in: [...activeTopupStatuses]
            }
        },
        orderBy: { createdAt: "desc" }
    });
    for (const topup of openTopups) {
        if (topup.expiresAt && topup.expiresAt <= now) {
            await expireTopupInTransaction(tx, topup.id, topup.depositAddressId, now);
            continue;
        }
        await expireTopupInTransaction(tx, topup.id, topup.depositAddressId, now);
    }
}
async function lockAddressForTopup(tx, topupId, method, now) {
    const reusableAfter = addMinutes(now, -method.addressReuseCooldownMinutes);
    for (let attempts = 0; attempts < 20; attempts += 1) {
        const candidate = await tx.depositAddress.findFirst({
            where: {
                providerCode: method.methodCode,
                coin: method.coin,
                network: method.network,
                status: "available",
                currentTopupRequestId: null,
                OR: [{ releasedAt: null }, { releasedAt: { lte: reusableAfter } }]
            },
            orderBy: [{ releasedAt: "asc" }, { id: "asc" }]
        });
        if (!candidate) {
            return null;
        }
        const result = await tx.depositAddress.updateMany({
            where: {
                id: candidate.id,
                status: "available",
                currentTopupRequestId: null
            },
            data: {
                status: "locked",
                currentTopupRequestId: topupId,
                lockedAt: now
            }
        });
        if (result.count === 1) {
            return candidate;
        }
    }
    return null;
}
async function completeTopupFromDeposit(topupId, deposit) {
    await prisma.$transaction(async (tx) => {
        const topup = await tx.topupRequest.findUnique({
            where: {
                id: topupId
            }
        });
        if (!topup || topup.status === "completed") {
            return;
        }
        const eventId = deposit.txId;
        const existingEvent = await tx.topupEvent.findUnique({
            where: {
                providerCode_providerEventId: {
                    providerCode: topup.paymentMethodCode,
                    providerEventId: eventId
                }
            }
        });
        if (existingEvent) {
            return;
        }
        const actualWalletCreditMinor = tokenAtomicUnitsToUsdMinorUnits(deposit.amountUsdtMicro, inferTokenDecimals(topup.sourceNetwork));
        if (actualWalletCreditMinor <= 0n) {
            return;
        }
        const wallet = await tx.userWallet.upsert({
            where: {
                userId: topup.userId
            },
            create: {
                userId: topup.userId
            },
            update: {}
        });
        const balanceBefore = wallet.balanceVnd;
        const balanceAfter = balanceBefore + actualWalletCreditMinor;
        const now = new Date();
        await tx.userWallet.update({
            where: {
                userId: topup.userId
            },
            data: {
                balanceVnd: balanceAfter
            }
        });
        await tx.balanceLedger.create({
            data: {
                userId: topup.userId,
                ledgerType: "topup_credit",
                currencyCode: "USD",
                amount: actualWalletCreditMinor,
                balanceBefore,
                balanceAfter,
                referenceType: "topup",
                referenceId: topup.id,
                note: deposit.txId
            }
        });
        await tx.topupEvent.create({
            data: {
                topupRequestId: topup.id,
                providerCode: topup.paymentMethodCode,
                providerEventId: eventId,
                providerStatus: "success",
                transactionId: deposit.txId,
                sourceAmountVnd: actualWalletCreditMinor,
                sourceAmountUsdtMicro: null,
                walletCreditVnd: actualWalletCreditMinor,
                rawPayload: toPrismaJsonValue({
                    txId: deposit.txId,
                    address: deposit.address,
                    amountUsdtMicro: deposit.amountUsdtMicro.toString(),
                    timestampMs: deposit.timestampMs,
                    confirmations: deposit.confirmations
                }),
                creditedAt: now
            }
        });
        await tx.topupRequest.update({
            where: {
                id: topup.id
            },
            data: {
                status: "completed",
                expectedWalletCreditVnd: actualWalletCreditMinor,
                completedAt: now,
                transactionId: deposit.txId,
                paymentReference: deposit.txId,
                sourceAmountUsdtMicro: null
            }
        });
        await releaseAddressInTransaction(tx, topup.id, topup.depositAddressId, now);
    });
}
async function expireTopup(topupId, depositAddressId) {
    await prisma.$transaction(async (tx) => {
        await expireTopupInTransaction(tx, topupId, depositAddressId, new Date());
    });
}
async function expireTopupInTransaction(tx, topupId, depositAddressId, now) {
    const topup = await tx.topupRequest.findUnique({
        where: {
            id: topupId
        }
    });
    if (!topup || topup.status === "completed" || topup.status === "expired") {
        return;
    }
    await tx.topupRequest.update({
        where: {
            id: topupId
        },
        data: {
            status: "expired"
        }
    });
    await releaseAddressInTransaction(tx, topupId, depositAddressId, now);
}
async function releaseAddressInTransaction(tx, topupId, depositAddressId, now) {
    if (!depositAddressId) {
        return;
    }
    await tx.depositAddress.updateMany({
        where: {
            id: depositAddressId,
            currentTopupRequestId: topupId
        },
        data: {
            status: "available",
            currentTopupRequestId: null,
            releasedAt: now
        }
    });
}
function depositMatchesTopup(deposit, topup, _method) {
    if (!topup.depositAddressText ||
        !topup.sourceCoin ||
        !topup.sourceNetwork) {
        return false;
    }
    if (deposit.address !== topup.depositAddressText) {
        return false;
    }
    if ((deposit.addressTag ?? "") !== (topup.depositAddressTag ?? "")) {
        return false;
    }
    if (deposit.timestampMs < topup.createdAt.getTime()) {
        return false;
    }
    if (topup.expiresAt && deposit.timestampMs > topup.expiresAt.getTime()) {
        return false;
    }
    return true;
}
function serializeTopup(topup, reused = false, method) {
    const tokenDecimals = method?.tokenDecimals ?? inferTokenDecimals(topup.sourceNetwork);
    return {
        id: topup.id,
        paymentMethodCode: topup.paymentMethodCode,
        requestedAmountVnd: topup.requestedAmountVnd,
        expectedWalletCreditVnd: topup.expectedWalletCreditVnd,
        status: topup.status,
        transactionId: topup.transactionId,
        paymentReference: topup.paymentReference,
        paymentUrl: topup.qrPayload,
        sourceCoin: topup.sourceCoin,
        sourceNetwork: topup.sourceNetwork,
        sourceAmountUsdtMicro: topup.sourceCoin && topup.sourceNetwork
            ? getExpectedAtomicAmount(topup.expectedWalletCreditVnd, tokenDecimals)
            : topup.sourceAmountUsdtMicro,
        tokenDecimals,
        depositAddress: topup.depositAddressText,
        depositAddressTag: topup.depositAddressTag,
        expiresAt: topup.expiresAt,
        createdAt: topup.createdAt,
        updatedAt: topup.updatedAt,
        completedAt: topup.completedAt,
        reused
    };
}
function addMinutes(date, minutes) {
    return new Date(date.getTime() + minutes * 60 * 1000);
}
function buildTopupReference() {
    return `TOPUP-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
}
function getExpectedAtomicAmount(requestedAmountMinor, tokenDecimals) {
    return usdMinorUnitsToTokenAtomicUnits(requestedAmountMinor, tokenDecimals);
}
function tokenAtomicUnitsToUsdMinorUnits(value, tokenDecimals) {
    if (tokenDecimals <= 3) {
        return value * 10n ** BigInt(3 - tokenDecimals);
    }
    return value / 10n ** BigInt(tokenDecimals - 3);
}
function toPrismaJsonValue(value) {
    return JSON.parse(JSON.stringify(value));
}
function toObject(value) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        return value;
    }
    return {};
}
function stringValue(value, fallback) {
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
}
function positiveNumber(value, fallback) {
    const parsed = typeof value === "number"
        ? value
        : typeof value === "string"
            ? Number(value)
            : Number.NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
function nonNegativeNumber(value, fallback) {
    const parsed = typeof value === "number"
        ? value
        : typeof value === "string"
            ? Number(value)
            : Number.NaN;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}
function inferTokenDecimals(network) {
    return network?.toUpperCase() === "BEP20" ? 18 : 6;
}
class NoAvailableDepositAddressError extends Error {
    constructor() {
        super("NO_AVAILABLE_DEPOSIT_ADDRESS");
    }
}
class TopupFlowError extends Error {
    code;
    httpStatus;
    constructor(code, httpStatus, message) {
        super(message ?? code);
        this.code = code;
        this.httpStatus = httpStatus;
    }
}
function isRateLimitError(error) {
    return error instanceof Error && error.message.includes("RATE_LIMIT_EXCEEDED");
}
//# sourceMappingURL=topups.js.map