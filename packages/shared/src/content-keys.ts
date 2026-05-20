export const contentKeys = {
  menuMessage: "bot.menu_message",
  productListMessage: "bot.product_list_message",
  supportHtml: "bot.support_html",
  newStockTemplate: "bot.new_stock_template"
} as const;

export type ContentKey = (typeof contentKeys)[keyof typeof contentKeys];

