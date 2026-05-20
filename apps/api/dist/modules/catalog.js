import { prisma } from "@bot-tele/db";
import { asBigInt } from "../lib/parsers.js";
export async function registerCatalogModule(app) {
    app.get("/api/bot/catalog", async (request) => {
        const language = (request.query.language ?? "vi");
        return getVisibleCatalog(language);
    });
    app.get("/api/bot/products/:productId/plans", async (request, reply) => {
        const params = request.params;
        const language = (request.query.language ?? "vi");
        const result = await getVisibleProductPlans(asBigInt(params.productId), language);
        if (!result) {
            return reply.code(404).send({ code: "PRODUCT_NOT_FOUND" });
        }
        return result;
    });
    app.get("/api/bot/plans/:planId", async (request, reply) => {
        const params = request.params;
        const language = (request.query.language ?? "vi");
        const plan = await getVisiblePlanDetail(asBigInt(params.planId), language);
        if (!plan) {
            return reply.code(404).send({ code: "PLAN_NOT_FOUND" });
        }
        return plan;
    });
}
export async function getVisibleCatalog(language) {
    const [products, standalonePlans] = await Promise.all([
        prisma.product.findMany({
            where: { isVisible: true },
            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
            include: {
                translations: true,
                plans: {
                    where: { isVisible: true },
                    select: { id: true }
                }
            }
        }),
        prisma.plan.findMany({
            where: {
                isVisible: true,
                productId: null
            },
            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
            include: {
                translations: true,
                _count: {
                    select: {
                        stockItems: {
                            where: { status: "available" }
                        }
                    }
                }
            }
        })
    ]);
    return {
        products: products.map((product) => ({
            id: product.id,
            slug: product.slug,
            iconUrl: product.iconUrl,
            name: pickTranslation(product.translations, language)?.name ?? product.slug,
            description: htmlToText(pickTranslation(product.translations, language)?.descriptionHtml ?? ""),
            plansCount: product.plans.length
        })),
        standalonePlans: standalonePlans.map((plan) => ({
            id: plan.id,
            slug: plan.slug,
            iconUrl: plan.iconUrl,
            name: pickTranslation(plan.translations, language)?.name ?? plan.slug,
            description: htmlToText(pickTranslation(plan.translations, language)?.descriptionHtml ?? ""),
            defaultPriceVnd: plan.defaultPriceVnd,
            deliveryType: plan.deliveryType,
            availableStock: plan._count.stockItems
        }))
    };
}
export async function getVisibleProductPlans(productId, language) {
    const product = await prisma.product.findUnique({
        where: { id: productId },
        include: {
            translations: true
        }
    });
    if (!product) {
        return null;
    }
    const plans = await prisma.plan.findMany({
        where: {
            productId,
            isVisible: true
        },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        include: {
            translations: true,
            quantityPrices: {
                orderBy: { minQuantity: "asc" }
            },
            _count: {
                select: {
                    stockItems: {
                        where: { status: "available" }
                    }
                }
            }
        }
    });
    return {
        product: {
            id: product.id,
            slug: product.slug,
            iconUrl: product.iconUrl,
            name: pickTranslation(product.translations, language)?.name ?? product.slug,
            description: htmlToText(pickTranslation(product.translations, language)?.descriptionHtml ?? "")
        },
        plans: plans.map((plan) => ({
            id: plan.id,
            slug: plan.slug,
            iconUrl: plan.iconUrl,
            name: pickTranslation(plan.translations, language)?.name ?? plan.slug,
            description: htmlToText(pickTranslation(plan.translations, language)?.descriptionHtml ?? ""),
            defaultPriceVnd: plan.defaultPriceVnd,
            defaultPriceUsdtMicro: plan.defaultPriceUsdtMicro,
            deliveryType: plan.deliveryType,
            availableStock: plan._count.stockItems,
            quantityPrices: plan.quantityPrices
        }))
    };
}
export async function getVisiblePlanDetail(planId, language) {
    const plan = await prisma.plan.findUnique({
        where: {
            id: planId
        },
        include: {
            product: {
                include: {
                    translations: true
                }
            },
            translations: true,
            quantityPrices: {
                orderBy: { minQuantity: "asc" }
            },
            _count: {
                select: {
                    stockItems: {
                        where: { status: "available" }
                    }
                }
            }
        }
    });
    if (!plan) {
        return null;
    }
    return {
        id: plan.id,
        productId: plan.productId,
        productName: plan.product
            ? pickTranslation(plan.product.translations, language)?.name ?? plan.product.slug
            : null,
        slug: plan.slug,
        iconUrl: plan.iconUrl,
        name: pickTranslation(plan.translations, language)?.name ?? plan.slug,
        description: htmlToText(pickTranslation(plan.translations, language)?.descriptionHtml ?? ""),
        defaultPriceVnd: plan.defaultPriceVnd,
        defaultPriceUsdtMicro: plan.defaultPriceUsdtMicro,
        deliveryType: plan.deliveryType,
        quantityPrices: plan.quantityPrices,
        availableStock: plan._count.stockItems
    };
}
function pickTranslation(translations, languageCode) {
    return (translations.find((item) => item.languageCode === languageCode) ??
        translations.find((item) => item.languageCode === "vi") ??
        translations[0]);
}
function htmlToText(value) {
    return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
//# sourceMappingURL=catalog.js.map