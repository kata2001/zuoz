ALTER TABLE "users"
ADD COLUMN "email" TEXT,
ADD COLUMN "password_reset_token_hash" TEXT,
ADD COLUMN "password_reset_expires_at" TIMESTAMPTZ(6);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
