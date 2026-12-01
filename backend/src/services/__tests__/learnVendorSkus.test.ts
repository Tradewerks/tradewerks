import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Prisma } from "../../../generated/prisma/client.js";
import { learnVendorSkus } from "../learnVendorSkus.js";

const ORG = "org-1";
const SUPPLIER = "sup-1";

const tx = {
	supplier_item: { findFirst: vi.fn(), createMany: vi.fn(), updateMany: vi.fn() },
};
const client = tx as unknown as Prisma.TransactionClient;

// The learner asks who already owns this code at the supplier (by key); the write
// itself is insert-or-skip, then fill-if-empty, so a row for this supplier + item
// (`link`) decides what createMany reports.
let owner: { inventory_item_id: string } | null;
let link: { id: string; vendor_sku: string | null } | null;

const manual = (code: string | null, item: string | null) => ({
	product_code: code,
	inventory_item_id: item,
	match_source: "manual" as const,
});

beforeEach(() => {
	vi.clearAllMocks();
	owner = null;
	link = null;
	tx.supplier_item.findFirst.mockImplementation(async () => owner);
	tx.supplier_item.createMany.mockImplementation(async () => ({ count: link ? 0 : 1 }));
	tx.supplier_item.updateMany.mockImplementation(async () => ({
		count: link && !link.vendor_sku ? 1 : 0,
	}));
});

describe("learnVendorSkus", () => {
	it("creates supplier_item with vendor_sku when absent", async () => {
		await learnVendorSkus(client, ORG, SUPPLIER, [manual(" ab-12 ", "item-1")]);

		expect(tx.supplier_item.createMany).toHaveBeenCalledTimes(1);
		const call = tx.supplier_item.createMany.mock.calls[0][0];
		expect(call.skipDuplicates).toBe(true);
		const data = call.data[0];
		expect(data).toMatchObject({
			organization_id: ORG,
			supplier_id: SUPPLIER,
			inventory_item_id: "item-1",
			vendor_sku: "ab-12",
			vendor_sku_key: "AB12",
		});
		expect("is_preferred" in data).toBe(false);
		expect(tx.supplier_item.updateMany).not.toHaveBeenCalled();
	});

	it("fills empty vendor_sku on existing row", async () => {
		link = { id: "si-1", vendor_sku: null };
		await learnVendorSkus(client, ORG, SUPPLIER, [manual("AB12", "item-1")]);

		expect(tx.supplier_item.updateMany).toHaveBeenCalledWith({
			where: {
				organization_id: ORG,
				supplier_id: SUPPLIER,
				inventory_item_id: "item-1",
				OR: [{ vendor_sku: null }, { vendor_sku: "" }],
			},
			data: { vendor_sku: "AB12", vendor_sku_key: "AB12" },
		});
	});

	it("never overwrites a different vendor_sku (fill only touches empty rows)", async () => {
		link = { id: "si-1", vendor_sku: "OLD-1" };
		await learnVendorSkus(client, ORG, SUPPLIER, [manual("NEW-2", "item-1")]);

		// The fill is scoped to an empty vendor_sku, so a row that already has one is
		// never matched by the update - not merely skipped by a prior read.
		const where = tx.supplier_item.updateMany.mock.calls[0][0].where;
		expect(where.OR).toEqual([{ vendor_sku: null }, { vendor_sku: "" }]);
		expect(await tx.supplier_item.updateMany.mock.results[0].value).toEqual({ count: 0 });
	});

	it("a row created concurrently does not abort the approval (skipDuplicates)", async () => {
		// Another approval inserted the row between our owner read and our write:
		// createMany reports 0 instead of throwing P2002.
		link = { id: "si-race", vendor_sku: "AB12" };
		await expect(
			learnVendorSkus(client, ORG, SUPPLIER, [manual("AB12", "item-1")]),
		).resolves.toBeUndefined();
		expect(tx.supplier_item.createMany.mock.calls[0][0].skipDuplicates).toBe(true);
	});

	it("learning skips code owned by another item", async () => {
		owner = { inventory_item_id: "item-OTHER" };
		await expect(
			learnVendorSkus(client, ORG, SUPPLIER, [manual("AB12", "item-1")]),
		).resolves.toBeUndefined();

		expect(tx.supplier_item.createMany).not.toHaveBeenCalled();
		expect(tx.supplier_item.updateMany).not.toHaveBeenCalled();
	});

	it("only manual lines with code and item teach", async () => {
		await learnVendorSkus(client, ORG, SUPPLIER, [
			{ product_code: "A1", inventory_item_id: "item-1", match_source: "vendor_sku" },
			{ product_code: "A2", inventory_item_id: "item-2", match_source: "barcode" },
			{ product_code: "A3", inventory_item_id: "item-3", match_source: "declined" },
			{ product_code: "A4", inventory_item_id: "item-4", match_source: null },
			manual(null, "item-5"),
			manual("--", "item-6"),
			manual("A7", null),
		]);

		expect(tx.supplier_item.findFirst).not.toHaveBeenCalled();
		expect(tx.supplier_item.createMany).not.toHaveBeenCalled();
		expect(tx.supplier_item.updateMany).not.toHaveBeenCalled();
	});

	it("teaches an item once when two lines carry the same code", async () => {
		await learnVendorSkus(client, ORG, SUPPLIER, [manual("AB-12", "item-1"), manual("ab12", "item-1")]);
		expect(tx.supplier_item.createMany).toHaveBeenCalledTimes(1);
	});
});
