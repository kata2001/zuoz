UPDATE "user_wallets"
SET "balance_vnd" = "balance_vnd" * 10;

UPDATE "balance_ledger"
SET
  "amount" = "amount" * 10,
  "balance_before" = "balance_before" * 10,
  "balance_after" = "balance_after" * 10;

UPDATE "plans"
SET "default_price_vnd" = "default_price_vnd" * 10;

UPDATE "quantity_prices"
SET "unit_price_vnd" = "unit_price_vnd" * 10;

UPDATE "orders"
SET
  "unit_price_vnd" = "unit_price_vnd" * 10,
  "subtotal_vnd" = "subtotal_vnd" * 10,
  "discount_vnd" = "discount_vnd" * 10,
  "total_vnd" = "total_vnd" * 10;

UPDATE "topup_requests"
SET
  "requested_amount_vnd" = "requested_amount_vnd" * 10,
  "expected_wallet_credit_vnd" = "expected_wallet_credit_vnd" * 10;

UPDATE "topup_events"
SET
  "source_amount_vnd" = CASE
    WHEN "source_amount_vnd" IS NULL THEN NULL
    ELSE "source_amount_vnd" * 10
  END,
  "wallet_credit_vnd" = CASE
    WHEN "wallet_credit_vnd" IS NULL THEN NULL
    ELSE "wallet_credit_vnd" * 10
  END;

UPDATE "coupons"
SET
  "discount_value" = CASE
    WHEN "discount_type" = 'fixed_vnd'::"CouponDiscountType" THEN "discount_value" * 10
    ELSE "discount_value"
  END,
  "min_order_vnd" = CASE
    WHEN "min_order_vnd" IS NULL THEN NULL
    ELSE "min_order_vnd" * 10
  END,
  "max_discount_vnd" = CASE
    WHEN "max_discount_vnd" IS NULL THEN NULL
    ELSE "max_discount_vnd" * 10
  END;

UPDATE "coupon_redemptions"
SET "discount_vnd" = "discount_vnd" * 10;

UPDATE "bonus_topup_presets"
SET "base_amount_vnd" = "base_amount_vnd" * 10;
