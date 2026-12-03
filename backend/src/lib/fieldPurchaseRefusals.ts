/**
 * Field-purchase refusals a technician can meet, as English templates keyed for the
 * frontend's `fpRefusal.*` i18n. The controller renders its messages from here and
 * the route reads the key back off the message, so a refusal passed up through
 * several returns as a bare string still translates. Status codes and error codes are
 * untouched; English clients keep the message exactly as before.
 *
 * `frontend/src/i18n/en.json` `fpRefusal` must equal this table (tested).
 */
export const REFUSALS = {
	noAuthority: "You do not have an active field purchase authorization",
	alreadyHaveAuthority: "You already have purchasing authority",
	notFound: "Field purchase not found",
	notYoursEdit: "You can only edit your own field purchases",
	editLocked: "A purchase in status {{status}} can no longer be edited",
	receiptRequired: "A receipt image is required",
	noReceiptToRead: "This purchase has no receipt image to read",
	readerNotConfigured: "Receipt reading is not configured — enter the lines by hand",
	scansUsedUp:
		"This month's receipt scans are used up. Enter the lines by hand; scanning resumes on the 1st (UTC).",
	preauthTooLate: "Pre-authorization can only be requested before the purchase is made",
	refundNoPreauth: "A refund does not need pre-authorization — the money is coming back",
	notYoursSubmit: "You can only submit your own field purchases",
	submitLocked: "A purchase in status {{status}} cannot be submitted",
	refundNotAttached: "This refund is not attached to a purchase",
	refundNeedsApproved: "A refund can only be raised against an approved purchase",
	refundExceeds: "This refund and the others against the same purchase would exceed it",
	refundJobsOnly: "A refund can only credit jobs the original purchase was for",
	lineRequired: "At least one receipt line is required",
	verifyLines: "Verify every line before submitting ({{count}} left)",
	checkFlagged: "Check the flagged receipt fields before submitting: {{fields}}",
	sayJob: "Say which job each line was for ({{count}} left)",
	overLimit: "This amount exceeds your limit ({{limits}}) — request pre-authorization first",
	notYoursDelete: "You can only delete your own field purchases",
	notDraft: "This purchase is not a draft, so it cannot be deleted",
	refundOfRefund: "A refund cannot itself be refunded",
	notYoursRefund: "You can only refund your own field purchases",
	invalid: "Validation failed: {{detail}}",
} as const;

export type RefusalKey = keyof typeof REFUSALS;
export type RefusalParams = Record<string, string | number>;

export function refusal(key: RefusalKey, params: RefusalParams = {}): string {
	return REFUSALS[key].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? ""));
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const MATCHERS = (Object.keys(REFUSALS) as RefusalKey[]).map((key) => {
	const names: string[] = [];
	const source = REFUSALS[key]
		.split(/(\{\{\w+\}\})/)
		.map((part) => {
			const name = /^\{\{(\w+)\}\}$/.exec(part)?.[1];
			if (!name) return escape(part);
			names.push(name);
			return "(.+?)";
		})
		.join("");
	return { key, names, re: new RegExp(`^${source}$`, "s") };
});

export function matchRefusal(message: string): { key: RefusalKey; params: Record<string, string> } | null {
	for (const { key, names, re } of MATCHERS) {
		const m = re.exec(message);
		if (m) return { key, params: Object.fromEntries(names.map((n, i) => [n, m[i + 1]!])) };
	}
	return null;
}
