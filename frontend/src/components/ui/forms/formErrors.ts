import { useCallback, useState } from "react";
import { isAxiosError } from "axios";
import type { ZodError } from "zod";

/** Field key → message. Empty object = no errors. */
export type FieldErrors = Record<string, string>;

export const NO_FIELD_ERRORS: FieldErrors = Object.freeze({}) as FieldErrors;

/**
 * First message per field from a ZodError. Keyed by the full dotted path
 * ("address.city"); the top-level key is filled too so forms that only know
 * the root field ("address") still light up.
 */
export function zodFieldErrors(error: ZodError | null | undefined): FieldErrors {
	if (!error) return NO_FIELD_ERRORS;
	const out: FieldErrors = {};
	for (const issue of error.issues) {
		const full = issue.path.map(String).join(".");
		if (full && !(full in out)) out[full] = issue.message;
		const root = issue.path.length > 0 ? String(issue.path[0]) : "";
		if (root && !(root in out)) out[root] = issue.message;
		if (!full && !("" in out)) out[""] = issue.message;
	}
	return out;
}

/**
 * Field errors from a backend 400's `error.fields` (dotted path → message),
 * keyed like zodFieldErrors (root key filled too). Anything else → {}.
 * Merge client errors last so they win: `{ ...serverFieldErrors(e), ...clientErrors }`.
 */
export function serverFieldErrors(err: unknown): FieldErrors {
	if (!isAxiosError(err)) return NO_FIELD_ERRORS;
	const fields: unknown = err.response?.data?.error?.fields;
	if (!fields || typeof fields !== "object") return NO_FIELD_ERRORS;
	const out: FieldErrors = {};
	for (const [path, message] of Object.entries(fields)) {
		if (!path || typeof message !== "string") continue;
		if (!(path in out)) out[path] = message;
		const root = path.split(".")[0];
		if (!(root in out)) out[root] = message;
	}
	return out;
}

export function hasFieldErrors(errors: FieldErrors): boolean {
	return Object.keys(errors).length > 0;
}

/**
 * Focus the first control marked invalid inside `root`, after React has
 * committed the error state. Scrolls only as far as needed.
 */
export function focusFirstInvalid(root?: ParentNode | null) {
	requestAnimationFrame(() => {
		const scope: ParentNode = root ?? document;
		const el = scope.querySelector<HTMLElement>('[aria-invalid="true"]');
		if (!el) return;
		el.scrollIntoView?.({ block: "nearest" });
		el.focus({ preventScroll: true });
	});
}

/**
 * Hides `errors` until the first submit attempt, then shows them live.
 * `attempt()` returns true when the form is valid; otherwise it reveals the
 * errors and focuses the first invalid control.
 */
export function useRevealedErrors(errors: FieldErrors, root?: () => ParentNode | null) {
	const [attempted, setAttempted] = useState(false);
	const shown = attempted ? errors : NO_FIELD_ERRORS;

	const attempt = useCallback(() => {
		setAttempted(true);
		if (!hasFieldErrors(errors)) return true;
		focusFirstInvalid(root?.());
		return false;
	}, [errors, root]);

	const reset = useCallback(() => setAttempted(false), []);

	return { shown, attempted, attempt, reset };
}
