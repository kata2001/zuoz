import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
loadEnv({
    path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env")
});
async function main() {
    const config = loadConfig();
    const app = createApp();
    await app.listen({
        port: config.port,
        host: "0.0.0.0"
    });
}
main().catch((error) => {
    console.error(error);
    process.exit(1);
});
//# sourceMappingURL=index.js.map