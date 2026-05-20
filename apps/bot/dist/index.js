import { config as loadEnv } from "dotenv";
import { buildOrderTxtContent, buildOrderTxtFileName, MoneyInputError, ensurePositiveMinorUnits, formatTokenAtomicUnits, formatUsdMinorUnits, parseUsdInputToMinorUnits } from "@bot-tele/shared";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Bot, GrammyError, InlineKeyboard, InputFile } from "grammy";
import QRCode from "qrcode";
import { createApiClient } from "./api.js";
import { loadConfig } from "./config.js";
import { buildMainMenu } from "./menus.js";
import { botText } from "./text.js";
loadEnv({
    path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env")
});
async function main() {
    const config = loadConfig();
    if (!config.token) {
        throw new Error("BOT_TOKEN is required.");
    }
    const bot = new Bot(config.token);
    const api = createApiClient({
        apiBaseUrl: config.apiBaseUrl
    });
    const pendingCustomTopupUsers = new Set();
    const pendingOrderQuantityByUser = new Map();
    const activeTopupMonitors = new Set();
    bot.catch((error) => {
        if (isIgnorableCallbackError(error.error)) {
            console.warn("Ignored stale callback query.");
            return;
        }
        console.error("Bot error:", error.error);
    });
    bot.command("start", async (ctx) => {
        if (!ctx.from) {
            return;
        }
        await api.upsertUser({
            telegramUserId: String(ctx.from.id),
            username: ctx.from.username,
            firstName: ctx.from.first_name,
            lastName: ctx.from.last_name,
            languageCode: ctx.from.language_code
        });
        await ctx.reply(botText.start, {
            reply_markup: buildMainMenu()
        });
    });
    bot.command("menu", async (ctx) => {
        await ctx.reply("Main menu", {
            reply_markup: buildMainMenu()
        });
    });
    bot.on("message:text", async (ctx) => {
        if (!ctx.from) {
            return;
        }
        const pendingPlanId = pendingOrderQuantityByUser.get(ctx.from.id);
        if (pendingPlanId) {
            const text = ctx.message.text.trim();
            if (text.startsWith("/")) {
                return;
            }
            if (text.toLowerCase() === "cancel") {
                pendingOrderQuantityByUser.delete(ctx.from.id);
                await ctx.reply("Custom quantity cancelled.");
                return;
            }
            if (!/^\d+$/.test(text)) {
                await ctx.reply("Send a whole number like `2` or `10`, or type `cancel`.", {
                    parse_mode: "Markdown"
                });
                return;
            }
            const quantity = Number.parseInt(text, 10);
            if (!Number.isSafeInteger(quantity) || quantity < 1) {
                await ctx.reply("Quantity must be a whole number greater than 0.", {
                    parse_mode: "Markdown"
                });
                return;
            }
            pendingOrderQuantityByUser.delete(ctx.from.id);
            try {
                const result = await api.createOrder({
                    telegramUserId: String(ctx.from.id),
                    planId: pendingPlanId,
                    quantity
                });
                await replyOrderCompleted(ctx, {
                    orderId: String(result.orderId),
                    planName: result.planName,
                    quantity,
                    totalVnd: result.totalVnd,
                    balanceAfter: result.balanceAfter
                });
            }
            catch (error) {
                await ctx.reply(renderPurchaseFailure(error));
            }
            return;
        }
        if (!pendingCustomTopupUsers.has(ctx.from.id)) {
            return;
        }
        const text = ctx.message.text.trim();
        if (text.startsWith("/")) {
            return;
        }
        if (text.toLowerCase() === "cancel") {
            pendingCustomTopupUsers.delete(ctx.from.id);
            await ctx.reply("Custom top-up amount cancelled.");
            return;
        }
        let normalizedAmount;
        try {
            normalizedAmount = formatUsdMinorUnits(ensurePositiveMinorUnits(parseUsdInputToMinorUnits(text), "INVALID_TOPUP_AMOUNT"));
        }
        catch (error) {
            if (error instanceof MoneyInputError) {
                await ctx.reply("Send a valid USD amount like `1.05`, or type `cancel`.", {
                    parse_mode: "Markdown"
                });
                return;
            }
            throw error;
        }
        pendingCustomTopupUsers.delete(ctx.from.id);
        try {
            const methods = await api.getTopupMethods();
            const enabledMethods = methods.filter((method) => method.isEnabled);
            if (enabledMethods.length === 0) {
                await ctx.reply("No top-up network is enabled right now.");
                return;
            }
            await ctx.reply(`Choose a network for $${normalizedAmount}:`, {
                reply_markup: buildTopupNetworkKeyboard(normalizedAmount, enabledMethods)
            });
        }
        catch (error) {
            await ctx.reply(`Could not load top-up networks: ${renderError(error)}`);
        }
    });
    bot.callbackQuery("shop", async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const catalog = await api.getCatalog();
            await ctx.reply("Choose a product or standalone plan:", {
                reply_markup: buildCatalogKeyboard(catalog.products, catalog.standalonePlans)
            });
        }
        catch {
            await ctx.reply("Could not load catalog.");
        }
    });
    bot.callbackQuery("menu-main", async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        await ctx.reply("Main menu", {
            reply_markup: buildMainMenu()
        });
    });
    bot.callbackQuery(/^product:(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const response = await api.getPlansByProduct(ctx.match[1]);
            await ctx.reply(`Plans for ${response.product.name}:`, {
                reply_markup: buildPlansKeyboard(response.plans)
            });
        }
        catch {
            await ctx.reply("Could not load plans.");
        }
    });
    bot.callbackQuery(/^plan:(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const plan = await api.getPlan(ctx.match[1]);
            await ctx.reply([
                `Plan: ${plan.name}`,
                `Price: $${formatMoney(plan.defaultPriceVnd)}`,
                `Delivery: ${plan.deliveryType}`,
                `Available stock: ${plan.availableStock}`,
                plan.descriptionHtml ? `Description: ${stripHtml(plan.descriptionHtml)}` : ""
            ]
                .filter(Boolean)
                .join("\n"), {
                reply_markup: buildPlanDetailKeyboard(ctx.match[1])
            });
        }
        catch {
            await ctx.reply("Could not load plan detail.");
        }
    });
    bot.callbackQuery(/^buy:(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const result = await api.createOrder({
                telegramUserId: String(ctx.from.id),
                planId: ctx.match[1],
                quantity: 1
            });
            await replyOrderCompleted(ctx, {
                orderId: String(result.orderId),
                planName: result.planName,
                quantity: 1,
                totalVnd: result.totalVnd,
                balanceAfter: result.balanceAfter
            });
        }
        catch (error) {
            await ctx.reply(renderPurchaseFailure(error));
        }
    });
    bot.callbackQuery(/^buy-custom:(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        if (!ctx.from) {
            return;
        }
        pendingCustomTopupUsers.delete(ctx.from.id);
        pendingOrderQuantityByUser.set(ctx.from.id, ctx.match[1]);
        await ctx.reply("Send the quantity you want to buy, for example `2`. Type `cancel` to stop.", {
            parse_mode: "Markdown"
        });
    });
    bot.callbackQuery("wallet", async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const wallet = await api.getWallet(String(ctx.from.id));
            const history = wallet.recentLedger
                .slice(0, 5)
                .map((entry) => `${entry.ledgerType}: ${formatSignedMoney(entry.amount)} USD`)
                .join("\n");
            await ctx.reply([
                `Current balance: $${formatMoney(wallet.wallet.balanceVnd)}`,
                history ? "" : "",
                history ? "Recent ledger:" : "",
                history
            ]
                .filter(Boolean)
                .join("\n"), {
                reply_markup: buildBackToMainKeyboard()
            });
        }
        catch {
            await ctx.reply("Could not load wallet.");
        }
    });
    bot.callbackQuery("orders", async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const orders = await api.listOrders(String(ctx.from.id));
            if (orders.length === 0) {
                await ctx.reply("No orders yet.", {
                    reply_markup: buildBackToMainKeyboard()
                });
                return;
            }
            await ctx.reply("Your recent orders:", {
                reply_markup: buildOrdersKeyboard(orders)
            });
        }
        catch {
            await ctx.reply("Could not load orders.");
        }
    });
    bot.callbackQuery(/^order:(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const order = await api.getOrder(String(ctx.from.id), ctx.match[1]);
            await ctx.reply([
                `Order: ${order.id}`,
                `Plan: ${order.planName}`,
                `Quantity: ${order.quantity}`,
                `Total: $${formatMoney(order.totalVnd)}`,
                `Status: ${order.status}`
            ]
                .filter(Boolean)
                .join("\n"), {
                reply_markup: buildOrderActionsKeyboard(ctx.match[1])
            });
        }
        catch {
            await ctx.reply("Could not load order detail.");
        }
    });
    bot.callbackQuery(/^resend:(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        await ctx.reply("Use Download TXT to receive the full order file.", {
            reply_markup: buildOrderActionsKeyboard(ctx.match[1])
        });
    });
    bot.callbackQuery(/^order-download:(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const order = await api.getOrder(String(ctx.from.id), ctx.match[1]);
            const fileContent = buildOrderTxtContent({
                orderId: order.id,
                planName: order.planName,
                status: order.status,
                quantity: order.quantity,
                totalVnd: order.totalVnd,
                createdAt: order.createdAt,
                deliveredPayload: order.deliveredPayload
            });
            await ctx.replyWithDocument(new InputFile(Buffer.from(fileContent, "utf8"), buildOrderTxtFileName(order.id)), {
                caption: `Order ${order.id} TXT`
            });
        }
        catch {
            await ctx.reply("Could not download this order.");
        }
    });
    bot.callbackQuery("topup", async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        await ctx.reply("Choose a top-up amount:", {
            reply_markup: buildTopupAmountKeyboard()
        });
    });
    bot.callbackQuery("topup-custom", async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        if (!ctx.from) {
            return;
        }
        pendingOrderQuantityByUser.delete(ctx.from.id);
        pendingCustomTopupUsers.add(ctx.from.id);
        await ctx.reply("Send your custom USD amount, for example `1.05`. Type `cancel` to stop.", {
            parse_mode: "Markdown"
        });
    });
    bot.callbackQuery(/^topup-amount:(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const methods = await api.getTopupMethods();
            const enabledMethods = methods.filter((method) => method.isEnabled);
            if (enabledMethods.length === 0) {
                await ctx.reply("No top-up network is enabled right now.");
                return;
            }
            await ctx.reply(`Choose a network for $${ctx.match[1]}:`, {
                reply_markup: buildTopupNetworkKeyboard(ctx.match[1], enabledMethods)
            });
        }
        catch (error) {
            await ctx.reply(`Could not load top-up networks: ${renderError(error)}`);
        }
    });
    bot.callbackQuery(/^topup-create:([^:]+):(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const topup = await api.createTopup(String(ctx.from.id), {
                amountUsd: ctx.match[2],
                paymentMethodCode: ctx.match[1]
            });
            await replyTopupInstructions(ctx, topup.reused ? "You already have an active top-up." : `Top-up created: ${topup.id}`, topup);
            startTopupMonitor(bot, api, activeTopupMonitors, ctx.chat?.id, String(ctx.from.id), topup.id);
        }
        catch (error) {
            await ctx.reply(`Could not create top-up: ${renderError(error)}`);
        }
    });
    bot.callbackQuery(/^topup-status:(.+)$/, async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        try {
            const topup = await api.getTopup(String(ctx.from.id), ctx.match[1]);
            if (topup.status === "completed") {
                const wallet = await api.getWallet(String(ctx.from.id));
                await ctx.reply([
                    `Top-up completed: ${topup.id}`,
                    `Wallet credited: $${formatMoney(topup.expectedWalletCreditVnd)}`,
                    `Current balance: $${formatMoney(wallet.wallet.balanceVnd)}`
                ].join("\n"), {
                    reply_markup: buildBackToMainKeyboard()
                });
                return;
            }
            if (topup.status === "failed") {
                await ctx.reply("This top-up failed. Create a new one if you still want to add funds.", {
                    reply_markup: buildTopupFailureKeyboard()
                });
                return;
            }
            await replyTopupInstructions(ctx, `Top-up status: ${topup.status}`, topup);
            startTopupMonitor(bot, api, activeTopupMonitors, ctx.chat?.id, String(ctx.from.id), topup.id);
        }
        catch (error) {
            await ctx.reply(`Could not check top-up: ${renderError(error)}`);
        }
    });
    bot.callbackQuery("support", async (ctx) => {
        await safeAnswerCallbackQuery(ctx);
        await ctx.reply(botText.support, {
            reply_markup: buildBackToMainKeyboard()
        });
    });
    await bot.start({
        drop_pending_updates: true
    });
}
main().catch((error) => {
    console.error(error);
    process.exit(1);
});
function buildCatalogKeyboard(products, standalonePlans) {
    const keyboard = new InlineKeyboard();
    for (const product of products) {
        keyboard.text(`${product.name} (${product.plansCount})`, `product:${product.id}`).row();
    }
    for (const plan of standalonePlans) {
        keyboard
            .text(`${plan.name} - $${formatMoney(plan.defaultPriceVnd)}`, `plan:${plan.id}`)
            .row();
    }
    keyboard.text("Back", "menu-main");
    return keyboard;
}
function buildPlansKeyboard(plans) {
    const keyboard = new InlineKeyboard();
    for (const plan of plans) {
        keyboard
            .text(`${plan.name} - $${formatMoney(plan.defaultPriceVnd)} (${plan.availableStock})`, `plan:${plan.id}`)
            .row();
    }
    keyboard.text("Back", "shop");
    return keyboard;
}
function buildPlanDetailKeyboard(planId) {
    return new InlineKeyboard()
        .text("Buy 1", `buy:${planId}`)
        .text("Custom qty", `buy-custom:${planId}`)
        .row()
        .text("Back", "shop");
}
function buildOrdersKeyboard(orders) {
    const keyboard = new InlineKeyboard();
    for (const order of orders) {
        const label = limitLabelLength(`${order.planName} - $${formatMoney(order.totalVnd)} - x${order.quantity} - ${formatOrderButtonDate(order.createdAt)} [${order.status}]`, 60);
        keyboard
            .text(label, `order:${order.id}`)
            .row();
    }
    keyboard.text("Back", "menu-main");
    return keyboard;
}
function buildOrderActionsKeyboard(orderId) {
    return new InlineKeyboard()
        .text("Download TXT", `order-download:${orderId}`)
        .row()
        .text("Back", "orders")
        .text("Main menu", "menu-main");
}
function buildTopupAmountKeyboard() {
    return new InlineKeyboard()
        .text("$1.00", "topup-amount:1.00")
        .text("$2.00", "topup-amount:2.00")
        .row()
        .text("$5.00", "topup-amount:5.00")
        .text("$10.00", "topup-amount:10.00")
        .row()
        .text("$20.00", "topup-amount:20.00")
        .text("$50.00", "topup-amount:50.00")
        .row()
        .text("Custom amount", "topup-custom")
        .row()
        .text("Back", "menu-main");
}
function buildTopupNetworkKeyboard(amountUsd, methods) {
    const keyboard = new InlineKeyboard();
    for (const method of methods) {
        keyboard
            .text(`${method.displayName} (${method.network})`, `topup-create:${method.methodCode}:${amountUsd}`)
            .row();
    }
    keyboard.text("Back", "topup");
    return keyboard;
}
function buildTopupPaymentKeyboard(topupId) {
    return new InlineKeyboard()
        .text("Check status", `topup-status:${topupId}`)
        .row()
        .text("Back", "topup")
        .text("Main menu", "menu-main");
}
function buildTopupFailureKeyboard() {
    return new InlineKeyboard().text("Back", "topup").text("Main menu", "menu-main");
}
function buildBackToMainKeyboard() {
    return new InlineKeyboard().text("Back", "menu-main");
}
function renderError(error) {
    return error instanceof Error ? error.message : "Unknown error";
}
function renderPurchaseFailure(error) {
    const code = renderError(error);
    switch (code) {
        case "INSUFFICIENT_BALANCE":
            return "Purchase failed: your wallet balance is not enough.";
        case "OUT_OF_STOCK":
            return "Purchase failed: not enough stock is available for that quantity.";
        default:
            return `Purchase failed: ${code}`;
    }
}
function formatMoney(value) {
    return formatUsdMinorUnits(value);
}
function formatSignedMoney(value) {
    const prefix = value.startsWith("-") ? "" : "+";
    return `${prefix}${formatUsdMinorUnits(value)}`;
}
function formatOrderButtonDate(value) {
    const date = new Date(value);
    const day = String(date.getDate()).padStart(2, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const hours = String(date.getHours()).padStart(2, "0");
    const minutes = String(date.getMinutes()).padStart(2, "0");
    return `${day}/${month} ${hours}:${minutes}`;
}
function limitLabelLength(value, maxLength) {
    if (value.length <= maxLength) {
        return value;
    }
    return `${value.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}
function formatTokenAmount(value, tokenDecimals = 6) {
    if (!value) {
        return "";
    }
    return formatTokenAtomicUnits(value, tokenDecimals);
}
function renderTopupMessage(title, topup) {
    const expiresAt = topup.expiresAt ? new Date(topup.expiresAt) : null;
    const expiresText = expiresAt ? expiresAt.toLocaleString("en-US") : "N/A";
    return [
        title,
        `Wallet credit: $${formatMoney(topup.expectedWalletCreditVnd)}`,
        topup.sourceAmountUsdtMicro && topup.sourceCoin
            ? `Requested amount: ${formatTokenAmount(topup.sourceAmountUsdtMicro, topup.tokenDecimals ?? inferTokenDecimals(topup.sourceNetwork))} ${topup.sourceCoin}`
            : "",
        topup.sourceNetwork ? `Network: ${topup.sourceNetwork}` : "",
        topup.depositAddress ? `Address: ${topup.depositAddress}` : "",
        topup.depositAddressTag ? `Tag/Memo: ${topup.depositAddressTag}` : "",
        `Expires at: ${expiresText}`,
        "This address is assigned only for this top-up request.",
        "Wallet credit is based on the amount actually received on-chain.",
        "After you send the crypto, tap Check status."
    ]
        .filter(Boolean)
        .join("\n");
}
async function replyOrderCompleted(ctx, order) {
    await ctx.reply([
        `Order completed: ${order.orderId}`,
        `Plan: ${order.planName}`,
        `Quantity: ${order.quantity}`,
        `Total: $${formatMoney(order.totalVnd)}`,
        `New balance: $${formatMoney(order.balanceAfter)}`,
        "",
        "Use Download TXT to receive the full order data."
    ].join("\n"), {
        reply_markup: buildOrderActionsKeyboard(order.orderId)
    });
}
async function replyTopupInstructions(ctx, title, topup) {
    const caption = renderTopupMessage(title, topup);
    const qrPayload = topup.paymentUrl || topup.depositAddress;
    if (!qrPayload) {
        await ctx.reply(caption, {
            reply_markup: buildTopupPaymentKeyboard(topup.id)
        });
        return;
    }
    try {
        const buffer = await QRCode.toBuffer(qrPayload, {
            type: "png",
            width: 360,
            margin: 1,
            color: {
                dark: "#17202D",
                light: "#FFFFFFFF"
            }
        });
        await ctx.replyWithPhoto(new InputFile(buffer, `topup-${topup.id}.png`), {
            caption,
            reply_markup: buildTopupPaymentKeyboard(topup.id)
        });
    }
    catch {
        await ctx.reply(caption, {
            reply_markup: buildTopupPaymentKeyboard(topup.id)
        });
    }
}
function stripHtml(value) {
    return value.replace(/<[^>]+>/g, "");
}
function startTopupMonitor(bot, api, activeTopupMonitors, chatId, telegramUserId, topupId) {
    if (!chatId || activeTopupMonitors.has(topupId)) {
        return;
    }
    activeTopupMonitors.add(topupId);
    void (async () => {
        try {
            for (let attempt = 0; attempt < 30; attempt += 1) {
                await wait(8000);
                let topup = null;
                try {
                    topup = await api.getTopup(telegramUserId, topupId);
                }
                catch {
                    continue;
                }
                if (topup.status === "completed") {
                    const wallet = await api.getWallet(telegramUserId);
                    await bot.api.sendMessage(chatId, [
                        `Top-up completed: ${topup.id}`,
                        `Wallet credited: $${formatMoney(topup.expectedWalletCreditVnd)}`,
                        `Current balance: $${formatMoney(wallet.wallet.balanceVnd)}`
                    ].join("\n"));
                    return;
                }
                if (topup.status === "failed" || topup.status === "cancelled" || topup.status === "expired") {
                    await bot.api.sendMessage(chatId, `Top-up ${topup.id} ended with status: ${topup.status}.`);
                    return;
                }
            }
        }
        catch (error) {
            console.error("Top-up monitor failed:", error);
        }
        finally {
            activeTopupMonitors.delete(topupId);
        }
    })();
}
function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function inferTokenDecimals(network) {
    return network?.toUpperCase() === "BEP20" ? 18 : 6;
}
async function safeAnswerCallbackQuery(ctx) {
    try {
        await ctx.answerCallbackQuery();
    }
    catch (error) {
        if (isIgnorableCallbackError(error)) {
            return;
        }
        throw error;
    }
}
function isIgnorableCallbackError(error) {
    if (!(error instanceof GrammyError)) {
        return false;
    }
    const description = error.description.toLowerCase();
    return (error.error_code === 400 &&
        (description.includes("query is too old") || description.includes("query id is invalid")));
}
//# sourceMappingURL=index.js.map