import type { ZodError } from "zod";
import type { FieldErrors } from "../ui/forms/formErrors";

const TIME_CONSTRAINT_FIELDS = [
	"arrival_constraint",
	"finish_constraint",
	"arrival_time",
	"arrival_window_start",
	"arrival_window_end",
	"finish_time",
] as const;

/** Lift `rule.arrival_time` etc. to the bare keys TimeConstraints reads. */
export function ruleTimeErrors(fe: FieldErrors): FieldErrors {
	const out: FieldErrors = {};
	for (const key of TIME_CONSTRAINT_FIELDS) {
		const msg = fe[`rule.${key}`];
		if (msg) out[key] = msg;
	}
	return out;
}

export interface ScheduleRuleInput {
	frequency: string;
	selectedWeekdays: readonly unknown[];
	monthDay: number | "";
	month: number | "";
	generationWindow: number;
	minAdvance: number;
}

/** Schedule-step errors, keyed the way ScheduleConfiguration renders them. */
export function scheduleErrors(s: ScheduleRuleInput): FieldErrors {
	const out: FieldErrors = {};
	if (s.frequency === "weekly" && s.selectedWeekdays.length === 0)
		out["rule.by_weekday"] = "Pick at least one day";
	if ((s.frequency === "monthly" || s.frequency === "yearly") && s.monthDay === "")
		out["rule.by_month_day"] = "Required";
	if (s.frequency === "yearly" && s.month === "") out["rule.by_month"] = "Required";
	if (!(s.generationWindow > 0)) out.generation_window_days = "Must be more than 0";
	if (!(s.minAdvance >= 0)) out.min_advance_days = "Can't be negative";
	return out;
}

const BASICS = ["name", "client_id", "description", "address", "coords", "priority"];
const SCHEDULE = ["starts_at", "ends_at", "generation_window_days", "min_advance_days"];
const BILLING = ["billing_mode", "invoice_timing", "auto_invoice", "invoice_schedule"];
const RULE_TIME = new Set<string>(TIME_CONSTRAINT_FIELDS.map((k) => `rule.${k}`));

/**
 * Wizard step (1 Basics … 5 Finalize) holding the first failing field. Rule errors are
 * split: recurrence fields live on Schedule, arrival/finish times on Constraints.
 */
export function stepForRecurringPlanErrors(error: ZodError): 1 | 2 | 3 | 4 | 5 | null {
	const paths = error.issues.map((i) => i.path.map(String));
	const roots = paths.map((p) => p[0] ?? "");
	const ruleKeys = paths.filter((p) => p[0] === "rule").map((p) => p.join("."));

	if (roots.some((r) => BASICS.includes(r))) return 1;
	if (roots.some((r) => SCHEDULE.includes(r)) || ruleKeys.some((k) => !RULE_TIME.has(k)))
		return 2;
	if (
		ruleKeys.length > 0 ||
		roots.some((r) => (TIME_CONSTRAINT_FIELDS as readonly string[]).includes(r))
	)
		return 3;
	if (roots.includes("line_items")) return 4;
	if (roots.some((r) => BILLING.includes(r))) return 5;
	return null;
}
