import { randomBytes } from "node:crypto";
import { prisma, type User } from "@bot-tele/db";
import type { FastifyReply, FastifyRequest } from "fastify";

export function generateUserApiToken() {
  return `btu_${randomBytes(24).toString("hex")}`;
}

export async function requireClientApiUser(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<User | null> {
  const token = getBearerToken(request.headers.authorization);

  if (!token) {
    await reply.code(401).send({
      code: "MISSING_API_TOKEN",
      message: "Provide a bearer token."
    });
    return null;
  }

  const user = await prisma.user.findUnique({
    where: {
      apiToken: token
    }
  });

  if (!user) {
    await reply.code(401).send({
      code: "INVALID_API_TOKEN",
      message: "The API token is invalid."
    });
    return null;
  }

  const now = new Date();

  await prisma.user.update({
    where: {
      id: user.id
    },
    data: {
      apiTokenLastUsedAt: now
    }
  });

  return {
    ...user,
    apiTokenLastUsedAt: now
  };
}

function getBearerToken(value?: string) {
  if (!value) {
    return "";
  }

  const trimmed = value.trim();

  if (!trimmed.toLowerCase().startsWith("bearer ")) {
    return "";
  }

  return trimmed.slice(7).trim();
}
