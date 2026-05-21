import { Prisma, prisma } from "@bot-tele/db";
import { MoneyInputError } from "@bot-tele/shared";
import { asBigInt, asNumber } from "../lib/parsers.js";
export async function registerOrdersModule(app) {
    app.post("/api/bot/orders", async (request, reply) => {
        const body = request.body;
        if (!body?.telegramUserId || !body?.planId) {
            return reply.code(400).send({ code: "INVALID_ORDER_REQUEST" });
        }
        const user = await prisma.user.findUnique({
            where: {
                telegramUserId: asBigInt(body.telegramUserId)
            }
        });
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        return createOrderResponse(reply, user.id, {
            planId: body.planId,
            quantity: body.quantity,
            couponCode: body.couponCode
        });
    });
    app.get("/api/bot/orders", async (request, reply) => {
        const query = request.query;
        if (!query.telegramUserId) {
            return reply.code(400).send({ code: "MISSING_TELEGRAM_USER_ID" });
        }
        const user = await prisma.user.findUnique({
            where: {
                telegramUserId: asBigInt(query.telegramUserId)
            }
        });
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        return listOrdersForUser(user.id);
    });
    app.get("/api/bot/orders/:orderId", async (request, reply) => {
        const params = request.params;
        const query = request.query;
        if (!query.telegramUserId) {
            return reply.code(400).send({ code: "MISSING_TELEGRAM_USER_ID" });
        }
        const user = await prisma.user.findUnique({
            where: {
                telegramUserId: asBigInt(query.telegramUserId)
            }
        });
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        const order = await getOrderForUser(user.id, params.orderId);
        if (!order) {
            return reply.code(404).send({ code: "ORDER_NOT_FOUND" });
        }
        return order;
    });
    app.post("/api/bot/orders/:orderId/resend-delivery", async (request, reply) => {
        const params = request.params;
        const body = request.body;
        if (!body.telegramUserId) {
            return reply.code(400).send({ code: "MISSING_TELEGRAM_USER_ID" });
        }
        const user = await prisma.user.findUnique({
            where: {
                telegramUserId: asBigInt(body.telegramUserId)
            }
        });
        if (!user) {
            return reply.code(404).send({ code: "USER_NOT_FOUND" });
        }
        const order = await prisma.order.findFirst({
            where: {
                publicId: params.orderId,
                userId: user.id
            },
            include: {
                delivery: true
            }
        });
        if (!order || !order.delivery?.deliveredPayload) {
            return reply.code(404).send({ code: "DELIVERY_NOT_FOUND" });
        }
        await prisma.orderDelivery.update({
            where: { orderId: order.id },
            data: {
                resendCount: {
                    increment: 1
                }
            }
        });
        return {
            ok: true,
            deliveredPayload: order.delivery.deliveredPayload
        };
    });
    app.get("/api/admin/orders", async (request) => {
        const query = request.query;
        const q = query.q?.trim();
        const where = q
            ? {
                OR: [
                    {
                        publicId: {
                            contains: q,
                            mode: "insensitive"
                        }
                    },
                    {
                        user: {
                            is: {
                                username: {
                                    contains: q,
                                    mode: "insensitive"
                                }
                            }
                        }
                    },
                    {
                        user: {
                            is: {
                                loginName: {
                                    contains: q,
                                    mode: "insensitive"
                                }
                            }
                        }
                    },
                    {
                        delivery: {
                            is: {
                                deliveredPayload: {
                                    contains: q,
                                    mode: "insensitive"
                                }
                            }
                        }
                    },
                    ...(/^\d+$/.test(q)
                        ? [
                            {
                                user: {
                                    is: {
                                        telegramUserId: BigInt(q)
                                    }
                                }
                            }
                        ]
                        : [])
                ]
            }
            : undefined;
        const orders = await prisma.order.findMany({
            where,
            orderBy: { createdAt: "desc" },
            take: 100,
            include: {
                user: true,
                plan: {
                    include: {
                        translations: true
                    }
                },
                delivery: true
            }
        });
        return orders.map((order) => ({
            id: order.publicId,
            status: order.status,
            totalVnd: order.totalVnd,
            quantity: order.quantity,
            loginName: order.user.loginName,
            username: order.user.username ?? order.user.loginName,
            telegramUserId: order.user.telegramUserId,
            planName: pickPlanName(order.plan.translations, order.plan.slug),
            createdAt: order.createdAt,
            deliveredPreview: order.delivery?.deliveredPayload?.slice(0, 160) ?? null
        }));
    });
    app.get("/api/admin/orders/:orderId", async (request, reply) => {
        const params = request.params;
        const order = await prisma.order.findUnique({
            where: {
                publicId: params.orderId
            },
            include: {
                user: true,
                plan: {
                    include: {
                        translations: true
                    }
                },
                delivery: true
            }
        });
        if (!order) {
            return reply.code(404).send({ code: "ORDER_NOT_FOUND" });
        }
        return {
            id: order.publicId,
            status: order.status,
            totalVnd: order.totalVnd,
            quantity: order.quantity,
            loginName: order.user.loginName,
            username: order.user.username ?? order.user.loginName,
            telegramUserId: order.user.telegramUserId,
            planName: pickPlanName(order.plan.translations, order.plan.slug),
            createdAt: order.createdAt,
            deliveredPayload: order.delivery?.deliveredPayload ?? null
        };
    });
    app.get("/api/admin/order-history", async () => {
        const orders = await prisma.order.findMany({
            orderBy: { updatedAt: "desc" },
            take: 100,
            include: {
                user: true,
                plan: {
                    include: {
                        translations: true
                    }
                }
            }
        });
        return orders.map((order) => ({
            orderId: order.id,
            status: order.status,
            updatedAt: order.updatedAt,
            username: order.user.username ?? order.user.loginName,
            planName: pickPlanName(order.plan.translations, order.plan.slug)
        }));
    });
}
async function createOrderResponse(reply, userId, body) {
    try {
        const result = await createOrderForUser(userId, body);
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
        if (error instanceof MoneyInputError) {
            return reply.code(400).send({
                code: error.code
            });
        }
        throw error;
    }
}
export async function createOrderForUser(userId, body) {
    const planId = asBigInt(body.planId ?? 0);
    const quantity = parseOrderQuantity(body.quantity);
    return prisma.$transaction(async (tx) => {
        const [user, wallet, plan] = await Promise.all([
            tx.user.findUnique({
                where: {
                    id: userId
                }
            }),
            tx.userWallet.upsert({
                where: { userId },
                create: { userId },
                update: {}
            }),
            tx.plan.findUnique({
                where: { id: planId },
                include: {
                    translations: true,
                    quantityPrices: {
                        orderBy: { minQuantity: "desc" }
                    }
                }
            })
        ]);
        if (!user) {
            throw new OrderFlowError("USER_NOT_FOUND", 404);
        }
        if (!plan || !plan.isVisible) {
            throw new OrderFlowError("PLAN_NOT_AVAILABLE", 404);
        }
        if (user.isOrderBlocked) {
            throw new OrderFlowError("USER_BLOCKED", 403);
        }
        const unitPriceVnd = findUnitPriceVnd(plan.defaultPriceVnd, plan.quantityPrices, quantity);
        const subtotalVnd = unitPriceVnd * BigInt(quantity);
        let couponId = null;
        let discountVnd = 0n;
        if (body.couponCode?.trim()) {
            const coupon = await tx.coupon.findUnique({
                where: {
                    code: body.couponCode.trim()
                }
            });
            if (!coupon || !coupon.isActive) {
                throw new OrderFlowError("INVALID_COUPON", 400);
            }
            const now = new Date();
            if ((coupon.validFrom && coupon.validFrom > now) ||
                (coupon.validUntil && coupon.validUntil < now)) {
                throw new OrderFlowError("INVALID_COUPON", 400);
            }
            if (coupon.minOrderVnd && subtotalVnd < coupon.minOrderVnd) {
                throw new OrderFlowError("COUPON_MIN_ORDER_NOT_MET", 400);
            }
            if (coupon.audience === "whitelist") {
                const allowed = await tx.couponWhitelistUser.findUnique({
                    where: {
                        couponId_userId: {
                            couponId: coupon.id,
                            userId
                        }
                    }
                });
                if (!allowed) {
                    throw new OrderFlowError("COUPON_NOT_ALLOWED_FOR_USER", 403);
                }
            }
            if (coupon.maxCompletedOrders !== null && coupon.maxCompletedOrders !== undefined) {
                const redemptionCount = await tx.couponRedemption.count({
                    where: {
                        couponId: coupon.id
                    }
                });
                if (redemptionCount >= coupon.maxCompletedOrders) {
                    throw new OrderFlowError("COUPON_LIMIT_REACHED", 400);
                }
            }
            if (coupon.maxCompletedOrdersPerUser !== null &&
                coupon.maxCompletedOrdersPerUser !== undefined) {
                const redemptionCount = await tx.couponRedemption.count({
                    where: {
                        couponId: coupon.id,
                        userId
                    }
                });
                if (redemptionCount >= coupon.maxCompletedOrdersPerUser) {
                    throw new OrderFlowError("COUPON_USER_LIMIT_REACHED", 400);
                }
            }
            discountVnd =
                coupon.discountType === "percent"
                    ? (subtotalVnd * coupon.discountValue) / 100n
                    : coupon.discountValue;
            if (coupon.maxDiscountVnd && discountVnd > coupon.maxDiscountVnd) {
                discountVnd = coupon.maxDiscountVnd;
            }
            if (discountVnd > subtotalVnd) {
                discountVnd = subtotalVnd;
            }
            couponId = coupon.id;
        }
        const totalVnd = subtotalVnd - discountVnd;
        if (wallet.balanceVnd < totalVnd) {
            throw new OrderFlowError("INSUFFICIENT_BALANCE", 400);
        }
        let stockRows = [];
        let deliveredPayload = "Support order created. Please contact support.";
        if (plan.deliveryType !== "support") {
            stockRows = await tx.$queryRaw(Prisma.sql `
        SELECT id, secret_value
        FROM stock_items
        WHERE plan_id = ${planId}
          AND status = 'available'
        ORDER BY id
        FOR UPDATE SKIP LOCKED
        LIMIT ${quantity}
      `);
            if (stockRows.length < quantity) {
                throw new OrderFlowError("OUT_OF_STOCK", 400);
            }
            deliveredPayload = stockRows.map((row) => row.secret_value).join("\n");
        }
        const balanceBefore = wallet.balanceVnd;
        const balanceAfter = balanceBefore - totalVnd;
        const order = await tx.order.create({
            data: {
                userId,
                planId: plan.id,
                quantity,
                unitPriceVnd,
                subtotalVnd,
                discountVnd,
                totalVnd,
                couponId,
                status: "completed",
                paymentMethod: "wallet"
            }
        });
        await tx.userWallet.update({
            where: { userId },
            data: {
                balanceVnd: balanceAfter
            }
        });
        await tx.balanceLedger.create({
            data: {
                userId,
                ledgerType: "purchase_debit",
                currencyCode: "USD",
                amount: -totalVnd,
                balanceBefore,
                balanceAfter,
                referenceType: "order",
                referenceId: order.id
            }
        });
        if (couponId) {
            await tx.couponRedemption.create({
                data: {
                    couponId,
                    userId,
                    orderId: order.id,
                    discountVnd
                }
            });
        }
        if (stockRows.length > 0) {
            await tx.stockItem.updateMany({
                where: {
                    id: {
                        in: stockRows.map((row) => row.id)
                    }
                },
                data: {
                    status: "sold",
                    reservedByOrderId: order.id,
                    soldAt: new Date()
                }
            });
        }
        await tx.orderDelivery.create({
            data: {
                orderId: order.id,
                deliveredPayload,
                deliveredStockItemIds: stockRows.map((row) => row.id),
                deliveredAt: new Date()
            }
        });
        return {
            orderId: order.publicId,
            deliveredPayload,
            balanceAfter,
            planName: pickPlanName(plan.translations, plan.slug),
            totalVnd
        };
    });
}
export async function listOrdersForUser(userId, q) {
    const normalizedQuery = q?.trim();
    const where = normalizedQuery
        ? {
            userId,
            OR: [
                {
                    publicId: {
                        contains: normalizedQuery,
                        mode: "insensitive"
                    }
                },
                {
                    delivery: {
                        is: {
                            deliveredPayload: {
                                contains: normalizedQuery,
                                mode: "insensitive"
                            }
                        }
                    }
                }
            ]
        }
        : {
            userId
        };
    const orders = await prisma.order.findMany({
        where,
        include: {
            plan: {
                include: {
                    translations: true
                }
            },
            delivery: true
        },
        orderBy: { createdAt: "desc" },
        take: 20
    });
    return orders.map((order) => ({
        id: order.publicId,
        status: order.status,
        totalVnd: order.totalVnd,
        quantity: order.quantity,
        planName: pickPlanName(order.plan.translations, order.plan.slug),
        createdAt: order.createdAt,
        hasDelivery: Boolean(order.delivery?.deliveredPayload)
    }));
}
export async function getOrderForUser(userId, orderId) {
    const order = await prisma.order.findFirst({
        where: {
            publicId: orderId,
            userId
        },
        include: {
            plan: {
                include: {
                    translations: true
                }
            },
            delivery: true
        }
    });
    if (!order) {
        return null;
    }
    return {
        id: order.publicId,
        status: order.status,
        totalVnd: order.totalVnd,
        quantity: order.quantity,
        planName: pickPlanName(order.plan.translations, order.plan.slug),
        createdAt: order.createdAt,
        deliveredPayload: order.delivery?.deliveredPayload ?? null
    };
}
function findUnitPriceVnd(defaultPriceVnd, quantityPrices, quantity) {
    const match = quantityPrices.find((item) => quantity >= item.minQuantity);
    return match?.unitPriceVnd ?? defaultPriceVnd;
}
function pickPlanName(translations, fallback) {
    return (translations.find((item) => item.languageCode === "vi")?.name ??
        translations.find((item) => item.languageCode === "en")?.name ??
        fallback);
}
function parseOrderQuantity(value) {
    const quantity = asNumber(value, 1);
    if (!Number.isInteger(quantity) || quantity < 1) {
        throw new MoneyInputError("INVALID_ORDER_QUANTITY", "Quantity must be a whole number.");
    }
    return quantity;
}
export class OrderFlowError extends Error {
    code;
    httpStatus;
    constructor(code, httpStatus) {
        super(code);
        this.code = code;
        this.httpStatus = httpStatus;
    }
}
//# sourceMappingURL=orders.js.map