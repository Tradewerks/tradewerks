/**
 * Mutation hooks are mocked with real React state, as in LineItemCard.test, so a
 * rejected call re-renders the component's own error UI instead of asserting
 * against a value baked in at mock time.
 */
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi, beforeEach } from "vitest";
import type { ReconcileQueue, ReconcileTarget } from "../../api/inventory";
import { TierChip } from "../../components/reconcile/reconcileUi";
import InventoryReconcilePage from "./InventoryReconcilePage";

const mockApply = vi.fn();
const mockBulk = vi.fn();
const mockCreateProvisional = vi.fn();
const mockDismiss = vi.fn();
const mockRestore = vi.fn();
const mockAdopt = vi.fn();
const mockMerge = vi.fn();
const mockReject = vi.fn();

/** Last options the page passed to the queue query — every filter is server-side. */
let lastQueryOpts: unknown;
/** Last key the drill-in asked for, which is how a row proves it can be settled. */
let lastLinesKey: unknown;
/** Last options the merge/map picker searched targets with. */
let lastTargetsOpts: unknown;
let queueData: ReconcileQueue | undefined;
let queueError = false;

const TARGETS: ReconcileTarget[] = [
	{
		id: "cat-1",
		name: "Compressor 2T",
		sku: "CMP-2T",
		unit: "each",
		cost: 180,
		provisional: false,
	},
	{ id: "cat-2", name: "Contactor", sku: null, unit: "each", cost: null, provisional: false },
];

/**
 * Mutation contract with live state, so pending/error UI actually re-renders.
 * Named as a hook because it is one: it runs inside the mocked hooks below and
 * holds their state.
 */
function useStubMutation(fn: (input: never) => Promise<unknown>) {
	const [error, setError] = useState<Error | null>(null);
	const [isPending, setIsPending] = useState(false);
	const call = async (input: never) => {
		setIsPending(true);
		setError(null);
		try {
			const result = await fn(input);
			setIsPending(false);
			return result;
		} catch (e) {
			setIsPending(false);
			const err = e instanceof Error ? e : new Error(String(e));
			setError(err);
			throw err;
		}
	};
	return { isPending, error, mutateAsync: call, mutate: (input: never) => void call(input) };
}

vi.mock("../../hooks/useInventory", () => ({
	useReconcileQueueQuery: (opts: unknown) => {
		lastQueryOpts = opts;
		return {
			data: queueError ? undefined : queueData,
			isLoading: false,
			isError: queueError,
		};
	},
	useReconcileLinesQuery: (key: unknown) => {
		lastLinesKey = key;
		return { data: { lines: [], total: 0 }, isLoading: false, isError: false };
	},
	useReconcileTargetsQuery: (opts: unknown) => {
		lastTargetsOpts = opts;
		return { data: TARGETS, isFetching: false };
	},
	// The picker declares both hooks and enables one by scope — hooks cannot be
	// conditional. This page is always the reconcile scope, so this stays empty.
	useCatalogSearchQuery: () => ({ data: [], isFetching: false }),
	useApplyLinkageMatchMutation: () => useStubMutation(mockApply),
	useApplyLinkageMatchBulkMutation: () => useStubMutation(mockBulk),
	useCreateProvisionalItemMutation: () => useStubMutation(mockCreateProvisional),
	useDismissUnmappedMutation: () => useStubMutation(mockDismiss),
	useRestoreUnmappedMutation: () => useStubMutation(mockRestore),
	useApproveItemMutation: () => useStubMutation(mockAdopt),
	useMergeItemMutation: () => useStubMutation(mockMerge),
	useRejectItemMutation: () => useStubMutation(mockReject),
}));

// UnitSelect reads org settings only to order the groups, and catalog order is
// its own documented fallback, so an undefined org is a valid state here.
vi.mock("../../hooks/useOrg", () => ({ useOrgSettings: () => ({ data: undefined }) }));

const emptyQueue: ReconcileQueue = {
	counts: [],
	coverage: { linked: 0, unmapped: 0, total: 0, pct: 100 },
	unmapped: [],
	unmapped_total: 0,
	unmapped_value: 0,
	provisional: [],
	provisional_total: 0,
	provisional_value: 0,
	dismissed: [],
};

