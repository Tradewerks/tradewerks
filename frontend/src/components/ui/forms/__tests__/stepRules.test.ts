import { describe, expect, test } from "vitest";
import { lineItemErrors, lineItemKey, rowErrors } from "../lineItemErrors";
import { timeConstraintErrors } from "../timeConstraintErrors";
import { scheduleErrors } from "../../../recurringPlans/recurringPlanErrorStep";
import type { BaseLineItem } from "../../../../types/common";
import type { TimeConstraintsState } from "../TimeConstraints";

const item = (o: Partial<BaseLineItem> = {}): BaseLineItem => ({
	id: "a",
	name: "",
	description: "",
	quantity: 1,
	unit_price: 0,
	item_type: "",
	total: 0,
	taxable: true,
	tax_group_id: null,
	inventory_item_id: null,
	...o,
});

describe("lineItemErrors", () => {
	test("untouched rows are skipped by default", () => {
		expect(lineItemErrors([item()])).toEqual({});
	});

	test("a touched row without a name is flagged on its own key, with a summary", () => {
		const e = lineItemErrors([item({ unit_price: 50 })]);
		expect(e[lineItemKey("a", "name")]).toBe("Required");
		expect(e.line_items).toBe("A line item needs fixing");
		expect(rowErrors(e, "a")).toEqual({
			name: "Required",
			quantity: undefined,
			unit_price: undefined,
		});
	});

	test("skipBlank: false checks blank rows too (quotes)", () => {
		expect(
			lineItemErrors([item()], { skipBlank: false })[lineItemKey("a", "name")]
		).toBe("Required");
	});

	test("requireOne needs a real row (invoices)", () => {
		expect(lineItemErrors([item()], { requireOne: true })).toEqual({
			line_items: "Add at least one line item",
			[lineItemKey("a", "name")]: "Required",
		});
	});

	test("zero quantity is rejected", () => {
		const e = lineItemErrors([item({ name: "Filter", quantity: 0 })]);
		expect(e[lineItemKey("a", "quantity")]).toBe("Must be more than 0");
	});
});

describe("timeConstraintErrors", () => {
	const base: TimeConstraintsState = {
		arrivalConstraint: "anytime",
		finishConstraint: "when_done",
		arrivalTime: null,
		arrivalWindowStart: null,
		arrivalWindowEnd: null,
		finishTime: null,
	} as TimeConstraintsState;

	test("anytime / when done needs nothing", () => {
		expect(timeConstraintErrors(base)).toEqual({});
	});

	test("a window must end after it starts", () => {
		const e = timeConstraintErrors({
			...base,
			arrivalConstraint: "between",
			arrivalWindowStart: new Date(2026, 0, 1, 10),
			arrivalWindowEnd: new Date(2026, 0, 1, 9),
		});
		expect(e.arrival_window_end).toBe("Must be after start");
	});

	test("finish 'by' needs a time", () => {
		expect(timeConstraintErrors({ ...base, finishConstraint: "by" }).finish_time).toBe(
			"Required"
		);
	});
});

describe("scheduleErrors", () => {
	const s = {
		frequency: "weekly",
		selectedWeekdays: [],
		monthDay: "" as const,
		month: "" as const,
		generationWindow: 30,
		minAdvance: 0,
	};

	test("weekly needs a day", () => {
		expect(scheduleErrors(s)["rule.by_weekday"]).toBe("Pick at least one day");
	});

	test("yearly needs month and day", () => {
		const e = scheduleErrors({ ...s, frequency: "yearly" });
		expect(e["rule.by_month"]).toBe("Required");
		expect(e["rule.by_month_day"]).toBe("Required");
	});
});
