import { describe, it, expect, vi, beforeEach } from "vitest";
import { checkInventoryDuplicates, foldItemName, getInventoryFieldValues } from "../inventoryController.js";

const mockDb = vi.hoisted(() => ({
	inventory_item: {
		findMany: vi.fn(),
		findFirst: vi.fn(),
	},
}));

vi.mock("../../db.js", () => ({ db: mockDb }));
vi.mock("../../lib/context.js", () => ({ getScopedDb: vi.fn(() => mockDb) }));

vi.mock("../../services/logger.js", () => ({
	logActivity: vi.fn().mockResolvedValue(undefined),
	buildChanges: vi.fn().mockReturnValue({}),
}));

vi.mock("../../services/appLogger.js", () => ({
	log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("../../services/lowStockAlerts.js", () => ({
	sendLowStockAlert: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("xlsx", () => ({
	default: {},
	read: vi.fn(),
	utils: {},
	write: vi.fn(),
}));

const item = (id: string, name: string, extra: Partial<{ sku: string; is_active: boolean; provisional: boolean }> = {}) => ({
	id,
	name,
	sku: extra.sku ?? null,
	is_active: extra.is_active ?? true,
	provisional: extra.provisional ?? false,
});

const EDIT_ID = "11111111-1111-4111-8111-111111111111";

describe("checkInventoryDuplicates", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockDb.inventory_item.findFirst.mockResolvedValue(null as never);
	});

	it("folds case and spacing for exact name matches", () => {
		expect(foldItemName("  Copper  Elbow 3/4 ")).toBe("copper elbow 3/4");
	});

	it("returns exact matches separately from similar ones", async () => {
		mockDb.inventory_item.findMany.mockResolvedValue([
			item("a", "copper elbow 3/4"),
			item("b", "Copper Elbow 3/4in"),
			item("c", "Filter 16x25"),
			item("d", "COPPER  ELBOW 3/4", { is_active: false }),
		] as never);

		const result = await checkInventoryDuplicates("org", {
			name: "Copper Elbow 3/4",
			sku: "",
			barcode: "",
		});

		expect(result.exact_name.map((m) => m.id).sort()).toEqual(["a", "d"]);
		expect(result.similar_name.map((m) => m.id)).toEqual(["b"]);
		expect(result.sku).toBeNull();
		expect(result.barcode).toBeNull();
	});

	it("excludes the item being edited from every lookup", async () => {
		mockDb.inventory_item.findMany.mockResolvedValue([] as never);

		await checkInventoryDuplicates("org", {
			name: "Filter",
			sku: "FLT-1",
			barcode: "012345678905",
			exclude_id: EDIT_ID,
		});

		expect(mockDb.inventory_item.findMany.mock.calls[0][0]).toMatchObject({
			where: { id: { not: EDIT_ID } },
		});
		for (const [args] of mockDb.inventory_item.findFirst.mock.calls) {
			expect(args).toMatchObject({ where: { id: { not: EDIT_ID } } });
		}
	});

	it("skips blank fields without querying", async () => {
		const result = await checkInventoryDuplicates("org", { name: "  ", sku: "", barcode: "" });

		expect(mockDb.inventory_item.findMany).not.toHaveBeenCalled();
		expect(mockDb.inventory_item.findFirst).not.toHaveBeenCalled();
		expect(result).toEqual({ exact_name: [], similar_name: [], sku: null, barcode: null });
	});

	it("matches SKU case-insensitively and barcode against alternate IDs", async () => {
		mockDb.inventory_item.findMany.mockResolvedValue([] as never);
		const skuHit = item("s", "Some part", { sku: "FLT-1" });
		const codeHit = item("b", "Other part");
		mockDb.inventory_item.findFirst
			.mockResolvedValueOnce(skuHit as never)
			.mockResolvedValueOnce(codeHit as never);

		const result = await checkInventoryDuplicates("org", {
			name: "x",
			sku: "flt-1",
			barcode: "ABC123",
		});

		expect(mockDb.inventory_item.findFirst.mock.calls[0][0]).toMatchObject({
			where: { sku: { equals: "flt-1", mode: "insensitive" } },
		});
		expect(mockDb.inventory_item.findFirst.mock.calls[1][0]).toMatchObject({
			where: { OR: expect.arrayContaining([{ alt_ids: { has: "ABC123" } }]) },
		});
		expect(result.sku).toEqual(skuHit);
		expect(result.barcode).toEqual(codeHit);
	});
});

describe("getInventoryFieldValues", () => {
	beforeEach(() => vi.clearAllMocks());

	it("returns trimmed, de-duplicated, sorted values for active catalog items", async () => {
		mockDb.inventory_item.findMany.mockResolvedValue([
			{ location: "Shelf B3" },
			{ location: " Bin A1 " },
			{ location: "Shelf B3 " },
			{ location: "  " },
		] as never);

		const values = await getInventoryFieldValues("org", "location");

		expect(values).toEqual(["Bin A1", "Shelf B3"]);
		expect(mockDb.inventory_item.findMany.mock.calls[0][0]).toMatchObject({
			where: { is_active: true, provisional: false, location: { not: null } },
			distinct: ["location"],
		});
	});
});
