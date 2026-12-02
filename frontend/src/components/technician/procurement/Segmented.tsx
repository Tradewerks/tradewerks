import { Check, type LucideIcon } from "lucide-react";

const OPTION =
	"flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm font-medium [overflow-wrap:anywhere] transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40 disabled:opacity-60 @md:flex-1 @md:basis-0";
const ON = "bg-primary-bg text-primary-text";
const OFF =
	"bg-base text-text-secondary hover:enabled:bg-surface-raised hover:enabled:text-text-primary";

/**
 * A few answers in one bordered group, one tap each — gloved, at a counter. The
 * chosen one is tinted and checked, as in the app's filter menus.
 *
 * Rows by default, side by side once the group has room (448px of its own width,
 * not the viewport's: the same control sits full-width above the lines and inset
 * inside each line). Side by side at phone width, "Consumed on job" and its icon
 * did not fit half of a line's panel, so the labels truncated or wrapped unevenly.
 * Labels never truncate: a long truck name wraps within its row.
 *
 * A value matching no option leaves every one unchecked rather than guessing.
 */
export default function Segmented<T extends string>({
	labelledBy,
	options,
	value,
	disabled,
	onPick,
}: {
	labelledBy: string;
	options: { value: T; label: string; icon?: LucideIcon }[];
	value: T | "";
	disabled?: boolean;
	onPick: (v: T) => void;
}) {
	return (
		<div role="radiogroup" aria-labelledby={labelledBy} className="@container">
			<div className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border @md:flex-row @md:divide-x @md:divide-y-0">
				{options.map(({ value: v, label, icon: Icon }) => {
					const on = v === value;
					return (
						<button
							key={v || "none"}
							type="button"
							role="radio"
							aria-checked={on}
							disabled={disabled}
							onClick={() => onPick(v)}
							className={`${OPTION} ${on ? ON : OFF}`}
						>
							{Icon && (
								<Icon
									aria-hidden
									size={16}
									className={`flex-shrink-0 ${on ? "" : "text-text-muted"}`}
								/>
							)}
							<span className="min-w-0 flex-1">
								{label}
							</span>
							{/* Always laid out, shown only when chosen, so picking
							    an answer never shifts its label. */}
							<Check
								aria-hidden
								size={16}
								className={`flex-shrink-0 ${on ? "" : "invisible"}`}
							/>
						</button>
					);
				})}
			</div>
		</div>
	);
}
