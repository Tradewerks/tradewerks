import type { BaseLineItem } from "../../../types/common";
import { NO_FIELD_ERRORS, type FieldErrors } from "./formErrors";

export type LineItemField = "name" | "quantity" | "unit_price";
export type LineItemRowErrors = Partial<Record<LineItemField, string>>;

/** Key for one row's field in a form's FieldErrors map. */
export const lineItemKey = (id: string, field: LineItemField) => `line_items.${id}.${field}`;

/** A row the user never touched: nothing typed, no price, default quantity. */
export function isBlankLineItem(item: BaseLineItem): boolean {
	return (
		!item.name.trim() &&
		!(item.description?.trim() ?? "") &&
		!(item.item_type?.trim?.() ?? "") &&
		Number(item.unit_price) === 0 &&
		Number(item.quantity) === 1
	);
}

/**
 * Errors for a line-items step. `line_items` carries the summary shown above
 * the list; each bad row adds `line_items.<id>.<field>` for its controls.
 *
 * - `skipBlank`: untouched rows are ignored (they're dropped on save).
 * - `requireOne`: at least one non-blank row is required.
 */
export function lineItemErrors(
	items: BaseLineItem[],
	{ skipBlank = true, requireOne = false }: { skipBlank?: boolean; requireOne?: boolean } = {}
): FieldErrors {
	// Nothing filled in: one message (and the first row's name outlined) on every form that needs a line.
	if (requireOne && items.every(isBlankLineItem)) {
		const out: FieldErrors = { line_items: "Add at least one line item" };
		if (items[0]) out[lineItemKey(items[0].id, "name")] = "Required";
		return out;
	}
	const checked = skipBlank ? items.filter((i) => !isBlankLineItem(i)) : items;
	if (checked.length === 0) return NO_FIELD_ERRORS;
	const out: FieldErrors = {};
	for (const item of checked) {
		if (!item.name.trim()) out[lineItemKey(item.id, "name")] = "Required";
		if (!(Number(item.quantity) > 0))
			out[lineItemKey(item.id, "quantity")] = "Must be more than 0";
		if (!(Number(item.unit_price) >= 0))
			out[lineItemKey(item.id, "unit_price")] = "Can't be negative";
	}
	if (Object.keys(out).length === 0) return NO_FIELD_ERRORS;
	const rows = new Set(Object.keys(out).map((k) => k.split(".")[1])).size;
	out.line_items = rows === 1 ? "A line item needs fixing" : `${rows} line items need fixing`;
	return out;
}

/** One row's errors out of a form's FieldErrors map, for LineItemCard. */
export function rowErrors(errors: FieldErrors, id: string): LineItemRowErrors | undefined {
	const name = errors[lineItemKey(id, "name")];
	const quantity = errors[lineItemKey(id, "quantity")];
	const unit_price = errors[lineItemKey(id, "unit_price")];
	if (!name && !quantity && !unit_price) return undefined;
	return { name, quantity, unit_price };
}
