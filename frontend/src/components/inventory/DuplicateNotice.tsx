import { Fragment, useId } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { useRevealPopover } from "../fieldPurchases/useRevealPopover";
import type { DuplicateMatch } from "../../api/inventory";

function statusSuffix(m: DuplicateMatch): string {
	if (!m.is_active) return " (archived)";
	if (m.provisional) return " (pending review)";
	return "";
}

// New tab: following the link must not throw away a half-filled wizard.
function ItemLink({ match }: { match: DuplicateMatch }) {
	return (
		<Link
			to={`/dispatch/inventory/items/${match.id}`}
			target="_blank"
			rel="noopener noreferrer"
			className="font-medium text-primary hover:underline"
		>
			{match.name}
			{statusSuffix(match)}
		</Link>
	);
}

function ItemLinks({ matches }: { matches: DuplicateMatch[] }) {
	return (
		<>
			{matches.map((m, i) => (
				<Fragment key={m.id}>
					{i > 0 && ", "}
					<ItemLink match={m} />
				</Fragment>
			))}
		</>
	);
}

/** Under the Name field: a warning for an exact match, a quiet hint for near ones. */
export function NameDuplicateNotice({
	exact,
	similar,
}: {
	exact: DuplicateMatch[];
	similar: DuplicateMatch[];
}) {
	if (exact.length > 0) {
		return (
			<div
				role="status"
				className="mt-1.5 flex items-start gap-2 rounded-md border border-warning-border bg-warning-bg px-2.5 py-1.5 text-xs text-warning-text"
			>
				<AlertTriangle size={13} className="mt-px shrink-0" aria-hidden />
				<p className="min-w-0">
					{exact.length === 1
						? "An item with this name already exists: "
						: `${exact.length} items already use this name: `}
					<ItemLinks matches={exact} />. Check it isn’t the same part before saving.
				</p>
			</div>
		);
	}
	if (similar.length > 0) {
		return (
			<p role="status" className="mt-1 text-[11px] text-text-muted">
				Similar items: <ItemLinks matches={similar} />
			</p>
		);
	}
	return null;
}

function StatusChip({ match }: { match: DuplicateMatch }) {
	if (!match.is_active) {
		return (
			<span className="shrink-0 rounded border border-border px-1 text-[10px] leading-4 text-text-muted">
				Archived
			</span>
		);
	}
	if (match.provisional) {
		return (
			<span className="shrink-0 rounded border border-warning-border px-1 text-[10px] leading-4 text-warning-text">
				Pending review
			</span>
		);
	}
	return null;
}

function MatchSection({ heading, matches }: { heading: string; matches: DuplicateMatch[] }) {
	if (matches.length === 0) return null;
	return (
		<span className="block">
			<span className="block px-2.5 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider text-text-tertiary">
				{heading}
			</span>
			<span role="list" className="block">
				{matches.map((m) => (
					<span
						key={m.id}
						role="listitem"
						className="flex min-w-0 items-center gap-2 px-2.5 py-1 hover:bg-surface"
					>
						<Link
							to={`/dispatch/inventory/items/${m.id}`}
							target="_blank"
							rel="noopener noreferrer"
							className="min-w-0 flex-1 truncate text-xs font-medium text-primary hover:underline"
						>
							{m.name}
						</Link>
						<StatusChip match={m} />
						{m.sku && (
							<span className="max-w-[40%] shrink-0 truncate font-mono text-[11px] text-text-muted">
								{m.sku}
							</span>
						)}
					</span>
				))}
			</span>
		</span>
	);
}

/**
 * One-line form of the name notice, sitting in the label row beside "Name" so it
 * appears without pushing the field or anything under it. The first match is linked
 * inline; "+N more" opens a click-only panel listing every match, exact and similar.
 * The parent re-keys this on the typed name, so an open panel never shows rows for
 * a name the user has since changed.
 */
export function NameDuplicateHint({
	exact,
	similar,
}: {
	exact: DuplicateMatch[];
	similar: DuplicateMatch[];
}) {
	const { wrapperRef, popRef, open, toggle } = useRevealPopover();
	const panelId = useId();
	const isExact = exact.length > 0;
	const all = [...exact, ...similar];
	if (all.length === 0) return null;
	const [first, ...rest] = all;
	return (
		<span
			ref={wrapperRef}
			// The wizard closes on a document-level Escape; while the panel is open,
			// Escape belongs to the panel alone.
			onKeyDown={(e) => {
				if (e.key === "Escape" && open) {
					e.stopPropagation();
					toggle();
				}
			}}
			className={`relative flex h-4 min-w-0 items-center gap-1 text-[11px] leading-4 ${
				isExact ? "text-warning-text" : "text-text-muted"
			}`}
		>
			<span role="status" className="flex min-w-0 items-center gap-1">
				{isExact && <AlertTriangle size={11} className="shrink-0" aria-hidden />}
				<span className="shrink-0">{isExact ? "Already exists:" : "Similar:"}</span>
				<span className="min-w-0 truncate">
					<ItemLink match={first} />
				</span>
			</span>
			{rest.length > 0 && (
				<button
					type="button"
					onClick={toggle}
					aria-expanded={open}
					aria-controls={panelId}
					className="flex shrink-0 items-center gap-0.5 rounded px-1 font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
				>
					+{rest.length} more
					<ChevronDown
						size={11}
						aria-hidden
						className={`transition-transform duration-150 ${open ? "rotate-180" : ""}`}
					/>
				</button>
			)}
			{open && (
				<span
					ref={popRef}
					id={panelId}
					role="group"
					aria-label="Possible duplicates"
					className="absolute right-0 top-full z-50 mt-1.5 block w-72 max-w-[calc(100vw-2rem)] rounded-md border border-border-strong bg-canvas pb-1.5 text-left normal-case tracking-normal shadow-lg shadow-black/50"
				>
					<MatchSection heading="Same name" matches={exact} />
					<MatchSection heading="Similar" matches={similar} />
				</span>
			)}
		</span>
	);
}

/** In the SKU / Barcode label row, no-shift like the name hint. A code that already
 *  names another item makes scans ambiguous; an exact repeat is refused at Save. */
export function CodeTakenNotice({ label, match }: { label: string; match: DuplicateMatch | null }) {
	if (!match) return null;
	return (
		<p
			role="status"
			title={`${label} already used by ${match.name}`}
			className="flex h-4 min-w-0 items-center gap-1 text-[11px] leading-4 text-warning-text"
		>
			<AlertTriangle size={11} className="shrink-0" aria-hidden />
			<span className="shrink-0">Used by</span>
			<span className="min-w-0 truncate">
				<ItemLink match={match} />
			</span>
		</p>
	);
}
