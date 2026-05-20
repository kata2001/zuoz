import cors from "@fastify/cors";
import Fastify from "fastify";
import { prisma } from "@bot-tele/db";
import { loadAdminAuthConfig, requireAdminAuth } from "./lib/admin-auth.js";
import { toJsonSafe } from "./lib/safe-json.js";
import { registerAdminModule } from "./modules/admin.js";
import { registerCatalogModule } from "./modules/catalog.js";
import { registerOrdersModule } from "./modules/orders.js";
import { registerTopupsModule } from "./modules/topups.js";
import { registerUsersModule } from "./modules/users.js";
import { registerWebClientModule } from "./modules/web-client.js";
export function createApp() {
    const app = Fastify({ logger: true, trustProxy: true });
    const adminAuthConfig = loadAdminAuthConfig();
    void app.register(cors, {
        origin: true,
        credentials: true
    });
    app.addHook("preSerialization", async (_request, _reply, payload) => toJsonSafe(payload));
    app.addHook("onRequest", async (request, reply) => {
        if (request.url.startsWith("/api/admin") &&
            !request.url.startsWith("/api/admin/auth/login")) {
            const ok = requireAdminAuth(request, reply, adminAuthConfig);
            if (!ok) {
                return reply;
            }
        }
        return true;
    });
    app.get("/health", async () => ({
        ok: true,
        service: "@bot-tele/api"
    }));
    app.get("/health/db", async (_request, reply) => {
        try {
            await prisma.$queryRaw `select 1`;
            return {
                ok: true,
                database: "connected"
            };
        }
        catch (error) {
            console.error("Database health check failed:", error);
            return reply.code(503).send({
                ok: false,
                database: "unavailable"
            });
        }
    });
    app.post("/api/admin/auth/login", async (request, reply) => {
        const body = request.body;
        if (body?.username !== adminAuthConfig.username ||
            body?.password !== adminAuthConfig.password) {
            return reply.code(401).send({
                code: "INVALID_CREDENTIALS",
                message: "Invalid username or password."
            });
        }
        return {
            token: adminAuthConfig.token,
            username: adminAuthConfig.username
        };
    });
    app.get("/api/admin/auth/me", async () => ({
        username: adminAuthConfig.username
    }));
    void registerAdminModule(app);
    void registerCatalogModule(app);
    void registerOrdersModule(app);
    void registerTopupsModule(app);
    void registerUsersModule(app);
    void registerWebClientModule(app);
    app.addHook("onClose", async () => {
        await prisma.$disconnect();
    });
    return app;
}
//# sourceMappingURL=app.js.map