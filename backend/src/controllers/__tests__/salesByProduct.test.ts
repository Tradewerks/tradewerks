import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockDb } = vi.hoisted(() => {
	const $extends = vi.fn();
	const mockDb = { $extends, $queryRaw: vi.fn() };
	$extends.mockReturnValue(mockDb);
	return { mockDb };
});

vi.mock("../../db.js", () => ({ db: mockDb }));

vi.mock("../../lib/context.js", () => ({
	getScopedDb: vi.fn(() => mockDb),
	getUserContext: vi.fn(() => ({ dispatcherId: "d1" })),
}));

import { getSalesByProduct } from "../reportsController.js";

const raw = mockDb.$queryRaw as ReturnType<typeof vi.fn>;
const rawSql = () => (raw.mock.calls[0][0] as string[]).join("");

const row = (o: Record<string, unknown>) => ({
	itemId: "i1",
	itemName: "Item",
	unitsSold: 1,
	invoiceCount: 1,
	grossRevenue: 0,
	discount: 0,
	cost: null,
	lastSold: new Date("2026-10-01"),
	wacLines: 1,
	fallbackLines: 0,
	noCostLines: 0,
	...o,
});

beforeEach(() => vi.clearAllMocks());

describe("getSalesByProduct", () => {
	it("counts issued invoices only and prorates the invoice discount per line", async () => {
		raw.mockResolvedValueOnce([]);
		await getSalesByProduct(undefined, undefined, "org1");
		const sql = rawSql();
		expect(sql).toContain("i.status NOT IN ('Draft', 'Void')");
		expect(sql).toContain("ili.total / NULLIF(i.subtotal, 0) * COALESCE(i.discount_amount, 0)");
		expect(sql).toContain("ili.inventory_item_id IS NOT NULL");
	});

	it("costs each line at WAC as of its sale date and caps by top revenue", async () => {
		raw.mockResolvedValueOnce([]);
		await getSalesByProduct(undefined, undefined, "org1");
		const sql = rawSql();
		// The shared COGS fragment arrives as an interpolated Prisma.Sql value.
		const fragments = raw.mock.calls[0].slice(1) as { sql?: string }[];
		expect(fragments.some((v) => v?.sql?.includes("receipt_wac AS ("))).toBe(true);
		expect(sql).toContain("rw.created_at <= sl.sold_at");
		expect(sql).toMatch(/ORDER BY "grossRevenue" DESC, ii\.id\s+LIMIT/);
	});

	it("computes net, profit and margin, null when cost is unknown; highest net first", async () => {
		raw.mockResolvedValueOnce([
			row({ itemId: "a", grossRevenue: 100, discount: 10, cost: 30 }),
			row({ itemId: "b", grossRevenue: 200, discount: 0, cost: null }),
			row({ itemId: "c", grossRevenue: 0, discount: 0, cost: 5 }),
		]);
		const { rows: res } = await getSalesByProduct(undefined, undefined, "org1");
		expect(res.map((r) => r.id)).toEqual(["b", "a", "c"]);
		expect(res[1]).toMatchObject({ netRevenue: 90, grossProfit: 60, marginPct: 66.67 });
		expect(res[0]).toMatchObject({ netRevenue: 200, grossProfit: null, marginPct: null });
		expect(res[2]).toMatchObject({ netRevenue: 0, grossProfit: -5, marginPct: null });
	});

	it("leaves profit unknown when any line is unpriced, so it can't inflate the margin", async () => {
		raw.mockResolvedValueOnce([
			row({ grossRevenue: 195, cost: 48, wacLines: 1, noCostLines: 1 }),
		]);
		const { rows: res } = await getSalesByProduct(undefined, undefined, "org1");
		expect(res[0]).toMatchObject({ costCoverage: "Partial", cost: 48, grossProfit: null, marginPct: null });
	});

	it.each([
		["Full", { wacLines: 2 }],
		["Estimated", { wacLines: 1, fallbackLines: 1 }],
		["Partial", { wacLines: 1, noCostLines: 1 }],
		["No Cost Data", { wacLines: 0, noCostLines: 2 }],
	])("labels cost coverage %s", async (label, counts) => {
		raw.mockResolvedValueOnce([row(counts)]);
		const { rows: res } = await getSalesByProduct(undefined, undefined, "org1");
		expect(res[0].costCoverage).toBe(label);
	});
});
