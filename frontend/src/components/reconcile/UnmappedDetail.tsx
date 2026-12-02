import { useState } from "react";
import { Link2, Plus, XCircle } from "lucide-react";
import CatalogChooser from "./CatalogChooser";
import EvidenceBlock from "./EvidenceBlock";
import PaneHeader from "./PaneHeader";
import VerdictCards, { type Verdict } from "./VerdictCards";
import { ActionError } from "./reconcileUi";
import { BTN_PRIMARY, lineCountLabel } from "./reconcileFormat";
import {
	useApplyLinkageMatchMutation,
	useCreateProvisionalItemMutation,
	useDismissUnmappedMutation,
} from "../../hooks/useInventory";
import { useToast } from "../ui/useToast";
import type { LinkageCandidate } from "../../api/inventory";

/**
 * Settling one unmapped name: header, the evidence, then "What is this?" with
 * three answers - already in the catalog, a new part, or not a stock part. The
 * third is a real answer rather than a postponement, which is why it is a card
 * of its own instead of an item in a menu.
 *
 * Remounted per row - the parent keys on the name - so a half-typed reason or a
 * chosen target never carries onto the next one.
 */
export default function UnmappedDetail({
	row,
	onSettled,
}: {
	row: LinkageCandidate;
	/** The row a decision settled is no longer the work; the queue moves on. */
	onSettled: () => void;
}) {
	const toast = useToast();
	const apply = useApplyLinkageMatchMutation();
	const create = useCreateProvisionalItemMutation();
	const dismiss = useDismissUnmappedMutation();

	const [reason, setReason] = useState("");
	// Both cards map through the one apply mutation; its error belongs to the card that fired it.
	const [mapFrom, setMapFrom] = useState<Verdict>("catalog");

	const busy = apply.isPending || create.isPending || dismiss.isPending;
	const lines = lineCountLabel(row.lines);
	const one = row.lines === 1;

	async function mapTo(itemId: string, label: string, from: Verdict) {
		setMapFrom(from);
		try {
			const updated = await apply.mutateAsync({
				name: row.name,
				inventory_item_id: itemId,
			});
			const moved = Object.values(updated).reduce((a, b) => a + b, 0);
			toast.success(`${lineCountLabel(moved)} now point at ${label}.`);
			onSettled();
		} catch {
			// Surfaced inline through apply.error; caught to avoid an unhandled rejection.
		}
	}

	/**
	 * Create-and-map in one action, or the row is a dead end: the dispatcher has
	 * to leave, create the item, and come back to find the row again. The item
	 * survives a failed map — it lands in the Needs detail tab — and the server
	 * folds by name, so a retry maps rather than duplicating.
	 */
	async function createAndMap() {
		try {
			const created = await create.mutateAsync({ name: row.name });
			await mapTo(created.id, created.name, "new");
		} catch {
			// Both mutations surface their own error.
		}
	}

	async function markNotStocked() {
		try {
			await dismiss.mutateAsync({
				name: row.name,
				reason: reason.trim() || undefined,
			});
			toast.success(
				`"${row.name}" will stay billable and stop being asked about.`
			);
			onSettled();
		} catch {
			// Surfaced through dismiss.error.
		}
	}

	const consequences: Record<Verdict, string> = {
		catalog: one
			? "Point this line at an existing part."
			: `Point these ${lines} at an existing part.`,
		new: `Add it to the catalog, then point ${one ? "this line" : "these lines"} at it.`,
		not_stock: `Keep the ${one ? "line" : "lines"} billable; stop asking about it.`,
	};

	function body(v: Verdict) {
		switch (v) {
			case "catalog":
				return (
					<div>
						<CatalogChooser
							suggestions={row.suggestions}
							picker={{
								id: "reconcile-map-target",
								ariaLabel: `Catalog item for ${row.name}`,
							}}
							busy={busy}
							primary
							commitIcon={<Link2 size={12} />}
							commitLabel={(name) =>
								name
									? `Point ${lines} at ${name}`
									: `Point ${lines} here`
							}
							onCommit={(c) =>
								void mapTo(c.id, c.name, "catalog")
							}
						/>
						<ActionError
							error={
								mapFrom === "catalog"
									? apply.error
									: null
							}
						/>
					</div>
				);
			case "new":
				return (
					<div className="space-y-2">
						<p className="text-xs text-text-secondary">
							It lands in Needs detail until it has a cost
							and unit.
						</p>
						<button
							type="button"
							disabled={busy}
							onClick={() => void createAndMap()}
							className={BTN_PRIMARY}
						>
							<Plus size={12} />
							Create part &amp; point {lines}
						</button>
						<ActionError
							error={
								create.error ??
								(mapFrom === "new"
									? apply.error
									: null)
							}
						/>
					</div>
				);
			case "not_stock":
				return (
					<div className="space-y-2">
						<input
							type="text"
							value={reason}
							maxLength={500}
							onChange={(e) => setReason(e.target.value)}
							placeholder="Why — e.g. subcontractor's own material"
							aria-label="Reason this part is never stocked"
							className="h-9 w-full rounded border border-border-input bg-base px-2.5 text-sm text-text-primary transition-colors placeholder:text-text-faint focus:border-primary focus:outline-none"
						/>
						<button
							type="button"
							disabled={busy}
							onClick={() => void markNotStocked()}
							className={BTN_PRIMARY}
						>
							<XCircle size={12} />
							Mark not stocked
						</button>
						<ActionError error={dismiss.error} />
					</div>
				);
		}
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<PaneHeader
				name={row.name}
				value={row.value}
				lines={row.lines}
				entities={row.entities}
			/>
			<div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
				<EvidenceBlock
					lineQuery={{ name: row.name }}
					purchases={row.field_purchases}
				/>
				<VerdictCards consequences={consequences}>{body}</VerdictCards>
			</div>
		</div>
	);
}
