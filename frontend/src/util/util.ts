import type { StockStatus } from "../types/inventory";
import { isAxiosError } from "axios";
import i18n, { dateLocale as loc } from "../i18n";

export const camelCaseToRegular = (str: string) => {
	return str
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.replace(/^./, (match) => match.toUpperCase());
};

export const addSpacesToCamelCase = (text: string) => {
	if (!text) return "";
	return text.replace(/([a-z])([A-Z])/g, "$1 $2").trim();
};

export const formatter = new Intl.NumberFormat(navigator.languages, {
	notation: "compact",
	compactDisplay: "short",
});

const axisCurrency = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "USD",
	notation: "compact",
	minimumFractionDigits: 0,
	maximumFractionDigits: 1,
});
// Chart value axes: $500, $1.5K, $2K, $1.2M.
export const formatAxisCurrency = (value: number) => axisCurrency.format(value);

export const formatCurrency = (amount: number) => {
	return new Intl.NumberFormat("en-US", {
		style: "currency",
		currency: "USD",
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	}).format(amount);
};

/** Fallback timezone used when org timezone is unavailable (e.g. before first login). */
export const FALLBACK_TIMEZONE = "America/Chicago";

export const formatDateTime = (date: Date | string, tz = FALLBACK_TIMEZONE) => {
	const d = typeof date === "string" ? new Date(date) : date;
	return i18n.t("dates.dateAtTime", {
		date: d.toLocaleDateString(loc(), {
			month: "short",
			day: "numeric",
			year: "numeric",
			timeZone: tz,
		}),
		time: d.toLocaleTimeString(loc(), {
			hour: "numeric",
			minute: "2-digit",
			timeZone: tz,
		}),
	});
};

export const formatDate = (date: Date | string, tz = FALLBACK_TIMEZONE) => {
	return new Date(date).toLocaleDateString(loc(), {
		month: "short",
		day: "numeric",
		year: "numeric",
		timeZone: tz,
	});
};

export const formatConstraintTime = (time: string | null | undefined): string => {
	if (!time) return "";
	const [hours, minutes] = time.split(":").map(Number);
	// A wall-clock "HH:mm" with no date: format it on a fixed day in UTC so no zone shifts it.
	return new Date(Date.UTC(2000, 0, 1, hours, minutes)).toLocaleTimeString(loc(), {
		hour: "numeric",
		...(minutes > 0 ? { minute: "2-digit" } : {}),
		timeZone: "UTC",
	});
};

// Rail rows are one line wide; the year only earns its space when it differs.
export function formatShortDate(
	date: Date | string,
	tz = FALLBACK_TIMEZONE,
	now: Date = new Date(),
): string {
	const d = new Date(date);
	const year = (x: Date) => x.toLocaleDateString("en-US", { year: "numeric", timeZone: tz });
	return d.toLocaleDateString(loc(), {
		month: "short",
		day: "numeric",
		...(year(d) === year(now) ? {} : { year: "numeric" }),
		timeZone: tz,
	});
}

/**
 * Whole days from now to `date` — negative once it is in the past. Compared on
 * the calendar-day boundary rather than the millisecond, so a document expiring
 * later today reads as 0 days rather than "tomorrow".
 */
export function daysUntil(date: Date | string): number {
	const DAY_MS = 24 * 60 * 60 * 1000;
	const then = new Date(date);
	const target = Date.UTC(then.getFullYear(), then.getMonth(), then.getDate());
	const now = new Date();
	const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
	return Math.round((target - today) / DAY_MS);
}

export function addMonths(isoDate: string, months: number): string {
	const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
	return new Date(y, m - 1 + months, d).toISOString().slice(0, 10);
}

export function addInterval(isoDate: string, unit: "days" | "weeks" | "months" | "years", count: number): string {
	if (unit === "months") return addMonths(isoDate, count);
	if (unit === "years") return addMonths(isoDate, count * 12);
	const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
	const days = unit === "weeks" ? count * 7 : count;
	return new Date(y, m - 1, d + days).toISOString().slice(0, 10);
}

