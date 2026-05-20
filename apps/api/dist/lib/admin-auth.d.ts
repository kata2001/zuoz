import type { FastifyReply, FastifyRequest } from "fastify";
export interface AdminAuthConfig {
    username: string;
    password: string;
    token: string;
}
export declare function loadAdminAuthConfig(): AdminAuthConfig;
export declare function requireAdminAuth(request: FastifyRequest, reply: FastifyReply, config: AdminAuthConfig): boolean;
//# sourceMappingURL=admin-auth.d.ts.map