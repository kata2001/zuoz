import { type User } from "@bot-tele/db";
import type { FastifyReply, FastifyRequest } from "fastify";
export declare function hashPassword(password: string): Promise<string>;
export declare function verifyPassword(password: string, storedHash: string): Promise<boolean>;
export declare function needsPasswordRehash(storedHash: string): boolean;
export declare function setWebSession(reply: FastifyReply, userId: bigint): void;
export declare function clearWebSession(reply: FastifyReply): void;
export declare function requireWebSessionUser(request: FastifyRequest, reply: FastifyReply): Promise<User | null>;
//# sourceMappingURL=web-auth.d.ts.map