export const formatDateOnly = (date: Date | string) => {
	return new Date(date).toLocaleDateString(loc(), {
		month: "short",
		day: "numeric",
		year: "numeric",
		timeZone: "UTC",
	});
};

export const formatTime = (date: Date | string, tz = FALLBACK_TIMEZONE) => {
	const d = typeof date === "string" ? new Date(date) : date;
	return d.toLocaleTimeString(loc(), {
		hour: "numeric",
		minute: "2-digit",
		timeZone: tz,
	});
};
/* ── Week / day helpers ──────────────────────────────────────── */

// Returns the Start of the week
export function startOfWeek(d: Date): Date {
	const date = new Date(d);
	const day = date.getDay(); // 0 = Sun
	const diff = day === 0 ? -6 : 1 - day;
	date.setDate(date.getDate() + diff);
	date.setHours(0, 0, 0, 0);
	return date;
}

// Returns a new Date by n amount of calendar days
export function addDays(d: Date, n: number): Date {
	const date = new Date(d);
	date.setDate(date.getDate() + n);
	return date;
}

// Formats a date
export function formatWeekDay(d: Date, tz = FALLBACK_TIMEZONE): string {
	return d.toLocaleDateString(loc(), {
		timeZone: tz,
		weekday: "long",
		month: "short",
		day: "numeric",
	});
}

// Formats a week range
export function formatWeekRange(weekStart: Date, tz = FALLBACK_TIMEZONE): string {
	const start = weekStart.toLocaleDateString(loc(), {
		timeZone: tz,
		month: "short",
		day: "numeric",
	});
	const end = addDays(weekStart, 6).toLocaleDateString(loc(), {
		timeZone: tz,
		month: "short",
		day: "numeric",
		year: "numeric",
	});
	return `${start} – ${end}`;
}

// Returns true if two days are the same.
export function isSameDay(a: Date, b: Date, tz = FALLBACK_TIMEZONE): boolean {
	return (
		a.toLocaleDateString("en-CA", { timeZone: tz }) ===
		b.toLocaleDateString("en-CA", { timeZone: tz })
	);
}

/* ── Inventory Status ────────────────────────────────────────── */

export const calculateStockStatus = (quantity: number, threshold: number | null): StockStatus => {
	if (threshold === null) return null;
	if (quantity === 0) return "out_of_stock";
	if (quantity <= threshold) return "low";
	return "sufficient";
};

// Prefers the server-computed stock_status (accounts for tracking-aware
// on-hand math); falls back to a client-side calc from quantity/threshold
// when it isn't present. Shared by ItemStatRow and InventoryItemDetailPage
// so the two never drift.
export const getItemStockStatus = (item: {
	stock_status: StockStatus;
	quantity: number;
	low_stock_threshold: number | null;
}): StockStatus =>
	item.stock_status ?? calculateStockStatus(item.quantity, item.low_stock_threshold);

export const getStatusLabel = (status: StockStatus): string => {
	switch (status) {
		case "out_of_stock":
			return "Out of Stock";
		case "low":
			return "Low Stock";
		case "sufficient":
			return "Sufficient";
		default:
			return "No Alert";
	}
};

export const getStatusBadgeClass = (status: StockStatus): string => {
	switch (status) {
		case "out_of_stock":
			return "bg-error/20 text-error-text border border-error/30";
		case "low":
			return "bg-yellow-500/20 text-warning-text border border-yellow-500/30";
		case "sufficient":
			return "bg-success/20 text-success-text border border-success/30";
		default:
			return "bg-surface text-text-tertiary border border-border";
	}
};

export const getStockStatusTextColor = (status: StockStatus): string => {
	switch (status) {
		case "out_of_stock":
			return "text-error-text";
		case "low":
			return "text-warning-text";
		default:
			return "text-text-primary";
	}
};

