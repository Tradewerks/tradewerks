import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { COL_LABEL, FOCUS_RING } from "./reconcileFormat";

export type Verdict = "catalog" | "new" | "not_stock";

const VERDICTS: { id: Verdict; label: string }[] = [
	{ id: "catalog", label: "Already in catalog" },
	{ id: "new", label: "New part" },
	{ id: "not_stock", label: "Not a stock part" },
];

const FIELDS = "input:not([disabled]), select:not([disabled]), textarea:not([disabled])";

/**
 * The one question both panes ask, as three answers side by side. Starts on
 * "Already in catalog" every time - the duplicate check comes first. Focus only
 * moves on a choice the user made: moving it on mount would put the default
 * card's picker under the cursor and swallow j/k on every row.
 *
 * Remounted per row upstream, so the choice never carries onto the next one.
 */
export default function VerdictCards({
	consequences,
	children,
}: {
	consequences: Record<Verdict, string>;
	children: (v: Verdict) => ReactNode;
}) {
	const [verdict, setVerdict] = useState<Verdict>("catalog");
	// Bumped per user choice; the effect below reads the body that choice rendered.
	const [chosen, setChosen] = useState(0);
	const bodyRef = useRef<HTMLDivElement>(null);
	const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);
	const headingId = useId();

	function choose(v: Verdict) {
		setVerdict(v);
		setChosen((n) => n + 1);
	}

	useEffect(() => {
		if (chosen === 0 || !bodyRef.current) return;
		const target =
			bodyRef.current.querySelector<HTMLElement>(FIELDS) ??
			bodyRef.current.querySelector<HTMLElement>("button:not([disabled])");
		target?.focus();
	}, [chosen]);

	function onArrow(e: KeyboardEvent<HTMLDivElement>) {
		const step =
			e.key === "ArrowRight" || e.key === "ArrowDown"
				? 1
				: e.key === "ArrowLeft" || e.key === "ArrowUp"
					? -1
					: 0;
		if (step === 0) return;
		e.preventDefault();
		// Roving tabindex: arrows select and keep focus on the radio. Only a click
		// counts as a choice that hands focus to the body.
		const i = VERDICTS.findIndex((v) => v.id === verdict);
		const next = (i + step + VERDICTS.length) % VERDICTS.length;
		setVerdict(VERDICTS[next].id);
		radioRefs.current[next]?.focus();
	}

	return (
		<section aria-labelledby={headingId} className="@container space-y-2.5 p-3">
			<h3 id={headingId} className={COL_LABEL}>
				What is this?
			</h3>
			<div
				role="radiogroup"
				aria-labelledby={headingId}
				onKeyDown={onArrow}
				className="flex flex-col gap-2 @[28rem]:flex-row"
			>
				{VERDICTS.map((v, i) => {
					const on = v.id === verdict;
					return (
						<button
							key={v.id}
							ref={(el) => {
								radioRefs.current[i] = el;
							}}
							type="button"
							role="radio"
							aria-checked={on}
							tabIndex={on ? 0 : -1}
							onClick={() => choose(v.id)}
							className={`flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors duration-150 ease-out ${FOCUS_RING} ${
								on
									? "border-primary bg-primary-bg"
									: "border-border bg-base hover:bg-surface-raised"
							}`}
						>
							<span className="text-xs font-semibold text-text-primary">
								{v.label}
							</span>
							<span className="text-[11px] leading-snug text-text-muted">
								{consequences[v.id]}
							</span>
						</button>
					);
				})}
			</div>
			<div ref={bodyRef}>{children(verdict)}</div>
		</section>
	);
}
