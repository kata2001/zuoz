-- CreateEnum
CREATE TYPE "DepositAddressStatus" AS ENUM ('available', 'locked', 'disabled');

-- AlterEnum
ALTER TYPE "TopupStatus" ADD VALUE 'expired';

-- AlterTable
ALTER TABLE "topup_requests"
ADD COLUMN "source_coin" TEXT,
ADD COLUMN "source_network" TEXT,
ADD COLUMN "source_amount_usdt_micro" BIGINT,
ADD COLUMN "deposit_address_id" BIGINT,
ADD COLUMN "deposit_address_text" TEXT,
ADD COLUMN "deposit_address_tag" TEXT;

ALTER TABLE "topup_events"
ADD COLUMN "source_amount_usdt_micro" BIGINT;

-- CreateTable
CREATE TABLE "deposit_addresses" (
    "id" BIGSERIAL NOT NULL,
    "provider_code" TEXT NOT NULL DEFAULT 'binance',
    "coin" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "address_tag" TEXT NOT NULL DEFAULT '',
    "label" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "status" "DepositAddressStatus" NOT NULL DEFAULT 'available',
    "current_topup_request_id" BIGINT,
    "locked_at" TIMESTAMPTZ(6),
    "released_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "deposit_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "topup_requests_user_id_status_idx" ON "topup_requests"("user_id", "status");
CREATE INDEX "topup_requests_payment_method_code_status_expires_at_idx" ON "topup_requests"("payment_method_code", "status", "expires_at");
CREATE UNIQUE INDEX "deposit_addresses_current_topup_request_id_key" ON "deposit_addresses"("current_topup_request_id");
CREATE UNIQUE INDEX "deposit_addresses_provider_code_coin_network_address_address_tag_key" ON "deposit_addresses"("provider_code", "coin", "network", "address", "address_tag");
CREATE INDEX "deposit_addresses_coin_network_status_id_idx" ON "deposit_addresses"("coin", "network", "status", "id");

-- AddForeignKey
ALTER TABLE "topup_requests"
ADD CONSTRAINT "topup_requests_deposit_address_id_fkey"
FOREIGN KEY ("deposit_address_id") REFERENCES "deposit_addresses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "deposit_addresses"
ADD CONSTRAINT "deposit_addresses_current_topup_request_id_fkey"
FOREIGN KEY ("current_topup_request_id") REFERENCES "topup_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
