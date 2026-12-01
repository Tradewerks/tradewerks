import { useId, useState, type ReactNode } from "react";
import InventoryItemPicker from "./InventoryItemPicker";
import { TierChip } from "./reconcileUi";
import { BTN_OUTLINE, BTN_PRIMARY, COL_LABEL } from "./reconcileFormat";
import type { LinkageSuggestion, ReconcileTarget } from "../../api/inventory";

export interface CatalogChoice {
	id: string;
	name: string;
}

/**
 * "Already in catalog", answered: pick one of the suggested matches or search for
 * the part, then one button commits whichever was picked. A button per suggestion
 * sat at the far edge of its row, away from a short name, and read as part of the
 * row rather than the way to finish.
 *
 * Suggestions are listed, never pre-selected: accepting a machine guess has to be
 * a choice the dispatcher made, and the tier chip stays on the chosen card.
 * Remounted per row upstream, so a choice never carries onto the next row.
 */
export default function CatalogChooser({
	suggestions,
	picker,
	busy,
	commitLabel,
	commitIcon,
	primary,
	onCommit,
}: {
	suggestions: LinkageSuggestion[];
	picker: {
		id: string;
		ariaLabel: string;
		excludeId?: string;
		excludeProvisional?: boolean;
		placeholder?: string;
	};
	busy: boolean;
	/** Names the chosen part, so the button says exactly what it will do. */
	commitLabel: (name: string | null) => string;
	commitIcon: ReactNode;
	primary: boolean;
	onCommit: (choice: CatalogChoice) => void;
}) {
	const [searched, setSearched] = useState<ReconcileTarget | null>(null);
	const [suggested, setSuggested] = useState<string | null>(null);
	const group = useId();

	const pick = suggestions.find((s) => s.inventory_item_id === suggested);
	const choice: CatalogChoice | null = searched
		? { id: searched.id, name: searched.name }
		: pick
			? { id: pick.inventory_item_id, name: pick.name }
			: null;

	return (
		<div className="space-y-3">
			{suggestions.length > 0 && (
				<fieldset className="min-w-0">
					<legend className="mb-1.5 flex w-full items-baseline justify-between gap-2">
						<span className={COL_LABEL}>Suggested matches</span>
						<span className="text-[11px] text-text-muted">
							Found by name or SKU. Check before choosing.
						</span>
					</legend>
					<div className="space-y-1.5">
						{suggestions.map((s) => {
							const on =
								!searched &&
								suggested === s.inventory_item_id;
							return (
								<label
									key={s.inventory_item_id}
									className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-2 transition-colors duration-150 ease-out has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary-border ${
										on
											? "border-primary bg-primary-bg"
											: "border-border bg-surface hover:bg-surface-raised"
									} ${busy ? "pointer-events-none opacity-60" : ""}`}
								>
									<input
										type="radio"
										name={group}
										value={
											s.inventory_item_id
										}
										checked={on}
										disabled={busy}
										onChange={() => {
											setSuggested(
												s.inventory_item_id
											);
											setSearched(
												null
											);
										}}
										className="sr-only"
									/>
									<span
										aria-hidden
										className={`flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-full border ${
											on
												? "border-primary"
												: "border-border-input"
										}`}
									>
										{on && (
											<span className="h-1.5 w-1.5 rounded-full bg-primary" />
										)}
									</span>
									<span className="min-w-0 flex-1">
										<span
											className="block truncate text-sm font-medium text-text-primary"
											title={
												s.name
											}
										>
											{s.name}
										</span>
										{s.sku && (
											<span className="block truncate text-[11px] text-text-muted">
												{
													s.sku
												}
											</span>
										)}
									</span>
									<TierChip tier={s.tier} />
								</label>
							);
						})}
					</div>
				</fieldset>
			)}

			<div className="space-y-1.5">
				<label htmlFor={picker.id} className={COL_LABEL}>
					{suggestions.length > 0
						? "Or search the catalog"
						: "Search the catalog"}
				</label>
				<InventoryItemPicker
					id={picker.id}
					ariaLabel={picker.ariaLabel}
					value={searched}
					onChange={(t) => {
						setSearched(t);
						if (t) setSuggested(null);
					}}
					excludeId={picker.excludeId}
					excludeProvisional={picker.excludeProvisional}
					placeholder={picker.placeholder}
					disabled={busy}
					openOnFocus={false}
				/>
			</div>

			<button
				type="button"
				disabled={!choice || busy}
				onClick={() => choice && onCommit(choice)}
				className={`${primary ? BTN_PRIMARY : BTN_OUTLINE} max-w-full`}
			>
				{commitIcon}
				<span className="truncate">
					{commitLabel(choice?.name ?? null)}
				</span>
			</button>
		</div>
	);
}