const makeQueue = (overrides: Partial<ReconcileQueue> = {}): ReconcileQueue => ({
	...emptyQueue,
	...overrides,
});

const provisionalRow = (
	overrides: Partial<ReconcileQueue["provisional"][number]> = {}
): ReconcileQueue["provisional"][number] => ({
	item_id: "item-1",
	name: "Field Compressor",
	origin: "tech_submission",
	cost: null,
	unit_price: null,
	unit: "each",
	low_stock_threshold: null,
	created_at: "2026-08-19T00:00:00.000Z",
	submitted_by: { id: "tech-1", name: "Sam" },
	vehicle_stocks: [],
	lines: 2,
	value: 2400,
	suggestions: [],
	...overrides,
});

const unmappedRow = (
	overrides: Partial<ReconcileQueue["unmapped"][number]> = {}
): ReconcileQueue["unmapped"][number] => ({
	name: "Mystery Coil",
	entities: ["quote"],
	lines: 3,
	value: 480,
	match: null,
	suggestions: [],
	...overrides,
});

function renderPage(search = "") {
	return render(
		<MemoryRouter initialEntries={[`/dispatch/inventory/reconcile${search}`]}>
			<InventoryReconcilePage />
		</MemoryRouter>
	);
}

/** The confirm inside a dialog, not the trigger that opened it — same words. */
function dialogButton(title: string | RegExp, label: string) {
	return within(screen.getByRole("dialog", { name: title })).getByRole("button", {
		name: label,
	});
}

/** Opening a row is what the surface is for; every verb lives behind it. */
async function openRow(label: RegExp | string) {
	await userEvent.click(screen.getByRole("button", { name: label }));
}

async function pickFromCombobox(ariaLabel: string, optionName: string | RegExp) {
	await userEvent.click(screen.getByRole("combobox", { name: ariaLabel }));
	await userEvent.click(screen.getByRole("option", { name: optionName }));
}

beforeEach(() => {
	vi.clearAllMocks();
	mockApply.mockResolvedValue({ quote: 2, job: 1 });
	mockBulk.mockResolvedValue({ results: [{ name: "a", lines: 3 }], linked: 3 });
	mockCreateProvisional.mockResolvedValue({ id: "new-item", name: "Mystery Coil" });
	mockDismiss.mockResolvedValue(undefined);
	mockRestore.mockResolvedValue(undefined);
	mockAdopt.mockResolvedValue(undefined);
	mockMerge.mockResolvedValue(undefined);
	mockReject.mockResolvedValue(undefined);
	queueData = makeQueue();
	queueError = false;
	lastQueryOpts = undefined;
	lastLinesKey = undefined;
	lastTargetsOpts = undefined;
});

/** The open detail pane, found from its header's name. */
function pane(name: string) {
	return screen.getByRole("heading", { level: 2, name }).closest("header")!.parentElement!;
}

/** Buttons in the open pane wearing the solid primary fill (not a card's tint). */
function primaryButtons(name = "Mystery Coil") {
	return within(pane(name))
		.getAllByRole("button")
		.filter((b) => /(^|\s)bg-primary(\s|$)/.test(b.className));
}

async function chooseVerdict(label: RegExp) {
	await userEvent.click(screen.getByRole("radio", { name: label }));
}

