import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Prisma } from "../../../generated/prisma/client.js";
import { resolveLineMatches, rematchLines } from "../resolveLineMatches.js";
import { replaceLinesSchema } from "../../lib/validate/fieldPurchases.js";

const mockMatch = vi.fn();
vi.mock("../catalogCodeMatch.js", () => ({
	matchCatalogByCode: (...args: unknown[]) => mockMatch(...args),
}));

const tx = {} as Prisma.TransactionClient;
const A = "item-a";
const B = "item-b";
const run = (
	lines: Parameters<typeof resolveLineMatches>[3],
	provisional: string[] = [],
) => resolveLineMatches(tx, "org-1", "sup-1", lines, new Set(provisional));

beforeEach(() => {
	vi.clearAllMocks();
	mockMatch.mockResolvedValue(new Map());
});

describe("resolveLineMatches", () => {
	it("declined, no item -> declined", async () => {
		const [r] = await run([{ product_code: "AB1", declined_code_match: true }]);
		expect(r).toEqual({ inventory_item_id: null, match_source: "declined" });
	});

	it("declined, item picked -> manual, matcher not consulted for that line", async () => {
		const [r] = await run([
			{ product_code: "AB1", inventory_item_id: A, declined_code_match: true },
		]);
		expect(r).toEqual({ inventory_item_id: A, match_source: "manual" });
		expect(mockMatch).not.toHaveBeenCalled();
	});

	it("declined + provisional item sent -> declined (item kept)", async () => {
		const [r] = await run(
			[{ product_code: "AB1", inventory_item_id: "prov", declined_code_match: true }],
			["prov"],
		);
		expect(r).toEqual({ inventory_item_id: "prov", match_source: "declined" });
		expect(mockMatch).not.toHaveBeenCalled();
	});

	it("sent item equals matcher result -> that tier", async () => {
		mockMatch.mockResolvedValue(new Map([["AB1", { inventory_item_id: A, tier: "sku" }]]));
		const [r] = await run([{ product_code: "ab-1", inventory_item_id: A }]);
		expect(r).toEqual({ inventory_item_id: A, match_source: "sku" });
	});

	it("edited code with stale item becomes manual", async () => {
		mockMatch.mockResolvedValue(new Map([["AB2", { inventory_item_id: B, tier: "barcode" }]]));
		const [r] = await run([{ product_code: "AB2", inventory_item_id: A }]);
		expect(r).toEqual({ inventory_item_id: A, match_source: "manual" });
	});

	it("no item sent, unique hit -> linked with tier", async () => {
		mockMatch.mockResolvedValue(
			new Map([["AB1", { inventory_item_id: A, tier: "vendor_sku" }]]),
		);
		const [r] = await run([{ product_code: "AB1" }]);
		expect(r).toEqual({ inventory_item_id: A, match_source: "vendor_sku" });
	});

	it("no item, no hit -> null/null", async () => {
		const [r] = await run([{ product_code: "AB1" }]);
		expect(r).toEqual({ inventory_item_id: null, match_source: null });
	});

	it("provisional item sent + unique hit -> replaced by real item with tier", async () => {
		mockMatch.mockResolvedValue(new Map([["AB1", { inventory_item_id: A, tier: "alt_id" }]]));
		const [r] = await run([{ product_code: "AB1", inventory_item_id: "prov" }], ["prov"]);
		expect(r).toEqual({ inventory_item_id: A, match_source: "alt_id" });
	});

	it("provisional item sent, no hit -> kept, not claimed as manual", async () => {
		const [r] = await run([{ product_code: "AB1", inventory_item_id: "prov" }], ["prov"]);
		expect(r).toEqual({ inventory_item_id: "prov", match_source: null });
	});

	it("no code: item -> manual, none -> null", async () => {
		const rs = await run([{ inventory_item_id: A }, {}, { product_code: "--" }]);
		expect(rs).toEqual([
			{ inventory_item_id: A, match_source: "manual" },
			{ inventory_item_id: null, match_source: null },
			{ inventory_item_id: null, match_source: null },
		]);
		expect(mockMatch).not.toHaveBeenCalled();
	});

	it("calls the matcher once per save with every code", async () => {
		await run([{ product_code: "A1" }, { product_code: "B2" }, { product_code: "C3", declined_code_match: true }]);
		expect(mockMatch).toHaveBeenCalledTimes(1);
		expect(mockMatch.mock.calls[0][3]).toEqual(["A1", "B2"]);
	});

	describe("resave of a code-tier link that lost its hit", () => {
		const runWithPrior = (
			lines: Parameters<typeof resolveLineMatches>[3],
			prior: Parameters<typeof resolveLineMatches>[5],
		) => resolveLineMatches(tx, "org-1", "sup-1", lines, new Set(), prior);

		it("is cleared, not promoted to manual", async () => {
			const [r] = await runWithPrior(
				[{ product_code: "FIX-VSKU-1", inventory_item_id: A }],
				[{ product_code: "FIX-VSKU-1", inventory_item_id: A, match_source: "vendor_sku" }],
			);
			expect(r).toEqual({ inventory_item_id: null, match_source: null });
		});

		it("matches prior by normalized code", async () => {
			const [r] = await runWithPrior(
				[{ product_code: "fix vsku 1", inventory_item_id: A }],
				[{ product_code: "FIX-VSKU-1", inventory_item_id: A, match_source: "barcode" }],
			);
			expect(r).toEqual({ inventory_item_id: null, match_source: null });
		});

		it("takes the code's new answer when it now finds another item", async () => {
			mockMatch.mockResolvedValue(new Map([["AB1", { inventory_item_id: B, tier: "sku" }]]));
			const [r] = await runWithPrior(
				[{ product_code: "AB1", inventory_item_id: A }],
				[{ product_code: "AB1", inventory_item_id: A, match_source: "vendor_sku" }],
			);
			expect(r).toEqual({ inventory_item_id: B, match_source: "sku" });
		});

		it("a prior manual pick on the same code + item stays manual", async () => {
			const [r] = await runWithPrior(
				[{ product_code: "AB1", inventory_item_id: A }],
				[{ product_code: "AB1", inventory_item_id: A, match_source: "manual" }],
			);
			expect(r).toEqual({ inventory_item_id: A, match_source: "manual" });
		});

		it("an edited code with the old item is still manual", async () => {
			const [r] = await runWithPrior(
				[{ product_code: "AB2", inventory_item_id: A }],
				[{ product_code: "AB1", inventory_item_id: A, match_source: "vendor_sku" }],
			);
			expect(r).toEqual({ inventory_item_id: A, match_source: "manual" });
		});

		it("is multiset-safe: one prior code-tier line clears one resent line, not two", async () => {
			const rs = await runWithPrior(
				[
					{ product_code: "AB1", inventory_item_id: A },
					{ product_code: "AB1", inventory_item_id: A },
				],
				[
					{ product_code: "AB1", inventory_item_id: A, match_source: "vendor_sku" },
					{ product_code: "AB1", inventory_item_id: A, match_source: "manual" },
				],
			);
			expect(rs).toEqual([
				{ inventory_item_id: null, match_source: null },
				{ inventory_item_id: A, match_source: "manual" },
			]);
		});

		it("two prior code-tier lines with one code clear both resent lines", async () => {
			const prior = { product_code: "AB1", inventory_item_id: A, match_source: "alt_id" as const };
			const rs = await runWithPrior(
				[
					{ product_code: "AB1", inventory_item_id: A },
					{ product_code: "AB1", inventory_item_id: A },
				],
				[prior, prior],
			);
			expect(rs).toEqual([
				{ inventory_item_id: null, match_source: null },
				{ inventory_item_id: null, match_source: null },
			]);
		});

		describe("twins (one code on two lines)", () => {
			const tier = (description: string) => ({
				product_code: "AB1",
				inventory_item_id: A,
				match_source: "vendor_sku" as const,
				description,
			});
			const manual = (description: string, item = A) => ({
				product_code: "AB1",
				inventory_item_id: item,
				match_source: "manual" as const,
				description,
			});
			const sent = (description: string, item = A, code = "AB1") => ({
				product_code: code,
				inventory_item_id: item,
				description,
			});

			it("a manual twin listed first keeps its own line manual", async () => {
				const rs = await runWithPrior(
					[sent("Hand picked"), sent("Auto linked")],
					[manual("Hand picked"), tier("Auto linked")],
				);
				expect(rs).toEqual([
					{ inventory_item_id: A, match_source: "manual" },
					{ inventory_item_id: null, match_source: null },
				]);
			});

			it("reordered twins follow their description, not their position", async () => {
				const rs = await runWithPrior(
					[sent("Auto linked"), sent("Hand picked")],
					[manual("Hand picked"), tier("Auto linked")],
				);
				expect(rs).toEqual([
					{ inventory_item_id: null, match_source: null },
					{ inventory_item_id: A, match_source: "manual" },
				]);
			});

			it("identical twins with a line inserted above pair by rank among twins", async () => {
				const rs = await runWithPrior(
					[sent("New", B, "ZZ9"), sent("Cap"), sent("Cap")],
					[manual("Cap"), tier("Cap")],
				);
				// Same description and no position hit: sent order takes prior order.
				expect(rs).toEqual([
					{ inventory_item_id: B, match_source: "manual" },
					{ inventory_item_id: A, match_source: "manual" },
					{ inventory_item_id: null, match_source: null },
				]);
			});

			it("twin A kept the stale item, twin B was hand-picked to another item", async () => {
				mockMatch.mockResolvedValue(new Map([["AB1", { inventory_item_id: B, tier: "sku" }]]));
				const rs = await runWithPrior(
					[sent("Cap"), sent("Cap", "item-z")],
					[tier("Cap"), tier("Cap")],
				);
				expect(rs).toEqual([
					{ inventory_item_id: B, match_source: "sku" },
					{ inventory_item_id: "item-z", match_source: "manual" },
				]);
			});

			it("one twin's code edited: that twin is manual, the other is cleared", async () => {
				const rs = await runWithPrior(
					[sent("Cap", A, "AB2"), sent("Cap")],
					[tier("Cap"), tier("Cap")],
				);
				expect(rs).toEqual([
					{ inventory_item_id: A, match_source: "manual" },
					{ inventory_item_id: null, match_source: null },
				]);
			});

			it("the result does not depend on which twin the client lists first", async () => {
				const prior = [manual("Left"), tier("Right")];
				const ab = await runWithPrior([sent("Left"), sent("Right")], prior);
				const ba = await runWithPrior([sent("Right"), sent("Left")], prior);
				expect(ab).toEqual([ba[1], ba[0]]);
			});
		});
	});

	it("client cannot claim a tier: match_source is stripped by lineSchema", () => {
		const out = replaceLinesSchema.parse({
			lines: [
				{
					description: "Fitting",
					quantity: 1,
					unit_price: 1,
					product_code: " AB1 ",
					declined_code_match: true,
					match_source: "sku",
				},
			],
		});
		expect(out.lines[0]).not.toHaveProperty("match_source");
		expect(out.lines[0]).toMatchObject({ product_code: "AB1", declined_code_match: true });
	});
});

