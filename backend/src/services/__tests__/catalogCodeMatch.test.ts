import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Prisma } from "../../../generated/prisma/client.js";
import { matchCatalogByCode } from "../catalogCodeMatch.js";

// Each tier is one query. Rows are returned per-tier so a test can say which
// tiers "hit" and assert how many round-trips happened.
const tx = {
	supplier_item: { findMany: vi.fn() },
	inventory_item: { findMany: vi.fn() },
	$queryRaw: vi.fn(),
};
const client = tx as unknown as Prisma.TransactionClient;

// inventory_item.findMany serves both barcode and alt_id tiers; route by where.
const itemRows = { barcode: [] as unknown[], alt: [] as unknown[] };

beforeEach(() => {
	vi.clearAllMocks();
	itemRows.barcode = [];
	itemRows.alt = [];
	tx.supplier_item.findMany.mockResolvedValue([]);
	tx.$queryRaw.mockResolvedValue([]);
	tx.inventory_item.findMany.mockImplementation(
		async (args: { where: Record<string, unknown> }) =>
			"barcode" in args.where ? itemRows.barcode : itemRows.alt,
	);
});

describe("matchCatalogByCode", () => {
	it("vendor_sku tier wins when supplier known", async () => {
		tx.supplier_item.findMany.mockResolvedValue([
			{ vendor_sku_key: "P100", inventory_item_id: "A" },
		]);
		tx.$queryRaw.mockResolvedValue([{ id: "B", code_key: "P100" }]);
		const m = await matchCatalogByCode(client, "org", "sup", ["P100"]);
		expect(m.get("P100")).toEqual({
			inventory_item_id: "A",
			tier: "vendor_sku",
		});
		expect(tx.$queryRaw).not.toHaveBeenCalled();
	});

	it("skips vendor_sku tier without supplier", async () => {
		tx.supplier_item.findMany.mockResolvedValue([
			{ vendor_sku_key: "P100", inventory_item_id: "A" },
		]);
		tx.$queryRaw.mockResolvedValue([{ id: "B", code_key: "P100" }]);
		const m = await matchCatalogByCode(client, "org", null, ["P100"]);
		expect(tx.supplier_item.findMany).not.toHaveBeenCalled();
		expect(m.get("P100")).toEqual({ inventory_item_id: "B", tier: "sku" });
	});

	it("barcode tier uses UPC/EAN padding", async () => {
		itemRows.barcode = [{ id: "U", barcode: "036000291452" }];
		const m = await matchCatalogByCode(client, "org", null, [
			"0036000291452",
		]);
		expect(m.get("0036000291452")).toEqual({
			inventory_item_id: "U",
			tier: "barcode",
		});
		const where = tx.inventory_item.findMany.mock.calls[0][0].where;
		expect(where.barcode.in).toEqual(
			expect.arrayContaining(["0036000291452", "036000291452"]),
		);
	});

	it("ambiguous tier yields no match and does not fall through", async () => {
		tx.$queryRaw.mockResolvedValue([
			{ id: "B1", code_key: "AMBIG1" },
			{ id: "B2", code_key: "AMBIG1" },
		]);
		itemRows.alt = [{ id: "C", alt_ids: ["AMBIG1"] }];
		const m = await matchCatalogByCode(client, "org", null, ["AMBIG1"]);
		expect(m.has("AMBIG1")).toBe(false);
		// alt_id tier had nothing left to look up
		expect(
			tx.inventory_item.findMany.mock.calls.some(
				([a]) => !("barcode" in a.where),
			),
		).toBe(false);
	});

	it("excludes provisional and inactive items", async () => {
		await matchCatalogByCode(client, "org", "sup", [
			"P100",
			"123456789012",
		]);
		const si = tx.supplier_item.findMany.mock.calls[0][0].where;
		expect(si.inventory_item).toEqual({
			is_active: true,
			provisional: false,
		});
		expect(si.organization_id).toBe("org");
		for (const [a] of tx.inventory_item.findMany.mock.calls) {
			expect(a.where).toMatchObject({
				organization_id: "org",
				is_active: true,
				provisional: false,
			});
		}
		// raw sku query carries the same filters in its SQL text
		const sql = (tx.$queryRaw.mock.calls[0][0] as string[]).join("?");
		expect(sql).toContain("is_active = true");
		expect(sql).toContain("provisional = false");
	});

	it("normalized vendor_sku matches across formatting", async () => {
		tx.supplier_item.findMany.mockResolvedValue([
			{ vendor_sku_key: "AB123", inventory_item_id: "A" },
		]);
		const m = await matchCatalogByCode(client, "org", "sup", ["ab 12-3"]);
		expect(
			tx.supplier_item.findMany.mock.calls[0][0].where.vendor_sku_key,
		).toEqual({
			in: ["AB123"],
		});
		expect(m.get("AB123")).toEqual({
			inventory_item_id: "A",
			tier: "vendor_sku",
		});
	});

	it("matches alt_ids by normalized comparison", async () => {
		itemRows.alt = [{ id: "C", alt_ids: ["ab-123", "zzz"] }];
		const m = await matchCatalogByCode(client, "org", null, ["AB 123"]);
		expect(m.get("AB123")).toEqual({
			inventory_item_id: "C",
			tier: "alt_id",
		});
	});

	it("matches duplicate codes on every line", async () => {
		tx.supplier_item.findMany.mockResolvedValue([
			{ vendor_sku_key: "X1", inventory_item_id: "A" },
		]);
		const m = await matchCatalogByCode(client, "org", "sup", ["X1", "X1"]);
		expect(m.size).toBe(1);
		expect(tx.supplier_item.findMany).toHaveBeenCalledTimes(1);
		expect(
			tx.supplier_item.findMany.mock.calls[0][0].where.vendor_sku_key.in,
		).toEqual(["X1"]);
	});

	it("ignores codes that normalize to null", async () => {
		const m = await matchCatalogByCode(client, "org", "sup", [
			"--",
			null,
			undefined,
		]);
		expect(m.size).toBe(0);
		expect(tx.supplier_item.findMany).not.toHaveBeenCalled();
		expect(tx.inventory_item.findMany).not.toHaveBeenCalled();
		expect(tx.$queryRaw).not.toHaveBeenCalled();
	});

	it("sku SQL keeps a real backslash in the regex (matches the index)", async () => {
		await matchCatalogByCode(client, "org", null, ["P100"]);
		const sql = (tx.$queryRaw.mock.calls[0][0] as string[]).join("");
		const expr = String.raw`regexp_replace(upper(sku), '[\s./-]', '', 'g')`;
		expect(sql).toContain(expr);
		expect(sql.split(expr).length - 1).toBe(2);
	});
});
