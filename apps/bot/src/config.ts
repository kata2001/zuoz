export interface BotConfig {
  token: string;
  apiBaseUrl: string;
  supportContact: string;
}

export function loadConfig(): BotConfig {
  return {
    token: process.env.BOT_TOKEN ?? "",
    apiBaseUrl: process.env.BOT_API_BASE_URL ?? "http://localhost:3000/api",
    supportContact: process.env.SUPPORT_CONTACT?.trim() || "@suportsbgm"
  };
}
