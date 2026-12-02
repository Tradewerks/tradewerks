import type { ReactNode } from "react";
import { ENTITY_LABELS, lineCountLabel, moneyRound, shortDate } from "./reconcileFormat";
import type { LinkageEntity } from "../../api/inventory";

/**
 * The header both detail panes share: the name, one meta line, and - for a part
 * still awaiting detail - what it is missing. Unmapped names have no submitter
 * or date, so that segment is simply left out rather than shown blank.
 */
export default function PaneHeader({
	name,
	chip,
	value,
	lines,
	entities,
	source,
	missing,
}: {
	name: string;
	chip?: ReactNode;
	value: number;
	lines: number;
	entities?: LinkageEntity[];
	source?: { by: string | null; at: string };
	missing?: string[];
}) {
	const meta = [
		// "$0 billed · 0 lines" reads as a count of nothing; one phrase says it.
		...(lines > 0
			? [`${moneyRound(value)} billed`, lineCountLabel(lines)]
			: ["Not billed yet"]),
		entities && entities.length > 0
			? entities.map((e) => ENTITY_LABELS[e]).join(", ")
			: null,
		source ? `from ${source.by ?? "dispatch"}, ${shortDate(source.at)}` : null,
	].filter((s): s is string => Boolean(s));

	return (
		<header className="border-b border-border px-3 py-2.5">
			<div className="flex min-w-0 items-center gap-2">
				<h2
					className="truncate text-base font-semibold text-text-primary"
					title={name}
				>
					{name}
				</h2>
				{chip}
			</div>
			<p className="mt-0.5 text-xs tabular-nums text-text-muted">
				{meta.join(" · ")}
			</p>
			{missing && missing.length > 0 && (
				<p className="mt-0.5 text-xs font-medium text-warning-text">
					Missing: {missing.join(" · ")}
				</p>
			)}
		</header>
	);
}
