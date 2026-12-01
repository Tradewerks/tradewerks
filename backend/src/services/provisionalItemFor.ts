import type { Prisma } from "../../generated/prisma/client.js";
import { normalizeProductCode } from "../lib/productCode.js";
import { writeVendorSkuIfAbsent } from "./learnVendorSkus.js";

export interface ProvisionalCode {
	product_code: string;
	supplier_id: string | null;
}

async function attachProvisionalCode(
	tx: Prisma.TransactionClient,
	orgId: string,
	itemId: string,
	altIds: string[],
	code: ProvisionalCode,
) {
	const raw = code.product_code.trim();
	const key = normalizeProductCode(raw);
	if (!key) return;
	if (code.supplier_id) {
		await writeVendorSkuIfAbsent(tx, orgId, code.supplier_id, itemId, raw, key);
		return;
	}
	if (altIds.some((a) => normalizeProductCode(a) === key)) return;
	await tx.inventory_item.update({
		where: { id: itemId },
		data: { alt_ids: [...altIds, raw] },
	});
}

/**
 * A provisional catalog row for a part named but never mapped, so "onto the truck"
 * does not quietly require the optional step first. Matched by name before creating:
 * `replaceLines` runs on every save, and creating per save would litter the catalog.
 */
export async function provisionalItemFor(
	tx: Prisma.TransactionClient,
	orgId: string,
	description: string,
	cost: number,
	techId: string | null | undefined,
	code?: ProvisionalCode,
): Promise<string> {
	const name = description.trim();
	const existing = await tx.inventory_item.findFirst({
		where: { organization_id: orgId, provisional: true, name },
		select: { id: true, alt_ids: true },
	});
	if (existing) {
		// Reuse is by name, and generic names ("Fitting") collect unrelated parts. Only
		// a placeholder with no code yet takes one; piling several onto it would hand
		// every one of them to whichever item it is merged into.
		if (code && !(await provisionalHasCode(tx, orgId, existing.id, existing.alt_ids ?? []))) {
			await attachProvisionalCode(tx, orgId, existing.id, existing.alt_ids ?? [], code);
		}
		return existing.id;
	}

	const created = await tx.inventory_item.create({
		data: {
			organization_id: orgId,
			name,
			description: "",
			quantity: 0,
			cost,
			unit_price: cost,
			provisional: true,
			// Not `tech_submission`: the enum carries a value for this path, the
			// reconcile origin filter offers it, and attributing a receipt line to a
			// parts-request form sends the dispatcher to the wrong document.
			origin: "field_purchase",
			created_by_tech_id: techId ?? null,
			// Without a supplier the code has no vendor row to live on.
			...(code && !code.supplier_id && normalizeProductCode(code.product_code)
				? { alt_ids: [code.product_code.trim()] }
				: {}),
		},
		select: { id: true },
	});
	if (code?.supplier_id) await attachProvisionalCode(tx, orgId, created.id, [], code);
	return created.id;
}

async function provisionalHasCode(
	tx: Prisma.TransactionClient,
	orgId: string,
	itemId: string,
	altIds: string[],
): Promise<boolean> {
	if (altIds.some((a) => !!normalizeProductCode(a))) return true;
	const vendorRow = await tx.supplier_item.findFirst({
		where: { organization_id: orgId, inventory_item_id: itemId, vendor_sku_key: { not: null } },
		select: { id: true },
	});
	return !!vendorRow;
}
