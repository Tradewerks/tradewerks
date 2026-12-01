/** GET /quotes/:id: techs read only the quote of a job they're on, without notes. */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../db.js", async () => ({
	db: (await import("./harness.js")).createFakeDb(),
	generateQuoteNumber: vi.fn(),
}));
vi.mock("../../lib/context.js", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../lib/context.js")>()),
	getUserContext: vi.fn().mockReturnValue({}),
}));
vi.mock("../../lib/documentLineage.js", () => ({
	resolveDocumentLineage: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../services/logger.js", () => ({
	logActivity: vi.fn(),
	buildChanges: vi.fn().mockReturnValue({}),
}));
vi.mock("../../services/followupTriggers.js", () => ({ onQuoteSent: vi.fn() }));
vi.mock("../../services/emailService.js", () => ({ sendQuoteEmail: vi.fn() }));
vi.mock("../../lib/pdf/pdfService.js", () => ({ generateQuotePdf: vi.fn() }));
vi.mock("../../services/socketService.js", () => ({
	getSocket: vi.fn().mockReturnValue(null),
	emitToOrg: vi.fn(),
}));

import quotesRouter from "../quotes.js";
import { db } from "../../db.js";
import { callRoute, clausesWith, type FakeDb } from "./harness.js";

const fake = db as unknown as FakeDb;
const tech = {
	uid: "t1",
	role: "technician",
	permissions: ["view_assigned_jobs"],
};
const sales = { uid: "d1", role: "dispatcher", permissions: ["view_quotes"] };

const call = (user: Record<string, unknown>) =>
	callRoute(quotesRouter, "get", "/:id", { user, params: { id: "q1" } });
const jobClauses = () =>
	clausesWith(fake.quote.findFirst.mock.calls[0][0].where, ["id", "job"]);

beforeEach(() => {
	fake.quote.findFirst
		.mockReset()
		.mockResolvedValue({
			id: "q1",
			notes: [{ id: "n1", content: "internal" }],
		});
});

describe("GET /quotes/:id", () => {
	it("tech on the job gets the quote without notes", async () => {
		const r = await call(tech);
		expect(r.status).toBe(200);
		expect(r.body.data.notes).toEqual([]);
		expect(jobClauses()).toEqual([
			{
				id: "q1",
				job: {
					visits: {
						some: { visit_techs: { some: { tech_id: "t1" } } },
					},
				},
			},
		]);
	});

	it("tech not on the job gets 404", async () => {
		fake.quote.findFirst.mockResolvedValue(null);
		expect((await call(tech)).status).toBe(404);
	});

	it("view_quotes without view_jobs is not filtered and keeps notes", async () => {
		const r = await call(sales);
		expect(r.status).toBe(200);
		expect(r.body.data.notes).toHaveLength(1);
		expect(jobClauses()).toEqual([]);
	});

	it("no quote or job permission gets 403", async () => {
		const r = await call({
			uid: "x",
			role: "dispatcher",
			permissions: ["view_clients"],
		});
		expect(r.status).toBe(403);
		expect(fake.quote.findFirst).not.toHaveBeenCalled();
	});
});
