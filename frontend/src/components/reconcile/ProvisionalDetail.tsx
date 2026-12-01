import { useState, type ReactNode } from "react";
import { Check, GitMerge, Trash2 } from "lucide-react";
import ConfirmDialog from "../ui/ConfirmDialog";
import UnitSelect from "../ui/forms/UnitSelect";
import CatalogChooser from "./CatalogChooser";
import EvidenceBlock from "./EvidenceBlock";
import PaneHeader from "./PaneHeader";
import VerdictCards, { type Verdict } from "./VerdictCards";
import { ActionError, Field, OriginChip } from "./reconcileUi";
import { BTN_PRIMARY, lineCountLabel, moneyRound } from "./reconcileFormat";
import {
	useApproveItemMutation,
	useMergeItemMutation,
	useRejectItemMutation,
} from "../../hooks/useInventory";
import { useToast } from "../ui/useToast";
import { errorMessage } from "../../util/util";
import { DEFAULT_UNIT_CODE, formatQty, normalizeUnitCode, type UnitCode } from "../../lib/units";
import type { ReconcileProvisionalRow } from "../../api/inventory";

const INPUT =
	"h-9 w-full rounded border border-border-input bg-base px-2.5 text-sm text-text-primary transition-colors focus:border-primary focus:outline-none disabled:opacity-60";
// Resting fill is bg-base because this now sits inside an error-toned block, and
// the old hover:bg-error-bg was the button's own resting colour — no feedback.
const BTN_DANGER =
	"inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-error-border bg-base px-3 text-xs font-semibold text-error-text transition-colors duration-150 hover:enabled:bg-error-strong hover:enabled:text-on-primary disabled:cursor-not-allowed disabled:opacity-50";

const errText = (e: unknown) => (e ? errorMessage(e, "Something went wrong") : null);

const COST_GAP = "No cost basis — every margin on this part reads 100%.";
const THRESHOLD_GAP = "No reorder point — it never reaches the forecast.";

const CONSEQUENCES: Record<Verdict, string> = {
	catalog: "Merge it into the real part; its lines follow.",
	new: "Complete it and add it to the catalog.",
	not_stock: "Remove it from the catalog.",
};

/**
 * Settling one under-specified item row: header, the evidence, then "What is
 * this?" - a duplicate of a real part (merge), a new part (complete and adopt),
 * or not a stock part at all (reject). Adopting is permanent in the sense that
 * matters: the row leaves this surface, so whatever is wrong with it then is what
 * the catalog keeps. Hence unit on the form - it used to offer cost and a reorder
 * point while silently locking in the wrong unit.
 */
