import { Prisma, prisma } from "@bot-tele/db";
import {
  MoneyInputError,
  ensureNonNegativeMinorUnits,
  parseUsdInputToMinorUnits,
  usdMinorUnitsToUsdtMicro
} from "@bot-tele/shared";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { loadConfig } from "../config.js";
import { getDefaultPaymentMethods, getEffectivePaymentMethods } from "../lib/payment-methods.js";
import { asBigInt, asNumber, asOptionalBigInt, splitStockLines } from "../lib/parsers.js";

type LanguageCode = "vi" | "en";
const PLAN_ICON_UPLOAD_DIR = resolve(process.cwd(), "uploads", "plan-icons");
const PLAN_ICON_PUBLIC_PATH = "/uploads/plan-icons";
const MAX_PLAN_ICON_BYTES = 2 * 1024 * 1024;
const PLAN_ICON_MIME_TYPES = new Map<string, string>([
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/webp", ".webp"]
]);

export async function registerAdminModule(app: FastifyInstance) {
  app.get("/uploads/plan-icons/:filename", async (request, reply) => {
    const params = request.params as { filename: string };
    const filename = basename(params.filename);

    if (!filename || filename !== params.filename) {
      return reply.code(400).send({ code: "INVALID_FILE_NAME" });
    }

    try {
      const filePath = resolve(PLAN_ICON_UPLOAD_DIR, filename);
      const content = await readFile(filePath);

      reply.header("cache-control", "public, max-age=31536000, immutable");
      reply.type(getImageContentType(filename));
      return reply.send(content);
    } catch {
      return reply.code(404).send({ code: "PLAN_ICON_NOT_FOUND" });
    }
  });

  app.get("/api/admin/dashboard/summary", async () => {
    const [productsCount, plansCount, usersCount, ordersCount, availableStockCount, soldStockCount] =
      await Promise.all([
        prisma.product.count(),
        prisma.plan.count(),
        prisma.user.count(),
        prisma.order.count(),
        prisma.stockItem.count({ where: { status: "available" } }),
        prisma.stockItem.count({ where: { status: "sold" } })
      ]);

    const recentOrders = await prisma.order.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        user: true,
        plan: {
          include: {
            translations: true
          }
        }
      }
    });

    const recentUsers = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        wallet: true
      }
    });

    return {
      totals: {
        productsCount,
        plansCount,
        usersCount,
        ordersCount,
        availableStockCount,
        soldStockCount
      },
      recentOrders: recentOrders.map((order) => ({
        id: order.publicId,
        userId: order.userId,
        username: order.user.username ?? order.user.loginName,
        planName: pickTranslation(order.plan.translations, "vi")?.name ?? order.plan.slug,
        totalVnd: order.totalVnd,
        status: order.status,
        createdAt: order.createdAt
      })),
      recentUsers: recentUsers.map((user) => ({
        id: user.id,
        telegramUserId: user.telegramUserId,
        username: user.username ?? user.loginName,
        balanceVnd: user.wallet?.balanceVnd ?? 0n,
        createdAt: user.createdAt
      }))
    };
  });

  app.get("/api/admin/products", async (request) => {
    const language = ((request.query as { language?: LanguageCode }).language ?? "vi") as LanguageCode;
    const products = await prisma.product.findMany({
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      include: {
        translations: true,
        _count: {
          select: {
            plans: true
          }
        }
      }
    });

    return products.map((product) => ({
      id: product.id,
      slug: product.slug,
      iconUrl: product.iconUrl,
      isVisible: product.isVisible,
      sortOrder: product.sortOrder,
      name: pickTranslation(product.translations, language)?.name ?? product.slug,
      descriptionHtml: pickTranslation(product.translations, language)?.descriptionHtml ?? "",
      plansCount: product._count.plans
    }));
  });

  app.post("/api/admin/products", async (request, reply) => {
    const body = request.body as {
      slug?: string;
      iconUrl?: string | null;
      name?: string;
      descriptionHtml?: string;
      isVisible?: boolean;
      sortOrder?: number;
    };

    if (!body?.name?.trim()) {
      return reply.code(400).send({ code: "INVALID_PRODUCT_NAME" });
    }

    const slug = (body.slug?.trim() || slugify(body.name)).toLowerCase();

    const product = await prisma.product.create({
      data: {
        slug,
        iconUrl: body.iconUrl?.trim() || null,
        isVisible: body.isVisible ?? true,
        sortOrder: asNumber(body.sortOrder, 0),
        translations: {
          create: [
            {
              languageCode: "vi",
              name: body.name.trim(),
              descriptionHtml: body.descriptionHtml?.trim() || null
            },
            {
              languageCode: "en",
              name: body.name.trim(),
              descriptionHtml: body.descriptionHtml?.trim() || null
            }
          ]
        }
      },
      include: {
        translations: true
      }
    });

    return product;
  });

  app.patch("/api/admin/products/:id", async (request, reply) => {
    const params = request.params as { id: string };
    const body = request.body as {
      slug?: string;
      iconUrl?: string | null;
      name?: string;
      descriptionHtml?: string;
      isVisible?: boolean;
      sortOrder?: number;
      language?: LanguageCode;
    };
    const productId = asBigInt(params.id);
    const language = body.language ?? "vi";

    await prisma.product.update({
      where: { id: productId },
      data: {
        slug: body.slug?.trim(),
        iconUrl: body.iconUrl === undefined ? undefined : body.iconUrl?.trim() || null,
        isVisible: body.isVisible,
        sortOrder: body.sortOrder === undefined ? undefined : asNumber(body.sortOrder, 0)
      }
    });

    if (body.name || body.descriptionHtml !== undefined) {
      await prisma.productTranslation.upsert({
        where: {
          productId_languageCode: {
            productId,
            languageCode: language
          }
        },
        create: {
          productId,
          languageCode: language,
          name: body.name?.trim() || "Unnamed product",
          descriptionHtml: body.descriptionHtml?.trim() || null
        },
        update: {
          name: body.name?.trim(),
          descriptionHtml: body.descriptionHtml?.trim() || null
        }
      });
    }

    return { ok: true };
  });

  app.delete("/api/admin/products/:id", async (request) => {
    const params = request.params as { id: string };
    await prisma.product.delete({
      where: {
        id: asBigInt(params.id)
      }
    });

    return { ok: true };
  });

  app.get("/api/admin/plans", async (request) => {
    const query = request.query as {
      language?: LanguageCode;
      productId?: string;
      standaloneOnly?: string;
    };
    const language = (query.language ?? "vi") as LanguageCode;
    const where = {
      ...(query.productId ? { productId: asBigInt(query.productId) } : {}),
      ...(query.standaloneOnly === "true" ? { productId: null } : {})
    };

    const plans = await prisma.plan.findMany({
      where,
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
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
            stockItems: true
          }
        }
      }
    });

    return plans.map((plan) => ({
      id: plan.id,
      productId: plan.productId,
      productName: plan.product
        ? pickTranslation(plan.product.translations, language)?.name ?? plan.product.slug
        : null,
      slug: plan.slug,
      iconUrl: plan.iconUrl,
      name: pickTranslation(plan.translations, language)?.name ?? plan.slug,
      descriptionHtml: pickTranslation(plan.translations, language)?.descriptionHtml ?? "",
      defaultPriceVnd: plan.defaultPriceVnd,
      defaultPriceUsdtMicro: plan.defaultPriceUsdtMicro,
      deliveryType: plan.deliveryType,
      isVisible: plan.isVisible,
      sortOrder: plan.sortOrder,
      quantityPrices: plan.quantityPrices,
      stockCount: plan._count.stockItems
    }));
  });

  app.post("/api/admin/plans", async (request, reply) => {
    const body = request.body as {
      productId?: string | number | null;
      slug?: string;
      iconUrl?: string | null;
      name?: string;
      descriptionHtml?: string;
      defaultPriceUsd?: string | number;
      defaultPriceVnd?: string | number;
      defaultPriceUsdtMicro?: string | number | null;
      deliveryType?: "code" | "account" | "support";
      isVisible?: boolean;
      sortOrder?: number;
      quantityPrices?: Array<{
        minQuantity: number;
        unitPriceUsd?: string | number;
        unitPriceVnd: string | number;
        unitPriceUsdtMicro?: string | number | null;
      }>;
    };

    if (!body?.name?.trim()) {
      return reply.code(400).send({ code: "INVALID_PLAN_NAME" });
    }

    if (!body.deliveryType) {
      return reply.code(400).send({ code: "INVALID_DELIVERY_TYPE" });
    }

    const slug = (body.slug?.trim() || slugify(body.name)).toLowerCase();
    let defaultPriceMinor: bigint;
    let quantityPrices:
      | Array<{
          minQuantity: number;
          unitPriceVnd: bigint;
          unitPriceUsdtMicro: bigint | null;
        }>
      | undefined;

    try {
      defaultPriceMinor = parseNonNegativeUsdMinorUnits(
        body.defaultPriceUsd ?? body.defaultPriceVnd ?? "0",
        "INVALID_PLAN_PRICE"
      );
      quantityPrices = body.quantityPrices?.map((item) => {
        const unitPriceMinor = parseNonNegativeUsdMinorUnits(
          item.unitPriceUsd ?? item.unitPriceVnd,
          "INVALID_PLAN_PRICE"
        );

        return {
          minQuantity: item.minQuantity,
          unitPriceVnd: unitPriceMinor,
          unitPriceUsdtMicro:
            item.unitPriceUsdtMicro === undefined || item.unitPriceUsdtMicro === null
              ? usdMinorUnitsToUsdtMicro(unitPriceMinor)
              : asOptionalBigInt(item.unitPriceUsdtMicro) ?? null
        };
      });
    } catch (error) {
      if (error instanceof MoneyInputError) {
        return reply.code(400).send({ code: error.code });
      }

      throw error;
    }

    const plan = await prisma.plan.create({
      data: {
        productId: asOptionalBigInt(body.productId ?? undefined),
        slug,
        iconUrl: body.iconUrl?.trim() || null,
        defaultPriceVnd: defaultPriceMinor,
        defaultPriceUsdtMicro:
          body.defaultPriceUsdtMicro === undefined || body.defaultPriceUsdtMicro === null
            ? usdMinorUnitsToUsdtMicro(defaultPriceMinor)
            : asOptionalBigInt(body.defaultPriceUsdtMicro ?? undefined),
        deliveryType: body.deliveryType,
        isVisible: body.isVisible ?? true,
        sortOrder: asNumber(body.sortOrder, 0),
        translations: {
          create: [
            {
              languageCode: "vi",
              name: body.name.trim(),
              descriptionHtml: body.descriptionHtml?.trim() || null
            },
            {
              languageCode: "en",
              name: body.name.trim(),
              descriptionHtml: body.descriptionHtml?.trim() || null
            }
          ]
        },
        quantityPrices: {
          create: quantityPrices ?? []
        }
      },
      include: {
        translations: true,
        quantityPrices: true
      }
    });

    return plan;
  });

  app.post("/api/admin/uploads/plan-icon", async (request, reply) => {
    const body = request.body as {
      filename?: string;
      contentType?: string;
      dataBase64?: string;
    };

    const contentType = body.contentType?.trim().toLowerCase() ?? "";
    const fileExtension = PLAN_ICON_MIME_TYPES.get(contentType);

    if (!fileExtension) {
      return reply.code(400).send({ code: "INVALID_PLAN_ICON_TYPE" });
    }

    if (!body.dataBase64?.trim()) {
      return reply.code(400).send({ code: "EMPTY_PLAN_ICON_UPLOAD" });
    }

    let binary: Buffer;

    try {
      binary = Buffer.from(body.dataBase64, "base64");
    } catch {
      return reply.code(400).send({ code: "INVALID_PLAN_ICON_DATA" });
    }

    if (binary.length === 0) {
      return reply.code(400).send({ code: "EMPTY_PLAN_ICON_UPLOAD" });
    }

    if (binary.length > MAX_PLAN_ICON_BYTES) {
      return reply.code(400).send({ code: "PLAN_ICON_TOO_LARGE" });
    }

    await mkdir(PLAN_ICON_UPLOAD_DIR, { recursive: true });

    const filename = `${randomUUID()}${normalizeUploadExtension(body.filename, fileExtension)}`;
    await writeFile(resolve(PLAN_ICON_UPLOAD_DIR, filename), binary);

    return {
      ok: true,
      filename,
      iconUrl: `${getRequestOrigin(request)}${PLAN_ICON_PUBLIC_PATH}/${filename}`
    };
  });

  app.patch("/api/admin/plans/:id", async (request, reply) => {
    const params = request.params as { id: string };
    const body = request.body as {
      productId?: string | number | null;
      slug?: string;
      iconUrl?: string | null;
      name?: string;
      descriptionHtml?: string;
      defaultPriceUsd?: string | number;
      defaultPriceVnd?: string | number;
      defaultPriceUsdtMicro?: string | number | null;
      deliveryType?: "code" | "account" | "support";
      isVisible?: boolean;
      sortOrder?: number;
      language?: LanguageCode;
      quantityPrices?: Array<{
        minQuantity: number;
        unitPriceUsd?: string | number;
        unitPriceVnd: string | number;
        unitPriceUsdtMicro?: string | number | null;
      }>;
    };
    const planId = asBigInt(params.id);
    const language = body.language ?? "vi";
    const hasDefaultPriceInput = body.defaultPriceUsd !== undefined || body.defaultPriceVnd !== undefined;
    let defaultPriceMinor: bigint | undefined;
    let quantityPrices:
      | Array<{
          planId: bigint;
          minQuantity: number;
          unitPriceVnd: bigint;
          unitPriceUsdtMicro: bigint | null;
        }>
      | undefined;

    try {
      defaultPriceMinor = hasDefaultPriceInput
        ? parseNonNegativeUsdMinorUnits(
            body.defaultPriceUsd ?? body.defaultPriceVnd ?? "0",
            "INVALID_PLAN_PRICE"
          )
        : undefined;
      quantityPrices = body.quantityPrices?.map((item) => {
        const unitPriceMinor = parseNonNegativeUsdMinorUnits(
          item.unitPriceUsd ?? item.unitPriceVnd,
          "INVALID_PLAN_PRICE"
        );

        return {
          planId,
          minQuantity: item.minQuantity,
          unitPriceVnd: unitPriceMinor,
          unitPriceUsdtMicro:
            item.unitPriceUsdtMicro === undefined || item.unitPriceUsdtMicro === null
              ? usdMinorUnitsToUsdtMicro(unitPriceMinor)
              : asOptionalBigInt(item.unitPriceUsdtMicro ?? undefined) ?? null
        };
      });
    } catch (error) {
      if (error instanceof MoneyInputError) {
        return reply.code(400).send({ code: error.code });
      }

      throw error;
    }

    await prisma.$transaction(async (tx) => {
      await tx.plan.update({
        where: { id: planId },
        data: {
          productId:
            body.productId === undefined ? undefined : asOptionalBigInt(body.productId ?? null) ?? null,
          slug: body.slug?.trim(),
          iconUrl: body.iconUrl === undefined ? undefined : body.iconUrl?.trim() || null,
          defaultPriceVnd: defaultPriceMinor,
          defaultPriceUsdtMicro:
            body.defaultPriceUsdtMicro === undefined
              ? defaultPriceMinor === undefined
                ? undefined
                : usdMinorUnitsToUsdtMicro(defaultPriceMinor)
              : asOptionalBigInt(body.defaultPriceUsdtMicro ?? null) ?? null,
          deliveryType: body.deliveryType,
          isVisible: body.isVisible,
          sortOrder: body.sortOrder === undefined ? undefined : asNumber(body.sortOrder, 0)
        }
      });

      if (body.name || body.descriptionHtml !== undefined) {
        await tx.planTranslation.upsert({
          where: {
            planId_languageCode: {
              planId,
              languageCode: language
            }
          },
          create: {
            planId,
            languageCode: language,
            name: body.name?.trim() || "Unnamed plan",
            descriptionHtml: body.descriptionHtml?.trim() || null
          },
          update: {
            name: body.name?.trim(),
            descriptionHtml: body.descriptionHtml?.trim() || null
          }
        });
      }

      if (body.quantityPrices) {
        await tx.quantityPrice.deleteMany({
          where: {
            planId
          }
        });

        if (quantityPrices && quantityPrices.length > 0) {
          await tx.quantityPrice.createMany({
            data: quantityPrices
          });
        }
      }
    });

    return { ok: true };
  });

  app.delete("/api/admin/plans/:id", async (request) => {
    const params = request.params as { id: string };
    await prisma.plan.delete({
      where: {
        id: asBigInt(params.id)
      }
    });

    return { ok: true };
  });

  app.get("/api/admin/plans/:planId/stock", async (request) => {
    const params = request.params as { planId: string };
    const planId = asBigInt(params.planId);

    const counts = await prisma.stockItem.groupBy({
      by: ["status"],
      where: { planId },
      _count: {
        _all: true
      }
    });

    return {
      counts
    };
  });

  app.get("/api/admin/plans/:planId/stock/export", async (request, reply) => {
    const params = request.params as { planId: string };
    const query = request.query as { scope?: string };
    const planId = asBigInt(params.planId);
    const scope = query.scope === "sold" ? "sold" : "unsold";
    const plan = await prisma.plan.findUnique({
      where: {
        id: planId
      },
      include: {
        translations: true
      }
    });

    if (!plan) {
      return reply.code(404).send({ code: "PLAN_NOT_FOUND" });
    }

    const stockItems = await prisma.stockItem.findMany({
      where: {
        planId,
        ...(scope === "sold"
          ? { status: "sold" }
          : {
              status: {
                not: "sold"
              }
            })
      },
      orderBy: [{ id: "asc" }],
      select: {
        secretValue: true
      }
    });

    return {
      ok: true,
      planId,
      scope,
      planName: pickTranslation(plan.translations, "vi")?.name ?? plan.slug,
      exportedCount: stockItems.length,
      itemsText: stockItems.map((item) => item.secretValue).join("\n")
    };
  });

  app.post("/api/admin/plans/:planId/stock/import", async (request, reply) => {
    const params = request.params as { planId: string };
    const planId = asBigInt(params.planId);
    const body = request.body as StockImportBody;

    return importStockItems(planId, body, reply);
  });

  app.post("/api/admin/plans/:planId/stock/delete", async (request, reply) => {
    const params = request.params as { planId: string };
    const planId = asBigInt(params.planId);
    const body = request.body as StockImportBody;
    const planExists = await prisma.plan.findUnique({
      where: {
        id: planId
      },
      select: {
        id: true
      }
    });

    if (!planExists) {
      return reply.code(404).send({ code: "PLAN_NOT_FOUND" });
    }

    const parsedItems = [...new Set(collectStockItems(body))];

    if (parsedItems.length === 0) {
      return reply.code(400).send({ code: "EMPTY_STOCK_DELETE" });
    }

    const matchingItems = await prisma.stockItem.findMany({
      where: {
        planId,
        secretValue: {
          in: parsedItems
        }
      },
      select: {
        secretValue: true,
        status: true
      }
    });

    const matchedValues = new Set(matchingItems.map((item) => item.secretValue));
    const protectedRows = matchingItems.filter(
      (item) => item.status === "reserved" || item.status === "sold"
    ).length;

    const deleted = await prisma.stockItem.deleteMany({
      where: {
        planId,
        secretValue: {
          in: parsedItems
        },
        status: {
          in: ["available", "disabled"]
        }
      }
    });

    return {
      ok: true,
      planId,
      requestedCount: parsedItems.length,
      matchedValueCount: matchedValues.size,
      deletedCount: deleted.count,
      protectedCount: protectedRows,
      missingCount: parsedItems.length - matchedValues.size
    };
  });

  app.post("/api/admin/stock/import", async (request, reply) => {
    const body = request.body as StockImportBody & {
      planId?: string | number;
    };

    if (body.planId === undefined || body.planId === null || body.planId === "") {
      return reply.code(400).send({ code: "INVALID_PLAN_ID" });
    }

    const planId = asBigInt(body.planId);
    return importStockItems(planId, body, reply);
  });

  app.get("/api/admin/deposit-addresses", async (request) => {
    const query = request.query as {
      methodCode?: string;
    };

    const addresses = await prisma.depositAddress.findMany({
      where: {
        ...(query.methodCode ? { providerCode: query.methodCode.trim().toLowerCase() } : {})
      },
      orderBy: [{ providerCode: "asc" }, { id: "asc" }]
    });

    return addresses;
  });

  app.post("/api/admin/deposit-addresses/import", async (request, reply) => {
    const body = request.body as {
      methodCode?: string;
      addresses?: string[];
      addressesText?: string;
      coin?: string;
      network?: string;
    };

    const methodCode = body.methodCode?.trim().toLowerCase();

    if (!methodCode) {
      return reply.code(400).send({ code: "INVALID_METHOD_CODE" });
    }

    const defaultMethod = getDefaultPaymentMethods(loadConfig()).find(
      (method) => method.methodCode === methodCode
    );

    if (!defaultMethod) {
      return reply.code(404).send({ code: "PAYMENT_METHOD_NOT_FOUND" });
    }

    const providerConfig = toObject(defaultMethod.providerConfig);
    const coin = typeof body.coin === "string" && body.coin.trim()
      ? body.coin.trim().toUpperCase()
      : String(providerConfig.coin ?? "").toUpperCase();
    const network = typeof body.network === "string" && body.network.trim()
      ? body.network.trim().toUpperCase()
      : String(providerConfig.network ?? "").toUpperCase();

    const parsedAddresses = collectDepositAddresses(body);

    if (parsedAddresses.length === 0) {
      return reply.code(400).send({ code: "EMPTY_ADDRESS_IMPORT" });
    }

    let importedCount = 0;

    for (const item of parsedAddresses) {
      await prisma.depositAddress.upsert({
        where: {
          providerCode_coin_network_address_addressTag: {
            providerCode: methodCode,
            coin,
            network,
            address: item.address,
            addressTag: item.addressTag
          }
        },
        create: {
          providerCode: methodCode,
          coin,
          network,
          address: item.address,
          addressTag: item.addressTag,
          label: item.label
        },
        update: {
          label: item.label || undefined
        }
      });
      importedCount += 1;
    }

    return {
      ok: true,
      methodCode,
      importedCount
    };
  });

  app.patch("/api/admin/deposit-addresses/:id", async (request, reply) => {
    const params = request.params as { id: string };
    const body = request.body as {
      status?: "available" | "locked" | "disabled";
      label?: string | null;
    };

    const addressId = asBigInt(params.id);
    const existing = await prisma.depositAddress.findUnique({
      where: {
        id: addressId
      }
    });

    if (!existing) {
      return reply.code(404).send({ code: "DEPOSIT_ADDRESS_NOT_FOUND" });
    }

    if (body.status === "available" && existing.currentTopupRequestId) {
      return reply.code(409).send({ code: "DEPOSIT_ADDRESS_LOCKED" });
    }

    return prisma.depositAddress.update({
      where: {
        id: addressId
      },
      data: {
        status: body.status,
        label: body.label === undefined ? undefined : body.label?.trim() || null
      }
    });
  });

  app.delete("/api/admin/deposit-addresses/:id", async (request, reply) => {
    const params = request.params as { id: string };
    const addressId = asBigInt(params.id);

    const existing = await prisma.depositAddress.findUnique({
      where: {
        id: addressId
      }
    });

    if (!existing) {
      return reply.code(404).send({ code: "DEPOSIT_ADDRESS_NOT_FOUND" });
    }

    if (existing.currentTopupRequestId) {
      return reply.code(409).send({ code: "DEPOSIT_ADDRESS_LOCKED" });
    }

    await prisma.depositAddress.delete({
      where: {
        id: addressId
      }
    });

    return { ok: true };
  });

  app.get("/api/admin/settings/payment-methods", async () => {
    return getEffectivePaymentMethods(loadConfig());
  });

  app.patch("/api/admin/settings/payment-methods/:methodCode", async (request, reply) => {
    const params = request.params as { methodCode: string };
    const body = request.body as {
      displayName?: string;
      isEnabled?: boolean;
      providerConfig?: Record<string, unknown>;
    };
    const defaultMethod = getDefaultPaymentMethods(loadConfig()).find(
      (method) => method.methodCode === params.methodCode
    );

    if (!defaultMethod) {
      return reply.code(404).send({ code: "PAYMENT_METHOD_NOT_FOUND" });
    }

    const existing = await prisma.paymentMethodConfig.findUnique({
      where: {
        methodCode: params.methodCode
      }
    });

    const mergedProviderConfig = {
      ...defaultMethod.providerConfig,
      ...toObject(existing?.providerConfig),
      ...toObject(body.providerConfig)
    };

    const updated = await prisma.paymentMethodConfig.upsert({
      where: {
        methodCode: params.methodCode
      },
      create: {
        methodCode: params.methodCode,
        displayName: body.displayName?.trim() || defaultMethod.displayName,
        isEnabled: body.isEnabled ?? defaultMethod.isEnabled,
        providerConfig: mergedProviderConfig as Prisma.InputJsonValue
      },
      update: {
        displayName: body.displayName?.trim() || undefined,
        isEnabled: body.isEnabled,
        providerConfig: mergedProviderConfig as Prisma.InputJsonValue
      }
    });

    return {
      methodCode: updated.methodCode,
      displayName: updated.displayName,
      isEnabled: updated.isEnabled,
      providerConfig: updated.providerConfig
    };
  });

  app.get("/api/admin/settings/content", async () => {
    return prisma.localizedContent.findMany({
      orderBy: [{ contentKey: "asc" }, { languageCode: "asc" }]
    });
  });

  app.put("/api/admin/settings/content/:contentKey", async (request) => {
    const params = request.params as { contentKey: string };
    const body = request.body as {
      languageCode: LanguageCode;
      htmlValue?: string;
    };

    return prisma.localizedContent.upsert({
      where: {
        contentKey_languageCode: {
          contentKey: params.contentKey,
          languageCode: body.languageCode
        }
      },
      create: {
        contentKey: params.contentKey,
        languageCode: body.languageCode,
        htmlValue: body.htmlValue ?? null
      },
      update: {
        htmlValue: body.htmlValue ?? null
      }
    });
  });
}

