import { InlineKeyboard } from "grammy";
export function buildMainMenu() {
    return new InlineKeyboard()
        .text("Shop", "shop")
        .text("Wallet", "wallet")
        .row()
        .text("Top up", "topup")
        .text("Orders", "orders")
        .row()
        .text("Support", "support");
}
//# sourceMappingURL=menus.js.map