export default function ProvisionalDetail({
	row,
	onSettled,
}: {
	row: ReconcileProvisionalRow;
	onSettled: () => void;
}) {
	const toast = useToast();
	const adopt = useApproveItemMutation();
	const merge = useMergeItemMutation();
	const reject = useRejectItemMutation();

	const [cost, setCost] = useState(row.cost != null ? String(row.cost) : "");
	const [unit, setUnit] = useState<UnitCode>(
		normalizeUnitCode(row.unit) ?? DEFAULT_UNIT_CODE
	);
	const [threshold, setThreshold] = useState(
		row.low_stock_threshold != null ? String(row.low_stock_threshold) : ""
	);
	const [qty, setQty] = useState("0");
	const [location, setLocation] = useState("");
	// What the merge dialog folds into.
	const [mergeInto, setMergeInto] = useState<{ id: string; name: string } | null>(null);
	const [confirm, setConfirm] = useState<"merge" | "reject" | null>(null);

	const busy = adopt.isPending || merge.isPending || reject.isPending;
	const costGap = row.cost == null;
	const thresholdGap = row.low_stock_threshold == null;

	/**
	 * Cost cannot be skipped: with no cost basis the item reads as free to
	 * weighted average cost and shows 100% margin on every line billing it. The
	 * server refuses it too; blocking here only saves the round trip.
	 */
	const costValue = cost.trim() === "" ? null : Number(cost);
	const costOk = costValue !== null && Number.isFinite(costValue) && costValue >= 0;

	/**
	 * What rejecting costs, said before the click instead of in the dialog after
	 * it: the line count is the one fact that decides whether it is safe. The
	 * server unlinks those lines, so they come back as an unmapped name.
	 */
	const rejectImpact =
		row.lines > 0
			? `${lineCountLabel(row.lines)} (${moneyRound(row.value)}) billing it today` +
				` ${row.lines === 1 ? "goes" : "go"} back to Unmapped names.`
			: "No live document bills it, so nothing else changes.";

	const missing = [costGap && "cost", thresholdGap && "reorder point"].filter(
		(g): g is string => Boolean(g)
	);

	function askMerge(target: { id: string; name: string }) {
		setMergeInto(target);
		setConfirm("merge");
	}

	async function onAdopt() {
		try {
			await adopt.mutateAsync({
				itemId: row.item_id,
				...(costOk ? { cost: costValue } : {}),
				unit,
				...(threshold.trim() === ""
					? {}
					: { low_stock_threshold: Number(threshold) }),
				...(location.trim() === "" ? {} : { location: location.trim() }),
				...(Number(qty) > 0 ? { initial_warehouse_qty: Number(qty) } : {}),
			});
			toast.success(`"${row.name}" is in the catalog.`);
			onSettled();
		} catch {
			// Surfaced through adopt.error.
		}
	}

	async function onMerge() {
		if (!mergeInto) return;
		try {
			await merge.mutateAsync({ itemId: row.item_id, targetId: mergeInto.id });
			toast.success(`Folded "${row.name}" into ${mergeInto.name}.`);
			setConfirm(null);
			onSettled();
		} catch {
			// Surfaced through merge.error inside the dialog.
		}
	}

	async function onReject() {
		try {
			await reject.mutateAsync(row.item_id);
			toast.success(`Rejected "${row.name}".`);
			setConfirm(null);
			onSettled();
		} catch {
			// Surfaced through reject.error inside the dialog.
		}
	}

	const gapNote = (text: string) => <p className="text-[11px] text-warning-text">{text}</p>;

	const costField = (
		<Field
			label="Cost per unit"
			hint={costGap ? "Required" : undefined}
			htmlFor="adopt-cost"
		>
			<input
				id="adopt-cost"
				type="number"
				min={0}
				step="0.01"
				value={cost}
				disabled={busy}
				onChange={(e) => setCost(e.target.value)}
				className={INPUT}
			/>
			{costGap && gapNote(COST_GAP)}
		</Field>
	);
	const thresholdField = (
		<Field label="Reorder point" htmlFor="adopt-threshold">
			<input
				id="adopt-threshold"
				type="number"
				min={0}
				step="0.01"
				value={threshold}
				disabled={busy}
				onChange={(e) => setThreshold(e.target.value)}
				className={INPUT}
			/>
			{thresholdGap && gapNote(THRESHOLD_GAP)}
		</Field>
	);

	function body(v: Verdict): ReactNode {
		switch (v) {
			case "catalog":
				// Outline, not primary: every merge asks first, so the button is not the
				// one-click finish a primary promises.
				return (
					<CatalogChooser
						suggestions={row.suggestions}
						picker={{
							id: "reconcile-merge-target",
							ariaLabel: `Merge ${row.name} into`,
							excludeId: row.item_id,
							excludeProvisional: true,
							placeholder: "Search for the real item…",
						}}
						busy={busy}
						primary={false}
						commitIcon={<GitMerge size={12} />}
						commitLabel={(name) =>
							name ? `Merge into ${name}` : "Merge into this"
						}
						onCommit={askMerge}
					/>
				);
			case "new":
				return (
					<div className="space-y-3">
						{/* Every field, every row, same place: hiding the filled ones meant
						    adopting a price nobody could see. Catalog facts, then the
						    opening stock. */}
						<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
							{costField}
							<Field label="Unit of measure" htmlFor="adopt-unit">
								<UnitSelect
									id="adopt-unit"
									value={unit}
									onChange={setUnit}
									disabled={busy}
								/>
							</Field>
							{thresholdField}
						</div>
						<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
							<Field label="Warehouse qty now" htmlFor="adopt-qty">
								<input
									id="adopt-qty"
									type="number"
									min={0}
									step="1"
									value={qty}
									disabled={busy}
									onChange={(e) => setQty(e.target.value)}
									className={INPUT}
								/>
							</Field>
							<div className="sm:col-span-2">
								<Field label="Location (optional)" htmlFor="adopt-location">
									<input
										id="adopt-location"
										type="text"
										value={location}
										disabled={busy}
										onChange={(e) =>
											setLocation(e.target.value.slice(0, 255))
										}
										placeholder="e.g. A42 - 325"
										className={INPUT}
									/>
								</Field>
							</div>
						</div>
						<button
							type="button"
							disabled={busy || !costOk}
							title={
								!costOk
									? "A cost is required to adopt an item"
									: undefined
							}
							onClick={() => void onAdopt()}
							className={BTN_PRIMARY}
						>
							<Check size={12} />
							Add to catalog
						</button>
						<ActionError error={adopt.error} />
					</div>
				);
			case "not_stock":
				// The only answer here that destroys a row, so it keeps the
				// error-toned block rather than the shape the reversible ones share.
				return (
					<div className="space-y-2">
						<div className="rounded-md border border-error-border bg-error-bg p-2.5">
							<p className="text-xs font-medium text-error-text">
								Removes “{row.name}” from the
								catalog. It cannot be undone.
							</p>
							<p className="mt-1 text-xs text-error-text">
								{rejectImpact}
							</p>
							<button
								type="button"
								disabled={busy}
								onClick={() => setConfirm("reject")}
								className={`mt-2.5 ${BTN_DANGER}`}
							>
								<Trash2 size={12} />
								Reject part
							</button>
						</div>
						<p className="text-[11px] text-text-muted">
							A real part already in the catalog under
							another name is a Merge, not a rejection.
						</p>
					</div>
				);
		}
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<PaneHeader
				name={row.name}
				chip={<OriginChip origin={row.origin} />}
				value={row.value}
				lines={row.lines}
				source={{ by: row.submitted_by?.name ?? null, at: row.created_at }}
				missing={missing}
			/>

			<div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
				<EvidenceBlock
					lineQuery={{ itemId: row.item_id }}
					unit={unit}
					purchases={row.field_purchases}
					extra={
						row.vehicle_stocks.length > 0
							? "On vehicles: " +
								row.vehicle_stocks
									.map(
										(vs) =>
											`${vs.vehicle.name} · ${formatQty(vs.qty_on_hand, unit)}`
									)
									.join(", ")
							: undefined
					}
				/>
				<VerdictCards consequences={CONSEQUENCES}>{body}</VerdictCards>
			</div>

			{/* Both of these end the row for good, so each asks first instead of firing
			    on the first click with nothing in between. */}
			<ConfirmDialog
				open={confirm === "merge"}
				title="Merge this part away?"
				body={
					<>
						Every line pointing at <strong>{row.name}</strong>{" "}
						will point at <strong>{mergeInto?.name}</strong>{" "}
						instead, and this row is removed. It cannot be
						undone.
					</>
				}
				confirmLabel="Merge"
				pending={merge.isPending}
				error={errText(merge.error)}
				onConfirm={() => void onMerge()}
				onCancel={() => setConfirm(null)}
			/>
			<ConfirmDialog
				open={confirm === "reject"}
				title="Reject this part?"
				body={
					<>
						<strong>{row.name}</strong> is removed from the
						catalog.
						{row.lines > 0 && (
							<>
								{" "}
								{lineCountLabel(row.lines)} billing
								it {row.lines === 1 ? "goes" : "go"} back
								to Unmapped names.
							</>
						)}
					</>
				}
				confirmLabel="Reject"
				tone="destructive"
				pending={reject.isPending}
				error={errText(reject.error)}
				onConfirm={() => void onReject()}
				onCancel={() => setConfirm(null)}
			/>
		</div>
	);
}
