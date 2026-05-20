ALTER TABLE "users"
ALTER COLUMN "telegram_user_id" DROP NOT NULL,
ADD COLUMN "login_name" TEXT,
ADD COLUMN "password_hash" TEXT;

CREATE UNIQUE INDEX "users_login_name_key" ON "users"("login_name");