export const getStockStatusDotColor = (status: StockStatus): string => {
	switch (status) {
		case "out_of_stock":
			return "bg-red-400";
		case "low":
			return "bg-yellow-400";
		case "sufficient":
			return "bg-green-400";
		default:
			return "bg-zinc-500";
	}
};

export const getStockRingColor = (status: StockStatus): string => {
	switch (status) {
		case "out_of_stock":
			return "#ef4444";
		case "low":
			return "#eab308";
		case "sufficient":
			return "#22c55e";
		default:
			return "#3f3f46";
	}
};

/* ────────────────────────────────────────────────────────────── */

// Admin is basically dispatcher with extra permissions
// also works if need to add other roles like super admin or a lower dispatcher role in the future
export function isDispatcherRole(role: string): boolean {
	return role === "DISPATCHER" || role === "ADMIN";
}

export function isAdmin(role: string): boolean {
	return role === "ADMIN";
}

/**
 * What a caught mutation error can actually be shown to a user as. On an
 * axios error it reads the API's { error: { message } } envelope, which is
 * what carries a worded 422/403 refusal — AxiosError.message is only
 * "Request failed with status code 422". Falls back to a plain Error's
 * message, then to `fallback`.
 */
export function errorMessage(err: unknown, fallback: string): string {
	if (isAxiosError(err)) {
		const data = err.response?.data as { error?: { code?: unknown; message?: unknown } } | undefined;
		return apiErrorText(data?.error) || fallback;
	}
	return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * The API's error text in the user's language. Only codes with a fixed meaning have
 * keys in `errors.*`; the rest (validation, not found, conflict) keep the API's own
 * English message, which says what exactly was wrong.
 */
export function apiErrorText(
	error: { code?: unknown; message?: unknown; details?: unknown } | null | undefined,
): string {
	const message = typeof error?.message === "string" ? error.message : "";
	// A field-purchase refusal names itself; that beats the generic code's copy.
	const refusal = (error?.details as { i18n?: { key?: unknown; params?: unknown } } | undefined)?.i18n;
	if (i18n.language !== "en" && typeof refusal?.key === "string") {
		const refusalKey = `fpRefusal.${refusal.key}`;
		if (i18n.exists(refusalKey)) {
			const params = refusal.params && typeof refusal.params === "object" ? refusal.params : {};
			return String(i18n.t(refusalKey, { ...params, defaultValue: message }));
		}
	}
	const key = `errors.${String(error?.code)}`;
	if (i18n.language !== "en" && i18n.exists(key)) return i18n.t(key as "errors.FORBIDDEN");
	return message;
}

// datetime-local reads and writes wall clock. Seeding it from toISOString()
// would show the UTC instant and then re-submit it as local, shifting the
// timestamp by the offset on every save.
export const fmtHours = (h: number) => {
	const m = Math.round(h * 60);
	const hh = Math.floor(m / 60);
	const mm = String(m % 60).padStart(2, "0");
	return hh ? `${hh}h ${mm}m` : `${m}m`;
};

export function atShiftTime(date: string, shiftStart: string, time: string): Date {
	const d = new Date(`${date}T${time}`);
	if (time < shiftStart) d.setDate(d.getDate() + 1);
	return d;
}

export function toLocalInputValue(iso: string | null): string {
	if (!iso) return "";
	const d = new Date(iso);
	return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

/**
 * 12:00 on `day`'s calendar date (read in the browser's zone, as a date picker
 * gives it) in `timeZone`. Noon keeps clear of DST switches, so one offset
 * lookup is exact.
 */
export function noonInZone(day: Date, timeZone: string): Date {
	const guess = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 12);
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		hourCycle: "h23",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	}).formatToParts(new Date(guess));
	const part = (t: string) => Number(parts.find((p) => p.type === t)!.value);
	const wallAsUtc = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"));
	return new Date(guess - (wallAsUtc - guess));
}
