import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronUp, FileWarning } from "lucide-react";
import { useReconcileLinesQuery } from "../../hooks/useInventory";
import { formatQty } from "../../lib/units";
import { PurchaseOriginLinks } from "./reconcileUi";
import {
	COL_LABEL,
	FOCUS_RING,
	documentHref,
	documentLabel,
	lineCountLabel,
	money,
	shortDate,
} from "./reconcileFormat";
import type { ReconcileLineRow, ReconcilePurchaseOrigin } from "../../api/inventory";

const SUMMARY_SIZE = 3;
// A row is ~24px and the "Show all" row ~40px, so hiding one or two lines behind
// it saves nothing (or 8px) and costs a click. Collapse only from here up.
const SHOW_ALL_UP_TO = 5;

const MORE_ROW = `mt-2 flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-border px-2.5 text-xs transition-colors duration-150 ease-out hover:border-primary-border hover:bg-surface-raised ${FOCUS_RING}`;

/**
 * What the dispatcher reads before answering: where the part was bought, and the
 * documents that bill it. Biggest lines first - the money decides how much care
 * the answer needs - cut to three only past five, and "Show all" lengthens the same list rather than
 * swapping in a wide table that scrolled sideways in the pane.
 */
export default function EvidenceBlock({
	lineQuery,
	unit,
	purchases,
	extra,
}: {
	lineQuery: { name?: string; itemId?: string };
	unit?: string;
	purchases?: ReconcilePurchaseOrigin[];
	/** One more evidence line, e.g. vehicle stock for a Needs-detail part. */
	extra?: ReactNode;
}) {
	const [expanded, setExpanded] = useState(false);
	const { data, isLoading, isError } = useReconcileLinesQuery(lineQuery);

	const lines = data?.lines ?? [];
	const total = data?.total ?? lines.length;
	const ranked = [...lines].sort((a, b) => b.value - a.value);
	const canExpand = total > SHOW_ALL_UP_TO;
	const open = expanded && canExpand;
	const shown = open || !canExpand ? ranked : ranked.slice(0, SUMMARY_SIZE);
	const hidden = total - Math.min(SUMMARY_SIZE, lines.length);
	// Only summable when every line came back; a capped list would understate it.
	const hiddenValue =
		canExpand && lines.length === total
			? ranked.slice(SUMMARY_SIZE).reduce((sum, l) => sum + l.value, 0)
			: null;
	const ready = !isLoading && !isError;

	const count = !canExpand
		? lineCountLabel(total)
		: !open
			? `Top ${SUMMARY_SIZE} of ${lineCountLabel(total)}`
			: lines.length < total
				? `${lines.length} of ${lineCountLabel(total)}`
				: `All ${lineCountLabel(total)}`;

	return (
		<>
			<PurchaseOriginLinks purchases={purchases} />
			{extra && <div className="px-3 py-2 text-xs text-text-muted">{extra}</div>}

			<section aria-label="Lines billing this part" className="px-3 py-2">
				<div className="flex items-baseline gap-2">
					<h3 className={COL_LABEL}>Billed on</h3>
					{ready && total > 0 && (
						<span className="text-[11px] font-medium tabular-nums text-text-secondary">
							{count}
						</span>
					)}
				</div>

				{isLoading ? (
					<div
						aria-hidden
						className="mt-1.5 animate-pulse space-y-1.5"
					>
						{[0, 1, 2].map((i) => (
							<div
								key={i}
								className="h-3 rounded bg-surface-raised"
							/>
						))}
					</div>
				) : isError ? (
					<p className="mt-1 flex items-center gap-1.5 text-xs text-error-text">
						<FileWarning size={12} />
						Could not load the lines for this part.
					</p>
				) : shown.length === 0 ? (
					<p className="mt-1 text-xs text-text-muted">
						No live document bills this part right now.
					</p>
				) : (
					// The amount leads each row: it is what decides how much care the
					// answer needs. The grid sizes its column to the widest amount so
					// the figures line up on the decimal, expanded or not.
					<ul
						aria-label={
							open || !canExpand
								? "All lines by value"
								: "Top lines by value"
						}
						className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1"
					>
						{shown.map((l) => (
							<LineRow
								key={`${l.entity}-${l.line_id}`}
								line={l}
								unit={unit}
							/>
						))}
					</ul>
				)}

				{ready && canExpand && (
					<button
						type="button"
						aria-expanded={open}
						onClick={() => setExpanded((v) => !v)}
						className={MORE_ROW}
					>
						{open ? (
							<>
								<ChevronUp
									size={12}
									className="text-primary-text"
								/>
								<span className="font-medium text-primary-text">
									Show top {SUMMARY_SIZE} only
								</span>
							</>
						) : (
							<>
								<ChevronDown
									size={12}
									className="text-primary-text"
								/>
								<span className="font-medium text-primary-text">
									Show all{" "}
									{lineCountLabel(total)}
								</span>
								<span className="tabular-nums text-text-muted">
									· {hidden} more
									{hiddenValue !== null &&
										` worth ${money(hiddenValue)}`}
								</span>
							</>
						)}
					</button>
				)}
			</section>
		</>
	);
}

/**
 * One billed line: amount, then the document, who it was billed to, when, and how
 * many. The client truncates first; date and quantity stay beside it rather than
 * pinned to the pane's far edge.
 */
function LineRow({ line: l, unit }: { line: ReconcileLineRow; unit?: string }) {
	const href = documentHref(l);
	const label = documentLabel(l);
	const date = l.occurred_at ? shortDate(l.occurred_at) : null;
	return (
		<li className="col-span-2 grid grid-cols-subgrid items-baseline">
			<span className="whitespace-nowrap text-right text-sm font-semibold tabular-nums text-text-primary">
				{money(l.value)}
			</span>
			<span className="flex min-w-0 items-baseline gap-1.5 text-xs">
				{href ? (
					<Link
						to={href}
						className={`flex-shrink-0 font-medium text-primary-text transition-colors hover:underline ${FOCUS_RING}`}
					>
						{label}
					</Link>
				) : (
					<span className="flex-shrink-0 text-text-secondary">
						{label}
					</span>
				)}
				<span className="min-w-0 truncate text-text-muted">
					{l.client_name ?? "—"}
				</span>
				<span className="flex-shrink-0 whitespace-nowrap tabular-nums text-text-faint">
					{date ? `${date} · ` : ""}
					{formatQty(l.quantity, unit)}
				</span>
			</span>
		</li>
	);
}
