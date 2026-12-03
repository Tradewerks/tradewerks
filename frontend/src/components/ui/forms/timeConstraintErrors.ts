import type { TimeConstraintsState } from "./TimeConstraints";
import { NO_FIELD_ERRORS, type FieldErrors } from "./formErrors";

/**
 * Step errors for a TimeConstraints block, keyed the way TimeConstraints
 * renders them. `null` state = the block hasn't reported yet → nothing to check.
 */
export function timeConstraintErrors(s: TimeConstraintsState | null): FieldErrors {
	if (!s) return NO_FIELD_ERRORS;
	const out: FieldErrors = {};
	if (s.arrivalConstraint === "at" && !s.arrivalTime) out.arrival_time = "Required";
	if (s.arrivalConstraint === "between") {
		if (!s.arrivalWindowStart) out.arrival_window_start = "Required";
		if (!s.arrivalWindowEnd) out.arrival_window_end = "Required";
		else if (
			s.arrivalWindowStart &&
			s.arrivalWindowEnd.getTime() <= s.arrivalWindowStart.getTime()
		)
			out.arrival_window_end = "Must be after start";
	}
	if (s.arrivalConstraint === "by" && !s.arrivalWindowEnd)
		out.arrival_window_end = "Required";
	if ((s.finishConstraint === "at" || s.finishConstraint === "by") && !s.finishTime)
		out.finish_time = "Required";
	return Object.keys(out).length ? out : NO_FIELD_ERRORS;
}
