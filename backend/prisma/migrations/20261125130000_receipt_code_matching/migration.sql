-- CreateEnum
CREATE TYPE "field_purchase_match_source" AS ENUM ('vendor_sku', 'barcode', 'sku', 'alt_id', 'manual', 'declined');

-- AlterTable
ALTER TABLE "field_purchase_line" ADD COLUMN     "match_source" "field_purchase_match_source",
ADD COLUMN     "product_code" TEXT;

-- AlterTable
ALTER TABLE "supplier_item" ADD COLUMN     "vendor_sku_key" TEXT;

-- Backfill the normalized key (mirrors normalizeProductCode: uppercase, strip
-- whitespace and - . /, empty -> NULL). The >40 cap in the app helper is not
-- mirrored: an over-long key just never matches a (<=40) receipt code.
UPDATE "supplier_item"
SET "vendor_sku_key" = NULLIF(regexp_replace(upper("vendor_sku"), '[\s./-]', '', 'g'), '')
WHERE "vendor_sku" IS NOT NULL;

-- CreateIndex
CREATE INDEX "supplier_item_org_supplier_vsku_key_idx" ON "supplier_item"("organization_id", "supplier_id", "vendor_sku_key");

-- Expression index for the SKU tier of the receipt matcher. Prisma cannot model
-- an expression index, so it never appears in schema.prisma.
CREATE INDEX "inventory_item_org_sku_key_idx" ON "inventory_item" ("organization_id", (regexp_replace(upper("sku"), '[\s./-]', '', 'g')));

-- Lines already hand-linked to a real (non-provisional) item are manual picks.
UPDATE "field_purchase_line" l
SET "match_source" = 'manual'
FROM "inventory_item" i
WHERE l."inventory_item_id" = i."id" AND i."provisional" = false;