describe("InventoryReconcilePage — provisional verbs", () => {
	test("adopt is blocked until a cost exists, then sends it with the unit", async () => {
		queueData = makeQueue({ provisional: [provisionalRow({ cost: null })] });
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);
		await chooseVerdict(/^New part/);

		const confirm = screen.getByRole("button", { name: "Add to catalog" });
		// A cost basis is the one thing that cannot be skipped: without it the item
		// reads as free to weighted average cost.
		expect(confirm).toBeDisabled();
		expect(confirm).toHaveAttribute("title", "A cost is required to adopt an item");

		await userEvent.type(screen.getByLabelText("Cost per unit"), "42.5");
		await userEvent.click(screen.getByRole("button", { name: "Add to catalog" }));

		// Unit travels with the adopt: it is the last chance to fix a tech-submitted
		// default before the row leaves this surface for good.
		expect(mockAdopt).toHaveBeenCalledWith({
			itemId: "item-1",
			cost: 42.5,
			unit: "each",
		});
	});

	test("adopt sends the threshold and opening quantity when they are filled in", async () => {
		queueData = makeQueue({ provisional: [provisionalRow({ cost: 12 })] });
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);
		await chooseVerdict(/^New part/);

		await userEvent.type(screen.getByLabelText("Reorder point"), "4");
		await userEvent.clear(screen.getByLabelText("Warehouse qty now"));
		await userEvent.type(screen.getByLabelText("Warehouse qty now"), "6");
		await userEvent.click(screen.getByRole("button", { name: "Add to catalog" }));

		expect(mockAdopt).toHaveBeenCalledWith({
			itemId: "item-1",
			cost: 12,
			unit: "each",
			low_stock_threshold: 4,
			initial_warehouse_qty: 6,
		});
	});

	test("adopt sends a typed location trimmed", async () => {
		queueData = makeQueue({ provisional: [provisionalRow({ cost: 12 })] });
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);
		await chooseVerdict(/^New part/);

		await userEvent.type(screen.getByLabelText("Location (optional)"), "  A42 - 325  ");
		await userEvent.click(screen.getByRole("button", { name: "Add to catalog" }));

		expect(mockAdopt).toHaveBeenCalledWith({
			itemId: "item-1",
			cost: 12,
			unit: "each",
			location: "A42 - 325",
		});
	});

	// A zero opening quantity is the common case and must not write a movement.
	test("adopt omits the opening quantity when it is left at zero", async () => {
		queueData = makeQueue({ provisional: [provisionalRow({ cost: 12 })] });
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);
		await chooseVerdict(/^New part/);

		await userEvent.click(screen.getByRole("button", { name: "Add to catalog" }));

		expect(mockAdopt).toHaveBeenCalledWith({
			itemId: "item-1",
			cost: 12,
			unit: "each",
		});
	});

	test("merge asks before folding the row away, then sends the chosen target", async () => {
		queueData = makeQueue({ provisional: [provisionalRow()] });
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);

		// "Already in catalog" is the default answer, so the merge picker is right there.
		await pickFromCombobox("Merge Field Compressor into", /Compressor 2T/);
		await userEvent.click(screen.getByRole("button", { name: "Merge into Compressor 2T" }));

		// Choosing a target must not write anything on its own.
		expect(mockMerge).not.toHaveBeenCalled();
		await userEvent.click(dialogButton("Merge this part away?", "Merge"));
		expect(mockMerge).toHaveBeenCalledWith({ itemId: "item-1", targetId: "cat-1" });
	});

	test("a suggestion's merge opens the confirm naming it, and nothing on the card is primary", async () => {
		const similar = {
			inventory_item_id: "cat-9",
			name: "Compressor 2 Ton",
			sku: "CMP-2TON",
			tier: "similar" as const,
		};
		queueData = makeQueue({
			provisional: [provisionalRow({ suggestions: [similar] })],
		});
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);

		// Merge always confirms first, so no button on this card wears the primary fill.
		expect(primaryButtons("Field Compressor")).toEqual([]);

		const group = screen.getByRole("group", { name: /Suggested matches/ });
		await userEvent.click(within(group).getByRole("radio", { name: /Compressor 2 Ton/ }));
		expect(mockMerge).not.toHaveBeenCalled();
		await userEvent.click(
			screen.getByRole("button", { name: "Merge into Compressor 2 Ton" })
		);
		expect(mockMerge).not.toHaveBeenCalled();

		const dialog = screen.getByRole("dialog", { name: "Merge this part away?" });
		expect(within(dialog).getByText("Compressor 2 Ton")).toBeInTheDocument();
		await userEvent.click(dialogButton("Merge this part away?", "Merge"));
		expect(mockMerge).toHaveBeenCalledWith({ itemId: "item-1", targetId: "cat-9" });
	});

	// The merge refuses a provisional target, so the picker must not offer one.
	test("the merge picker asks only for real catalog parts, never this row", async () => {
		queueData = makeQueue({ provisional: [provisionalRow()] });
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);

		expect(lastTargetsOpts).toMatchObject({
			excludeId: "item-1",
			excludeProvisional: true,
		});
	});

	// Reject needs a confirmation before it fires: the click destroys the row,
	// with nothing to catch a misclick in between.
	test("reject asks first, then needs no payload beyond the item", async () => {
		queueData = makeQueue({ provisional: [provisionalRow()] });
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);
		await chooseVerdict(/^Not a stock part/);

		// No input on this card, so the choice hands focus to the one action.
		const reject = screen.getByRole("button", { name: "Reject part" });
		expect(reject).toHaveFocus();
		await userEvent.click(reject);
		expect(mockReject).not.toHaveBeenCalled();

		await userEvent.click(dialogButton("Reject this part?", "Reject"));
		expect(mockReject).toHaveBeenCalledWith("item-1");
	});

	// Rejecting unlinks the item's lines server-side, so the card says where
	// they go before the click.
	test("the reject card says the lines go back to Unmapped names", async () => {
		queueData = makeQueue({ provisional: [provisionalRow()] });
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);
		await chooseVerdict(/^Not a stock part/);

		const p = pane("Field Compressor");
		expect(within(p).getByText(/a Merge, not a rejection/)).toBeInTheDocument();
		expect(within(p).getByText(/2 lines \(.+\) billing it today go back to Unmapped names\./))
			.toBeInTheDocument();
	});

	test("surfaces the server's refusal instead of failing silently", async () => {
		queueData = makeQueue({ provisional: [provisionalRow({ cost: 5 })] });
		mockAdopt.mockRejectedValueOnce(
			new Error(
				"Validation failed: cost is required to adopt an item into the catalog"
			)
		);
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);
		await chooseVerdict(/^New part/);

		await userEvent.click(screen.getByRole("button", { name: "Add to catalog" }));

		expect(
			await screen.findByText(
				"Validation failed: cost is required to adopt an item into the catalog"
			)
		).toBeInTheDocument();
	});

	test("shows where the row came from, rather than guessing at a submitter", () => {
		queueData = makeQueue({
			provisional: [
				provisionalRow({
					item_id: "a",
					name: "Tech Part",
					origin: "tech_submission",
				}),
				provisionalRow({
					item_id: "b",
					name: "Desk Part",
					origin: "dispatch_quick_add",
					submitted_by: null,
				}),
			],
		});
		renderPage("?tab=detail");

		expect(screen.getByText("Tech submission")).toBeInTheDocument();
		// Used to read "Submitted by unknown" for every dispatch quick-add.
		expect(screen.getByText("Dispatch quick-add")).toBeInTheDocument();
	});

	test("names the gaps that keep the row off the catalog", async () => {
		queueData = makeQueue({
			provisional: [provisionalRow({ cost: null, low_stock_threshold: null })],
		});
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);

		// Short form in the header, the reason beside the field that fills it.
		expect(screen.getByText("Missing: cost · reorder point")).toBeInTheDocument();
		await chooseVerdict(/^New part/);
		expect(
			screen.getByText(/every margin on this part reads 100%/)
		).toBeInTheDocument();
		expect(screen.getByText(/never reaches the forecast/)).toBeInTheDocument();
	});

	test("the new-part form shows every field, filled ones included, with nothing folded away", async () => {
		queueData = makeQueue({
			provisional: [provisionalRow({ cost: 12, low_stock_threshold: null })],
		});
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);
		expect(screen.getByText("Missing: reorder point")).toBeInTheDocument();
		await chooseVerdict(/^New part/);

		// A cost already on the part is shown, so nobody adopts a price they never saw.
		expect(screen.getByLabelText("Cost per unit")).toHaveValue(12);
		expect(screen.getByLabelText("Unit of measure")).toBeInTheDocument();
		expect(screen.getByLabelText("Reorder point")).toBeInTheDocument();
		expect(screen.getByLabelText("Warehouse qty now")).toBeInTheDocument();
		expect(screen.getByLabelText("Location (optional)")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "More details" })).not.toBeInTheDocument();
	});

	test("lists vehicle stock as one line of evidence", async () => {
		queueData = makeQueue({
			provisional: [
				provisionalRow({
					vehicle_stocks: [
						{
							qty_on_hand: 3,
							vehicle: { id: "v2", name: "Van 2" },
						},
						{
							qty_on_hand: 1,
							vehicle: { id: "v5", name: "Van 5" },
						},
					],
				}),
			],
		});
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);

		expect(
			screen.getByText(/^On vehicles: Van 2 · 3 \S+, Van 5 · 1 \S+$/)
		).toBeInTheDocument();
	});

	// Review Focus 5: a choice made on one row never carries onto the next.
	test("j after choosing New part opens the next row on the default, focusing nothing", async () => {
		queueData = makeQueue({
			provisional: [
				provisionalRow({ item_id: "a", name: "Field Compressor" }),
				provisionalRow({ item_id: "b", name: "Desk Coil" }),
			],
		});
		renderPage("?tab=detail");
		await openRow(/Field Compressor/);
		await chooseVerdict(/^New part/);
		(document.activeElement as HTMLElement).blur();
		expect(document.activeElement).toBe(document.body);

		await userEvent.keyboard("j");

		expect(
			screen.getByRole("heading", { level: 2, name: "Desk Coil" })
		).toBeInTheDocument();
		expect(screen.getByRole("radio", { name: /^Already in catalog/ })).toHaveAttribute(
			"aria-checked",
			"true"
		);
		expect(
			screen.queryByRole("button", { name: "Add to catalog" })
		).not.toBeInTheDocument();
		expect(document.activeElement).toBe(document.body);
	});

	test("every filter is a query param, so the browser never filters rows itself", () => {
		queueData = makeQueue({ provisional: [provisionalRow()] });
		renderPage("?tab=detail&origin=tech_submission&sort=lines_desc&q=comp");

		expect(lastQueryOpts).toMatchObject({
			includeDismissed: false,
			origin: "tech_submission",
			search: "comp",
			sort: "lines_desc",
		});
	});
});

