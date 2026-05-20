import { PrismaClient } from "@prisma/client";
import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

loadEnv({
  path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env")
});

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required.");
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: databaseUrl
  });

globalForPrisma.prisma = prisma;
