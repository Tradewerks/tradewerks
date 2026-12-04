import { describe, it, expect, vi } from "vitest";

vi.mock("../../context.js", () => ({ getScopedDb: vi.fn() }));

import { monthKeyIn, monthStartIn, orgDayBound, yearMonthIn } from "../reportTime.js";

// 11pm Central on Jan 31 is already Feb 1 in UTC.
const lateJan31 = new Date("2026-02-01T05:00:00Z");

describe("reportTime", () => {
	it("buckets by the org's calendar month, not UTC", () => {
		expect(monthKeyIn(lateJan31, "America/Chicago")).toBe("2026-01");
		expect(monthKeyIn(lateJan31, "UTC")).toBe("2026-02");
		expect(yearMonthIn(lateJan31, "America/Chicago")).toEqual({ year: 2026, month: 1 });
	});

	it("starts a month at local midnight, overflowing across years", () => {
		expect(monthStartIn(2026, 3, "America/Chicago").toISOString()).toBe("2026-03-01T06:00:00.000Z");
		expect(monthStartIn(2026, 0, "America/Chicago").toISOString()).toBe("2025-12-01T06:00:00.000Z");
	});

	it("widens a bare date to the org's whole day and passes instants through", () => {
		expect(orgDayBound("2026-01-31", "start", "America/Chicago")).toBe("2026-01-31T06:00:00.000Z");
		expect(orgDayBound("2026-01-31", "end", "America/Chicago")).toBe("2026-02-01T05:59:59.999Z");
		expect(orgDayBound("2026-01-31T06:00:00Z", "end", "America/Chicago")).toBe("2026-01-31T06:00:00Z");
		expect(orgDayBound(undefined, "start", "UTC")).toBeUndefined();
	});
});