describe("InventoryReconcilePage — unmapped verbs", () => {
	test("map points every line with that name at the chosen item", async () => {
		queueData = makeQueue({ unmapped: [unmappedRow()], unmapped_total: 1 });
		renderPage();
		await openRow(/Mystery Coil/);

		await pickFromCombobox("Catalog item for Mystery Coil", /Contactor/);
		await userEvent.click(screen.getByRole("button", { name: "Point 3 lines at Contactor" }));

		expect(mockApply).toHaveBeenCalledWith({
			name: "Mystery Coil",
			inventory_item_id: "cat-2",
		});
	});

	// Both cards share one apply mutation; a failed map on one card must not
	// read as a failure of the other card's action.
	test("a failed map stays on the card that fired it", async () => {
		mockApply.mockRejectedValueOnce(new Error("Map refused"));
		queueData = makeQueue({ unmapped: [unmappedRow()], unmapped_total: 1 });
		renderPage();
		await openRow(/Mystery Coil/);

		await pickFromCombobox("Catalog item for Mystery Coil", /Contactor/);
		await userEvent.click(screen.getByRole("button", { name: "Point 3 lines at Contactor" }));
		expect(await screen.findByText("Map refused")).toBeInTheDocument();

		await chooseVerdict(/^New part/);
		expect(screen.queryByText("Map refused")).not.toBeInTheDocument();
	});

	test("the suggestion is shown as an item, not pre-loaded into the picker", async () => {
		const match = {
			inventory_item_id: "cat-1",
			name: "Compressor 2T",
			sku: "CMP-2T",
			tier: "case_insensitive" as const,
		};
		queueData = makeQueue({
			unmapped: [unmappedRow({ match, suggestions: [match] })],
			unmapped_total: 1,
		});
		renderPage();
		await openRow(/Mystery Coil/);

		// Accepting a machine guess must look different from making a choice: the
		// match reason ("Name match") stays visible so accepting isn't mistaken
		// for a decision the dispatcher made themselves.
		expect(screen.getByText("CMP-2T")).toBeInTheDocument();
		expect(screen.getAllByText("Name match").length).toBeGreaterThan(0);
		expect(screen.getByRole("radio", { name: /Compressor 2T/ })).not.toBeChecked();
		expect(screen.getByRole("button", { name: "Point 3 lines here" })).toBeDisabled();

		// Choosing it writes nothing; the one commit button names what it will do.
		await userEvent.click(screen.getByRole("radio", { name: /Compressor 2T/ }));
		expect(mockApply).not.toHaveBeenCalled();
		await userEvent.click(
			screen.getByRole("button", { name: "Point 3 lines at Compressor 2T" })
		);

		expect(mockApply).toHaveBeenCalledWith({
			name: "Mystery Coil",
			inventory_item_id: "cat-1",
		});
	});

	// Otherwise the row is a dead end: leave, create the item, come back, find it.
	test("create & map makes the item and maps in one action", async () => {
		queueData = makeQueue({ unmapped: [unmappedRow()], unmapped_total: 1 });
		renderPage();
		await openRow(/Mystery Coil/);

		await userEvent.click(screen.getByRole("radio", { name: /^New part/ }));
		expect(
			screen.getByText("It lands in Needs detail until it has a cost and unit.")
		).toBeInTheDocument();
		await userEvent.click(
			screen.getByRole("button", { name: "Create part & point 3 lines" })
		);

		expect(mockCreateProvisional).toHaveBeenCalledWith({ name: "Mystery Coil" });
		expect(mockApply).toHaveBeenCalledWith({
			name: "Mystery Coil",
			inventory_item_id: "new-item",
		});
	});

	test("marking a name not stocked is a verb of its own, and records the reason", async () => {
		queueData = makeQueue({ unmapped: [unmappedRow()], unmapped_total: 1 });
		renderPage();
		await openRow(/Mystery Coil/);

		await userEvent.click(screen.getByRole("radio", { name: /^Not a stock part/ }));
		// The column existed and was always empty: nothing ever collected a reason.
		await userEvent.type(
			screen.getByLabelText("Reason this part is never stocked"),
			"Sub's own material"
		);
		await userEvent.click(screen.getByRole("button", { name: "Mark not stocked" }));

		expect(mockDismiss).toHaveBeenCalledWith({
			name: "Mystery Coil",
			reason: "Sub's own material",
		});
	});

	test("suggestions sit under a labelled heading; the pane's one primary is the commit", async () => {
		const exact = {
			inventory_item_id: "cat-1",
			name: "Compressor 2T",
			sku: "CMP-2T",
			tier: "exact" as const,
		};
		const similar = { ...exact, inventory_item_id: "cat-3", name: "Compressor 3T", tier: "similar" as const };
		queueData = makeQueue({
			unmapped: [unmappedRow({ match: exact, suggestions: [exact, similar] })],
			unmapped_total: 1,
		});
		renderPage();
		await openRow(/Mystery Coil/);

		const group = screen.getByRole("group", { name: /Suggested matches/ });
		expect(within(group).getAllByRole("radio")).toHaveLength(2);
		// Even an exact hit waits for the dispatcher to choose it.
		expect(within(group).getByRole("radio", { name: /Compressor 2T/ })).not.toBeChecked();
		expect(screen.getByText("Or search the catalog")).toBeInTheDocument();

		const commit = screen.getByRole("button", { name: "Point 3 lines here" });
		expect(primaryButtons()).toEqual([commit]);
	});

	test("searching replaces a chosen suggestion, so only one part is ever picked", async () => {
		const similar = {
			inventory_item_id: "cat-1",
			name: "Compressor 2T",
			sku: "CMP-2T",
			tier: "similar" as const,
		};
		queueData = makeQueue({
			unmapped: [unmappedRow({ suggestions: [similar] })],
			unmapped_total: 1,
		});
		renderPage();
		await openRow(/Mystery Coil/);

		await userEvent.click(screen.getByRole("radio", { name: /Compressor 2T/ }));
		await pickFromCombobox("Catalog item for Mystery Coil", /Contactor/);

		expect(screen.getByRole("radio", { name: /Compressor 2T/ })).not.toBeChecked();
		await userEvent.click(screen.getByRole("button", { name: "Point 3 lines at Contactor" }));
		expect(mockApply).toHaveBeenCalledWith({
			name: "Mystery Coil",
			inventory_item_id: "cat-2",
		});
	});

	test("shows each name's value, which is what the ranking is on", () => {
		queueData = makeQueue({
			unmapped: [
				unmappedRow({ name: "Compressor", value: 2400, lines: 1 }),
				unmappedRow({ name: "Grommet", value: 36, lines: 9 }),
			],
			unmapped_total: 2,
			unmapped_value: 2436,
		});
		renderPage();

		expect(screen.getByText("$2,400")).toBeInTheDocument();
		expect(screen.getByText("$36")).toBeInTheDocument();
	});

	// A capped list that reads as the whole backlog is worse than no list.
	test("discloses that the list is truncated", () => {
		queueData = makeQueue({
			unmapped: [unmappedRow()],
			unmapped_total: 87,
			unmapped_value: 5000,
		});
		renderPage();

		expect(screen.getByText("Showing 1 of 87")).toBeInTheDocument();
	});

	test("says how deep the provisional backlog is, and asks the server for more", async () => {
		queueData = makeQueue({
			provisional: [provisionalRow()],
			provisional_total: 87,
			provisional_value: 9000,
		});
		renderPage("?tab=detail");

		expect(screen.getByText("Showing 1 of 87")).toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Load more" }));

		// The server honours limit on this half now, so a deeper page is a
		// deeper answer rather than the same 50 rows again.
		expect(lastQueryOpts).toMatchObject({ limit: 100 });
	});

	test("stays quiet about truncation when nothing is truncated", () => {
		queueData = makeQueue({ unmapped: [unmappedRow()], unmapped_total: 1 });
		renderPage();

		expect(screen.queryByText(/Showing 1 of/)).not.toBeInTheDocument();
		expect(screen.getByText("1 total")).toBeInTheDocument();
	});

	test("opening a row asks for the documents billing it", async () => {
		queueData = makeQueue({ unmapped: [unmappedRow()], unmapped_total: 1 });
		renderPage();
		await openRow(/Mystery Coil/);

		expect(lastLinesKey).toEqual({
			name: "Mystery Coil",
			foldedName: undefined,
			itemId: undefined,
		});
	});
});

