import type { Response } from "express";

export interface ApiResponse<T = unknown> {
	success: boolean;
	data: T | null;
	error: ErrorDetails | null;
	meta?: ResponseMeta;
}

export interface ErrorDetails {
	code: string;
	message: string;
	details?: unknown;
	field?: string;
	// Validation failures: first message per dotted input path (see zodErrorFields).
	fields?: Record<string, string>;
}

//Optional metadata for responses
export interface ResponseMeta {
	timestamp?: string;
	count?: number;
	hasMore?: boolean;
	total?: number;
	page?: number;
	// Legacy; the shared list contract (lib/listQuery.ts) sends `limit`.
	pageSize?: number;
	limit?: number;
}

export interface ControllerResult<T = unknown> {
	err: string;
	item?: T | null;
	message?: string;
	fields?: Record<string, string>;
}

export const ErrorCodes = {
	VALIDATION_ERROR: 'VALIDATION_ERROR',
	NOT_FOUND: 'NOT_FOUND',
	CONFLICT: 'CONFLICT',
	INVALID_INPUT: 'INVALID_INPUT',
	DELETE_ERROR: 'DELETE_ERROR',
	SERVER_ERROR: 'SERVER_ERROR',
	INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
	INVALID_TOKEN: 'INVALID_TOKEN',
	TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
	FORBIDDEN: 'FORBIDDEN',
	// Its own code because the UI answers it differently from any other 403:
	// the action is not closed to this person, it is closed to them ON THIS
	// dispute, and the fix is to hand it to a colleague.
	SELF_RESOLUTION_FORBIDDEN: 'SELF_RESOLUTION_FORBIDDEN',
	BAD_REQUEST: 'BAD_REQUEST',
	// Delivery failed for a reason the sender cannot fix — the email account is
	// unapproved, its sending domain unverified, the provider unreachable. Its
	// own code because the UI answers it differently from a validation error:
	// nothing about the document is wrong, and retrying changes nothing until
	// an administrator acts.
	EMAIL_SEND_FAILED: 'EMAIL_SEND_FAILED',
	// Delivery failed on the address itself, which IS the sender's to fix.
	// Separate from EMAIL_SEND_FAILED so a typo does not send them to an
	// administrator.
	EMAIL_RECIPIENT_REJECTED: 'EMAIL_RECIPIENT_REJECTED',
	// Module gating. Separate from FORBIDDEN because the fix is not a role
	// change: MODULE_DISABLED is the org's own switch, MODULE_NOT_IN_PLAN is the plan.
	MODULE_DISABLED: 'MODULE_DISABLED',
	MODULE_NOT_IN_PLAN: 'MODULE_NOT_IN_PLAN',
	ENTITLEMENTS_UNAVAILABLE: 'ENTITLEMENTS_UNAVAILABLE',
	// Caps. Separate codes because the fix is a subscription change (or freeing
	// a seat), not a retry or a role change.
	SEAT_LIMIT_REACHED: 'SEAT_LIMIT_REACHED',
	QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
	// Approving a field purchase with no supplier linked; the fix is the supplier picker.
	SUPPLIER_REQUIRED: 'SUPPLIER_REQUIRED',
	// Receipt refusals a technician meets; their own codes so the client can translate them.
	RECEIPT_DUPLICATE: 'RECEIPT_DUPLICATE',
	OCR_STILL_READING: 'OCR_STILL_READING',
	OCR_READ_STALLED: 'OCR_READ_STALLED',
	OCR_RETRY_FAILED: 'OCR_RETRY_FAILED',
	REQUEST_OPEN: 'REQUEST_OPEN',
	REQUEST_CLOSED: 'REQUEST_CLOSED',
	// Its own code so the register page shows "paused" rather than a generic failure.
	SIGNUPS_PAUSED: 'SIGNUPS_PAUSED',
	// Signup from outside the United States. Its own code so the register page can
	// explain the restriction instead of showing a generic failure.
	SIGNUP_REGION_UNAVAILABLE: 'SIGNUP_REGION_UNAVAILABLE',
	// Account deletion refused until the person finishes something (an open visit,
	// a running shift). The message says what; the UI shows it next to the button.
	ACCOUNT_DELETION_BLOCKED: 'ACCOUNT_DELETION_BLOCKED',
	// QuickBooks AST taxed the draft differently from our estimate; finalizing waits on the
	// existing tax-review acknowledgment, which the UI already offers.
	QB_TAX_REVIEW: 'QB_TAX_REVIEW',
	QB_TAX_ZERO: 'QB_TAX_ZERO',
	QB_SYNC_FAILED: 'QB_SYNC_FAILED',
	// One QB payment backs rows on several invoices; deleting one leg here would delete it for all.
	QB_SPLIT_PAYMENT: 'QB_SPLIT_PAYMENT',
	// Mark reconciled names the problems the page showed; one was added since.
	QB_DIVERGENCE_CHANGED: 'QB_DIVERGENCE_CHANGED',
	// The address of a document taxed at a kept address rate changed; the caller must say which
	// tax to use (address_tax_choice) rather than have it re-taxed silently.
	ADDRESS_TAX_CHOICE_REQUIRED: 'ADDRESS_TAX_CHOICE_REQUIRED',
} as const;

export type ErrorCode = typeof ErrorCodes[keyof typeof ErrorCodes];

export const createSuccessResponse = <T>(
	data: T,
	meta?: Partial<ResponseMeta>
): ApiResponse<T> => ({
	success: true,
	data,
	error: null,
	meta: {
		timestamp: new Date().toISOString(),
		...meta,
	},
});

export const createErrorResponse = (
	code: ErrorCode | string,
	message: string,
	details?: unknown,
	field?: string,
	fields?: Record<string, string>,
): ApiResponse<null> => ({
	success: false,
	data: null,
	error: {
		code,
		message,
		details,
		field,
		// Omitted rather than `undefined` so toStrictEqual on existing error bodies holds.
		...(fields && Object.keys(fields).length > 0 ? { fields } : {}),
	},
	meta: {
		timestamp: new Date().toISOString(),
	},
});

// Error carrying an HTTP status + error code. The global errorHandler reads
// `statusCode` and `code` off the thrown error, so `throw httpError(...)`
// surfaces the right status instead of a blanket 500.
export interface HttpError extends Error {
	statusCode: number;
	code: ErrorCode | string;
}

export const httpError = (
	statusCode: number,
	code: ErrorCode | string,
	message: string,
): HttpError => {
	const err = new Error(message) as HttpError;
	err.statusCode = statusCode;
	err.code = code;
	return err;
};

// Controllers report a missing record as "<Thing> not found"; that's a 404 on every route.
// Pass the whole result (not `result.err`) to forward its `fields`.
export const sendResultErr = (
	res: Response,
	result: string | { err: string; fields?: Record<string, string> },
	status = 400,
	code: ErrorCode = ErrorCodes.VALIDATION_ERROR,
) => {
	const err = typeof result === "string" ? result : result.err;
	const fields = typeof result === "string" ? undefined : result.fields;
	return / not found$/.test(err)
		? res.status(404).json(createErrorResponse(ErrorCodes.NOT_FOUND, err))
		: res.status(status).json(createErrorResponse(code, err, undefined, undefined, fields));
};

// Prisma's messages carry query and schema internals; let those reach the 500 handler.
export const isClientMessage = (e: unknown): e is Error =>
	e instanceof Error && !e.name.startsWith("PrismaClient");