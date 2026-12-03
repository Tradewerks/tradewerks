import { describe, it, expect } from "vitest";
import { ZodError } from "zod";
import { ruleTimeErrors, stepForRecurringPlanErrors } from "../recurringPlanErrorStep";

const err = (...paths: (string | number)[][]) =>
	new ZodError(paths.map((path) => ({ code: "custom", path, message: "Required" })));

describe("stepForRecurringPlanErrors", () => {
	it("sends recurrence-rule errors to Schedule and arrival/finish errors to Constraints", () => {
		expect(stepForRecurringPlanErrors(err(["rule", "by_weekday"]))).toBe(2);
		expect(stepForRecurringPlanErrors(err(["rule", "arrival_time"]))).toBe(3);
		expect(stepForRecurringPlanErrors(err(["rule", "finish_time"], ["ends_at"]))).toBe(
			2
		);
	});

	it("prefers the earliest step", () => {
		expect(
			stepForRecurringPlanErrors(
				err(["invoice_schedule", "fixed_amount"], ["name"])
			)
		).toBe(1);
		expect(stepForRecurringPlanErrors(err(["line_items", 0, "name"]))).toBe(4);
		expect(stepForRecurringPlanErrors(err(["invoice_schedule", "fixed_amount"]))).toBe(
			5
		);
	});
});

describe("ruleTimeErrors", () => {
	it("lifts nested rule time errors to TimeConstraints keys", () => {
		expect(
			ruleTimeErrors({
				"rule.arrival_time": "Required",
				"rule.by_month": "Pick a month",
			})
		).toEqual({
			arrival_time: "Required",
		});
	});
});