describe("InventoryReconcilePage — bulk accept", () => {
	const exact = (name: string, value: number) =>
		unmappedRow({
			name,
			value,
			match: { inventory_item_id: `id-${name}`, name, sku: null, tier: "exact" },
		});

	test("offers only the exact matches, and asks before rewriting them", async () => {
		queueData = makeQueue({
			unmapped: [
				exact("Compressor 2T", 2400),
				exact("Contactor", 100),
				// A folded-name hit is a guess somebody should read, not bulk-accept.
				unmappedRow({
					name: "coil",
					match: {
						inventory_item_id: "cat-9",
						name: "Coil",
						sku: null,
						tier: "case_insensitive",
					},
				}),
			],
			unmapped_total: 3,
		});
		renderPage();

		await userEvent.click(screen.getByRole("button", { name: "Accept all 2" }));
		expect(mockBulk).not.toHaveBeenCalled();

		await userEvent.click(dialogButton(/Accept 2 exact matches/, "Accept all 2"));

		expect(mockBulk).toHaveBeenCalledWith({
			pairs: [
				{ name: "Compressor 2T", inventory_item_id: "id-Compressor 2T" },
				{ name: "Contactor", inventory_item_id: "id-Contactor" },
			],
		});
	});

	test("stays hidden when nothing matches exactly", () => {
		queueData = makeQueue({ unmapped: [unmappedRow()], unmapped_total: 1 });
		renderPage();

		expect(
			screen.queryByRole("button", { name: /Accept all/ })
		).not.toBeInTheDocument();
	});
});

