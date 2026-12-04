import { Prisma } from "../../../generated/prisma/client.js";
import { getScopedDb } from "../context.js";
import { addLocalDays, toLocalDate, zonedWallTimeToUtc } from "../recurrence/zonedTime.js";

// Reports bucket and print dates on the org's calendar, not UTC or the server's.
export const DEFAULT_TZ = "America/Chicago";

export const orgTimezone = async (orgId: string): Promise<string> => {
	const org = await getScopedDb(orgId).organization.findFirst({
		where: { id: orgId },
		select: { timezone: true },
	});
	return org?.timezone ?? DEFAULT_TZ;
};

// "YYYY-MM" of the instant on the org's calendar.
export const monthKeyIn = (d: Date, tz: string): string => toLocalDate(d, tz).slice(0, 7);

// Local midnight on the 1st of a month; month1 may overflow either way (0 = Dec of year-1).
export const monthStartIn = (year: number, month1: number, tz: string): Date => {
	const d = new Date(Date.UTC(year, month1 - 1, 1));
	const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
	return zonedWallTimeToUtc(key, "00:00", tz);
};

// A bare YYYY-MM-DD bound means that whole day on the org's calendar; instants pass through.
export const orgDayBound = <T extends string | undefined>(v: T, edge: "start" | "end", tz: string): T => {
	if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
	const at =
		edge === "start"
			? zonedWallTimeToUtc(v, "00:00", tz)
			: new Date(zonedWallTimeToUtc(addLocalDays(v, 1), "00:00", tz).getTime() - 1);
	return at.toISOString() as T;
};

// Columns are `timestamp` holding UTC, so shift UTC → org wall time before bucketing.
export const atTz = (col: Prisma.Sql, tz: string) =>
	Prisma.sql`(${col} AT TIME ZONE 'UTC' AT TIME ZONE ${tz})`;

// Calendar year/month (1-12) of the instant in tz.
export const yearMonthIn = (d: Date, tz: string): { year: number; month: number } => {
	const [y, m] = toLocalDate(d, tz).split("-").map(Number);
	return { year: y, month: m };
};
