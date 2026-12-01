import type { Prisma, field_purchase_match_source } from "../../generated/prisma/client.js";
import { normalizeProductCode } from "../lib/productCode.js";

/**
 * Writes `code` as the supplier's part number for an item, only where that adds
 * information: a missing row is created, an empty vendor_sku is filled, and a
 * vendor_sku that is already there is left alone. Never touches `is_preferred`.
 * The key is always written with the raw value so the code matcher can find it.
 */
export async function writeVendorSkuIfAbsent(
	tx: Prisma.TransactionClient,
	orgId: string,
	supplierId: string,
	itemId: string,
	raw: string,
	key: string,
) {
	// ON CONFLICT DO NOTHING: a concurrent approval that created the row first must
	// not abort this transaction with a unique violation.
	const created = await tx.supplier_item.createMany({
		data: [
			{
				organization_id: orgId,
				supplier_id: supplierId,
				inventory_item_id: itemId,
				vendor_sku: raw,
				vendor_sku_key: key,
			},
		],
		skipDuplicates: true,
	});
	if (created.count > 0) return;
	await tx.supplier_item.updateMany({
		where: {
			organization_id: orgId,
			supplier_id: supplierId,
			inventory_item_id: itemId,
			OR: [{ vendor_sku: null }, { vendor_sku: "" }],
		},
		data: { vendor_sku: raw, vendor_sku_key: key },
	});
}

/**
 * Approval teaches the catalog: a code the dispatcher or technician hand-picked an
 * item for becomes that supplier's part number for the item, so the next receipt
 * links on its own. Only `manual` picks teach - a code-tier match already knew the
 * code, and a declined link is a "no". A code the supplier already lists under a
 * different item is left alone: guessing which of the two is right would corrupt
 * the price list, and the approval must still go through.
 */
export async function learnVendorSkus(
	tx: Prisma.TransactionClient,
	orgId: string,
	supplierId: string,
	lines: {
		product_code: string | null;
		inventory_item_id: string | null;
		match_source: field_purchase_match_source | null;
	}[],
): Promise<void> {
	const seen = new Set<string>();
	for (const line of lines) {
		if (line.match_source !== "manual" || !line.product_code || !line.inventory_item_id) continue;
		const raw = line.product_code.trim();
		const key = normalizeProductCode(raw);
		if (!key) continue;
		const once = `${key}|${line.inventory_item_id}`;
		if (seen.has(once)) continue;
		seen.add(once);

		const owner = await tx.supplier_item.findFirst({
			where: { organization_id: orgId, supplier_id: supplierId, vendor_sku_key: key },
			select: { inventory_item_id: true },
		});
		if (owner && owner.inventory_item_id !== line.inventory_item_id) continue;
		await writeVendorSkuIfAbsent(tx, orgId, supplierId, line.inventory_item_id, raw, key);
	}
}