describe("InventoryReconcilePage — dismissed names", () => {
	test("asks the server for them only on the tab that shows them", async () => {
		renderPage();
		expect(lastQueryOpts).toMatchObject({ includeDismissed: false });

		await userEvent.click(screen.getByRole("button", { name: /Not stocked/ }));

		expect(lastQueryOpts).toMatchObject({ includeDismissed: true });
	});

	test("names who decided and when, and offers a way back", async () => {
		queueData = makeQueue({
			dismissed: [
				{
					folded_name: "trip charge",
					decided_at: "2026-08-20T12:00:00.000Z",
					decided_by: { id: "d1", name: "Dana" },
					reason: "Never stocked",
				},
			],
		});
		renderPage("?tab=intentional");
		await openRow(/trip charge/);

		// Both the row and the pane attribute the decision.
		expect(screen.getAllByText(/Dana/)).toHaveLength(2);
		expect(screen.getByText(/Marked not stocked by/)).toBeInTheDocument();
		expect(screen.getByText("Never stocked")).toBeInTheDocument();
		// Folded, so one decision covers every casing the lines were written in.
		expect(lastLinesKey).toEqual({
			name: undefined,
			foldedName: "trip charge",
			itemId: undefined,
		});

		await userEvent.click(screen.getByRole("button", { name: "Reopen" }));

		expect(mockRestore).toHaveBeenCalledWith({ name: "trip charge" });
	});
});