type StockImportBody = {
  item?: string;
  line?: string;
  items?: string[];
  lines?: string[];
  itemsText?: string;
  stockText?: string;
};

function slugify(input: string) {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

function pickTranslation<
  T extends {
    languageCode: string;
  }
>(translations: T[], languageCode: LanguageCode) {
  return (
    translations.find((item) => item.languageCode === languageCode) ??
    translations.find((item) => item.languageCode === "vi") ??
    translations[0]
  );
}

async function importStockItems(
  planId: bigint,
  body: StockImportBody,
  reply: FastifyReplyLike
) {
  const planExists = await prisma.plan.findUnique({
    where: {
      id: planId
    },
    select: {
      id: true
    }
  });

  if (!planExists) {
    return reply.code(404).send({ code: "PLAN_NOT_FOUND" });
  }

  const parsedItems = collectStockItems(body);

  if (parsedItems.length === 0) {
    return reply.code(400).send({ code: "EMPTY_STOCK_IMPORT" });
  }

  await prisma.stockItem.createMany({
    data: parsedItems.map((secretValue) => ({
      planId,
      secretValue
    }))
  });

  return {
    ok: true,
    planId,
    importedCount: parsedItems.length
  };
}

function collectStockItems(body: StockImportBody) {
  const inlineItems = [body.item, body.line]
    .map((item) => item?.trim())
    .filter((item): item is string => Boolean(item));
  const arrayItems = [...(body.items ?? []), ...(body.lines ?? [])]
    .map((item) => item.trim())
    .filter(Boolean);
  const textItems = splitStockLines([body.itemsText ?? "", body.stockText ?? ""].join("\n"));

  return [...inlineItems, ...arrayItems, ...textItems];
}

function collectDepositAddresses(body: {
  addresses?: string[];
  addressesText?: string;
}) {
  const lines = [
    ...(body.addresses ?? []),
    ...splitStockLines(body.addressesText ?? "")
  ]
    .map((line) => line.trim())
    .filter(Boolean);

  return lines.map((line) => {
    const [address, addressTag = "", label = ""] = line.split("|").map((item) => item.trim());
    return {
      address,
      addressTag,
      label
    };
  });
}

function parseNonNegativeUsdMinorUnits(value: string | number, errorCode: string) {
  return ensureNonNegativeMinorUnits(parseUsdInputToMinorUnits(value), errorCode);
}

function normalizeUploadExtension(filename: string | undefined, fallbackExtension: string) {
  const extension = extname(filename?.trim() ?? "").toLowerCase();

  if (extension === ".png" || extension === ".jpg" || extension === ".jpeg" || extension === ".webp") {
    return extension === ".jpeg" ? ".jpg" : extension;
  }

  return fallbackExtension;
}

function getImageContentType(filename: string) {
  const extension = extname(filename).toLowerCase();

  if (extension === ".png") {
    return "image/png";
  }

  if (extension === ".webp") {
    return "image/webp";
  }

  return "image/jpeg";
}

function getRequestOrigin(request: FastifyRequest) {
  const forwardedHost = request.headers["x-forwarded-host"];
  const hostHeader = Array.isArray(forwardedHost)
    ? forwardedHost[0]
    : forwardedHost ?? request.headers.host ?? "localhost:3000";
  const host = String(hostHeader).split(",")[0]?.trim() || "localhost:3000";

  return `${request.protocol}://${host}`;
}

function toObject(value: unknown) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

type FastifyReplyLike = {
  code(statusCode: number): {
    send(payload: unknown): unknown;
  };
};
