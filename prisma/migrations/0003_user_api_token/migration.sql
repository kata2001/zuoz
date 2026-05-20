ALTER TABLE "users"
ADD COLUMN "api_token" TEXT,
ADD COLUMN "api_token_created_at" TIMESTAMPTZ(6),
ADD COLUMN "api_token_last_used_at" TIMESTAMPTZ(6);

CREATE UNIQUE INDEX "users_api_token_key" ON "users"("api_token");