describe("TierChip", () => {
	test("a similar-name tier reads 'Similar name' and is never the success style", () => {
		render(<TierChip tier="similar" />);

		const chip = screen.getByText("Similar name").closest("span");
		expect(chip?.className).toContain("info");
		expect(chip?.className).not.toContain("success");
	});
});

describe("InventoryReconcilePage — list chip and hint", () => {
	const similar = {
		inventory_item_id: "cat-9",
		name: "Compressor 2 Ton",
		sku: "CMP-2TON",
		tier: "similar" as const,
	};

	test("a Needs-detail row with a suggestion wears a Possible duplicate chip", () => {
		queueData = makeQueue({ provisional: [provisionalRow({ suggestions: [similar] })] });
		renderPage("?tab=detail");

		const chip = screen.getByText("Possible duplicate").closest("span");
		expect(chip?.className).toContain("info");
	});

	test("a Needs-detail row with no suggestion has no chip", () => {
		queueData = makeQueue({ provisional: [provisionalRow()] });
		renderPage("?tab=detail");

		expect(screen.getByText(/Field Compressor/)).toBeInTheDocument();
		expect(screen.queryByText("Possible duplicate")).not.toBeInTheDocument();
	});
});

describe("InventoryReconcilePage — the strip", () => {
	test("leads with coverage and the money behind the backlog", () => {
		queueData = makeQueue({
			coverage: { linked: 80, unmapped: 20, total: 100, pct: 80 },
			unmapped: [unmappedRow()],
			unmapped_total: 1,
			unmapped_value: 480,
			// The row on screen carries 100 while the backlog behind it carries
			// 2400, so a strip that sums what it renders reads 580 and fails.
			provisional: [provisionalRow({ value: 100 })],
			provisional_total: 1,
			provisional_value: 2400,
		});
		renderPage();

		expect(screen.getByText("80%")).toBeInTheDocument();
		expect(screen.getByText("of 100 material lines")).toBeInTheDocument();
		// Both row kinds contribute: 480 unmapped + 2400 sitting on half-items.
		expect(screen.getByText("$2,880")).toBeInTheDocument();
	});

	// "100% of 0 lines mapped" reported an org with no material billing as a pass.
	test("declines to call an empty org fully covered", () => {
		queueData = makeQueue();
		renderPage();

		expect(screen.getByText("No material lines yet")).toBeInTheDocument();
		expect(screen.queryByText("100%")).not.toBeInTheDocument();
	});

	test("reads an empty queue as done rather than as broken", () => {
		queueData = makeQueue();
		renderPage();

		expect(
			screen.getByText("Every material line points at a catalog item")
		).toBeInTheDocument();
	});

	// The old surface rendered 0% coverage and "every line points at an item" when
	// the request failed, which is a lie rather than a loading state.
	test("says the queue failed instead of reporting it as clean", () => {
		queueError = true;
		renderPage();

		expect(screen.getByText("Could not load the queue")).toBeInTheDocument();
		expect(
			screen.queryByText("Every material line points at a catalog item")
		).not.toBeInTheDocument();
	});
});

describe("InventoryReconcilePage — filtered vs empty", () => {
	test("a search that hides everything does not read as a clean catalog", () => {
		queueData = makeQueue();
		renderPage("?q=compressor");

		expect(screen.getByText("Nothing matches these filters")).toBeInTheDocument();
		expect(
			screen.queryByText("Every material line points at a catalog item")
		).not.toBeInTheDocument();
	});
});