describe("rematchLines", () => {
	type Row = {
		id: string;
		product_code: string | null;
		inventory_item_id: string | null;
		match_source: string | null;
		description: string;
		unit_price: number;
		disposition: "receive" | "non_stock" | null;
		inventory_item: { provisional: boolean } | null;
	};
	const row = (over: Partial<Row> = {}): Row => ({
		id: "l1",
		product_code: "FIX-VSKU-1",
		inventory_item_id: null,
		match_source: null,
		description: "Run capacitor",
		unit_price: 12.5,
		disposition: null,
		inventory_item: null,
		...over,
	});
	function fakeTx(rows: Row[], status = "draft") {
		const update = vi.fn();
		const findMany = vi.fn(async () => rows);
		const findFirst = vi.fn(async () => ({ status, technician_id: "tech-1" }));
		const item = {
			findFirst: vi.fn(async () => null),
			create: vi.fn(async () => ({ id: "prov-new" })),
			update: vi.fn(),
		};
		const supplierItem = {
			findFirst: vi.fn(async () => null),
			createMany: vi.fn(async () => ({ count: 1 })),
			updateMany: vi.fn(async () => ({ count: 0 })),
		};
		return {
			update,
			findMany,
			item,
			supplierItem,
			tx: {
				field_purchase: { findFirst },
				field_purchase_line: { findMany, update },
				inventory_item: item,
				supplier_item: supplierItem,
			} as unknown as Prisma.TransactionClient,
		};
	}

	it("linking a supplier links a vendor_sku-only code", async () => {
		const f = fakeTx([row()]);
		mockMatch.mockResolvedValue(
			new Map([["FIXVSKU1", { inventory_item_id: A, tier: "vendor_sku" }]]),
		);
		const n = await rematchLines(f.tx, "org-1", "p1", "sup-1");
		expect(n).toBe(1);
		expect(f.update).toHaveBeenCalledWith({
			where: { id: "l1" },
			data: { inventory_item_id: A, match_source: "vendor_sku" },
		});
		expect(mockMatch.mock.calls[0][2]).toBe("sup-1");
	});

	it("re-match clears a link that lost its unique hit, touching nothing else", async () => {
		const f = fakeTx([row({ inventory_item_id: A, match_source: "vendor_sku" })]);
		const n = await rematchLines(f.tx, "org-1", "p1", "sup-2");
		expect(n).toBe(1);
		expect(f.update).toHaveBeenCalledWith({
			where: { id: "l1" },
			data: { inventory_item_id: null, match_source: null },
		});
	});

	it("a receive line that lost its hit falls back to a code-carrying provisional", async () => {
		const f = fakeTx([
			row({ inventory_item_id: A, match_source: "vendor_sku", disposition: "receive" }),
		]);
		expect(await rematchLines(f.tx, "org-1", "p1", "sup-2")).toBe(1);
		expect(f.item.create).toHaveBeenCalledTimes(1);
		expect(f.item.create.mock.calls[0]![0]).toMatchObject({
			data: {
				organization_id: "org-1",
				name: "Run capacitor",
				cost: 12.5,
				provisional: true,
				origin: "field_purchase",
				created_by_tech_id: "tech-1",
			},
		});
		// The code rides on the new supplier's vendor row, as a save would put it.
		expect(f.supplierItem.createMany.mock.calls[0]![0]).toMatchObject({
			data: [
				{
					supplier_id: "sup-2",
					inventory_item_id: "prov-new",
					vendor_sku: "FIX-VSKU-1",
					vendor_sku_key: "FIXVSKU1",
				},
			],
		});
		expect(f.update).toHaveBeenCalledWith({
			where: { id: "l1" },
			data: { inventory_item_id: "prov-new", match_source: null },
		});
	});

	it("a non-receive line that lost its hit is just cleared", async () => {
		const f = fakeTx([
			row({ inventory_item_id: A, match_source: "vendor_sku", disposition: "non_stock" }),
		]);
		await rematchLines(f.tx, "org-1", "p1", "sup-2");
		expect(f.item.create).not.toHaveBeenCalled();
		expect(f.update).toHaveBeenCalledWith({
			where: { id: "l1" },
			data: { inventory_item_id: null, match_source: null },
		});
	});

	it("barcode-tier link survives a supplier change", async () => {
		const f = fakeTx([row({ inventory_item_id: A, match_source: "barcode" })]);
		mockMatch.mockResolvedValue(
			new Map([["FIXVSKU1", { inventory_item_id: A, tier: "barcode" }]]),
		);
		expect(await rematchLines(f.tx, "org-1", "p1", "sup-2")).toBe(0);
		expect(f.update).not.toHaveBeenCalled();
	});

	it("only asks for lines that are not manual or declined", async () => {
		const f = fakeTx([]);
		await rematchLines(f.tx, "org-1", "p1", "sup-1");
		const where = (f.findMany.mock.calls[0] as unknown as [{ where: unknown }])[0].where;
		expect(where).toMatchObject({
			field_purchase_id: "p1",
			product_code: { not: null },
			OR: [
				{ match_source: null },
				{ match_source: { in: ["vendor_sku", "barcode", "sku", "alt_id"] } },
			],
		});
	});

	it("approved, rejected and second-signoff purchases are not re-matched", async () => {
		for (const status of ["approved", "rejected", "pending_second_signoff"]) {
			const f = fakeTx([row()], status);
			expect(await rematchLines(f.tx, "org-1", "p1", "sup-1")).toBe(0);
			expect(f.findMany).not.toHaveBeenCalled();
			expect(f.update).not.toHaveBeenCalled();
		}
	});

	it("a line on a provisional placeholder is replaced by a unique hit, else left", async () => {
		const prov = row({ inventory_item_id: "prov", inventory_item: { provisional: true } });
		const f = fakeTx([prov, { ...prov, id: "l2", product_code: "ZZ9" }]);
		mockMatch.mockResolvedValue(
			new Map([["FIXVSKU1", { inventory_item_id: A, tier: "sku" }]]),
		);
		expect(await rematchLines(f.tx, "org-1", "p1", "sup-1")).toBe(1);
		expect(f.update).toHaveBeenCalledTimes(1);
		expect(f.update).toHaveBeenCalledWith({
			where: { id: "l1" },
			data: { inventory_item_id: A, match_source: "sku" },
		});
	});

	it("a null-source line on a real item is a prior human link and is left alone", async () => {
		const f = fakeTx([row({ inventory_item_id: B })]);
		mockMatch.mockResolvedValue(
			new Map([["FIXVSKU1", { inventory_item_id: A, tier: "sku" }]]),
		);
		expect(await rematchLines(f.tx, "org-1", "p1", "sup-1")).toBe(0);
		expect(f.update).not.toHaveBeenCalled();
	});

	it("null supplier is passed through (barcode/sku tiers still apply)", async () => {
		const f = fakeTx([row()]);
		await rematchLines(f.tx, "org-1", "p1", null);
		expect(mockMatch.mock.calls[0][2]).toBeNull();
	});
});
