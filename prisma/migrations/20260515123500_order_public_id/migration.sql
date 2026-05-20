ALTER TABLE "orders"
ADD COLUMN "public_id" TEXT;

UPDATE "orders"
SET "public_id" = 'ord_' || substring(md5("id"::text || clock_timestamp()::text || random()::text) from 1 for 24)
WHERE "public_id" IS NULL;

ALTER TABLE "orders"
ALTER COLUMN "public_id" SET NOT NULL;

CREATE UNIQUE INDEX "orders_public_id_key" ON "orders"("public_id");
