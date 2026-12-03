import type { OcrErrorCode } from "../../../types/fieldPurchases";

type FailureCode =
	| "too_large"
	| "unsupported_image"
	| "not_configured"
	| "unreadable"
	| "stalled"
	| "apply_failed";

export interface OcrFailure {
	/** Takes `{{noun}}`. */
	key: "capture.failed" | `capture.reason.${FailureCode}`;
	/** Whether Try again can work; it cannot for a photo the reader will refuse again. */
	retry: boolean;
}

const FAILURES: Partial<Record<OcrErrorCode, OcrFailure>> = {
	too_large: { key: "capture.reason.too_large", retry: false },
	unsupported_image: { key: "capture.reason.unsupported_image", retry: false },
	not_configured: { key: "capture.reason.not_configured", retry: false },
	unreadable: { key: "capture.reason.unreadable", retry: true },
	stalled: { key: "capture.reason.stalled", retry: true },
	apply_failed: { key: "capture.reason.apply_failed", retry: true },
};

const GENERIC: OcrFailure = { key: "capture.failed", retry: true };
const STALLED: OcrFailure = { key: "capture.reason.stalled", retry: true };

/**
 * What the technician's card says about a read that did not land. A pending read past
 * the cutoff is stalled whatever its code; a row with no code (written before codes
 * existed) gets the generic copy. Null when there is nothing to say: `moved_on` only
 * happens once the sheet is no longer the technician's to edit.
 */
export function ocrFailure(code: OcrErrorCode | null, stalled: boolean): OcrFailure | null {
	if (stalled) return STALLED;
	if (code === "moved_on") return null;
	return (code && FAILURES[code]) || GENERIC;
}
