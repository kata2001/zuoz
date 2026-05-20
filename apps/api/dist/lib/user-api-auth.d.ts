import { type User } from "@bot-tele/db";
import type { FastifyReply, FastifyRequest } from "fastify";
export declare function generateUserApiToken(): string;
export declare function requireClientApiUser(request: FastifyRequest, reply: FastifyReply): Promise<User | null>;
//# sourceMappingURL=user-api-auth.d.ts.map