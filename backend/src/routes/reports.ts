import { requireModule } from "../lib/entitlements/requireModule.js";
import {
	PAGE_SUMMARY_MODULE,
	REPORT_MODULE,
	ownerReadRefusal,
} from "../lib/entitlements/ownership.js";
import { Router, type Response } from 'express';
import { z } from "zod";
import {
    ErrorCodes,
    createSuccessResponse,
    createErrorResponse,
    type ErrorCode,
} from "../types/responses.js";
import { getAgedReceivables,
    getArrivalPerformance,
    getJobBacklog,
    getLeadsBySource,
    getMileageReport,
    getOverviewMetrics,
    getQuotePipeline,
    getRevenueByJobType,
    getRevenueYTD,
    getTechnicianScorecard,
    getTimesheetReport,
    getUnscheduledRevenue,
	getPageSummary,
	getPageSnapshot,
	getDashboardToday,
	PAGES,
	BREAKDOWNS,
} from '../controllers/reportsController.js';
import { requirePermission, requireAnyPermission, hasPermission } from '../lib/requirePermissions.js';
import { assignedOnly } from '../lib/assignedScope.js';
import { getEntitlements } from "../services/entitlementService.js";
import { isAccessAllowed } from "../lib/entitlements/resolve.js";
import { rowsToXlsxBuffer } from '../lib/excel/reportExcel.js';
import { exportReportSchema, exportServerSchema } from '../lib/validate/reportExport.js';
import { parsePaginateQuery } from "../lib/validate/reportQuery.js";
import { filterRows, slicePage, type ReportRow } from "../lib/reports/filterEngine.js";
import { getReportDefinition, type ReportQuery } from "../lib/reports/reportRegistry.js";
import { orgDayBound, orgTimezone } from "../lib/reports/reportTime.js";
import * as savedReports from "../controllers/savedReportsController.js";
import { db } from "../db.js";
import { getUserContext } from "../lib/context.js";

const router = Router();

// Runs a registered report, applies the shared filter/sort engine over the full
// result set, and returns just the requested page plus a full-set/filtered summary.
const buildReportQuery = (q: Record<string, unknown>, tz: string): ReportQuery => {
	const lookback = typeof q.lookbackDays === "string" ? Number(q.lookbackDays) : NaN;
	return {
		tz,
		startDate: orgDayBound(typeof q.startDate === "string" ? q.startDate : undefined, "start", tz),
		endDate: orgDayBound(typeof q.endDate === "string" ? q.endDate : undefined, "end", tz),
		includeInactive: q.include_inactive === "true" ? true : undefined,
		lookbackDays: Number.isFinite(lookback) && lookback > 0 ? lookback : undefined,
		paymentStatus: q.paymentStatus === "open" || q.paymentStatus === "paid" ? q.paymentStatus : undefined,
		stage: q.stage === "approved" || q.stage === "in_progress" || q.stage === "ready" ? q.stage : undefined,
		source: q.source === "order" || q.source === "field" ? q.source : undefined,
	};
};

// Same bare-date widening for the hand-written reports.
const orgRange = async <T extends string | undefined>(orgId: string, s: T, e: T): Promise<[T, T]> => {
	const tz = await orgTimezone(orgId);
	return [orgDayBound(s, "start", tz), orgDayBound(e, "end", tz)];
};

const handlePaginatedReport = async (
	reportKey: string,
	orgId: string,
	reqQuery: Record<string, unknown>,
) => {
	const def = getReportDefinition(reportKey)!;
	const query = buildReportQuery(reqQuery, await orgTimezone(orgId));
	const params = parsePaginateQuery(reqQuery);

	// Fast path: push filter/sort/pagination into SQL (id-prefilter). Returns null
	// only if the request can't be expressed in SQL → falls through to in-memory.
	const fast = def.loadPage ? await def.loadPage(orgId, query, params) : null;

	let result: {
		rows: ReportRow[];
		total: number;
		page: number;
		pageSize: number;
		summary?: Record<string, unknown>;
	};
	if (fast) {
		result = fast;
	} else {
		// Fallback: fetch-all then filter/sort/paginate in memory (computed-column
		// filters/sorts, or reports without a pushdown path).
		const { rows, summary } = await def.load(orgId, query);
		// searchKeys is server-side policy, never client input — inject it here so
		// it cannot be widened by a query param.
		const filtered = filterRows(rows, { ...params, searchKeys: def.searchKeys });
		const page = slicePage(filtered, params);
		const filteredSummary = def.filteredSummary?.(filtered);
		const mergedSummary =
			summary || filteredSummary ? { ...(summary ?? {}), ...(filteredSummary ?? {}) } : undefined;
		result = { rows: page.rows, total: page.total, page: page.page, pageSize: page.pageSize, summary: mergedSummary };
	}

	const hasMore = (result.page + 1) * result.pageSize < result.total;
	return {
		data: {
			rows: result.rows,
			total: result.total,
			page: result.page,
			pageSize: result.pageSize,
			hasMore,
			...(result.summary ? { summary: result.summary } : {}),
		},
		meta: { count: result.total, page: result.page, pageSize: result.pageSize, hasMore },
	};
};

// Maps a controller-result error string to the matching HTTP status + ErrorCode.
const sendControllerError = (
	res: Response,
	err: string,
	defaultCode: ErrorCode = ErrorCodes.VALIDATION_ERROR,
) => {
	const lower = err.toLowerCase();
	const { status, code } = lower.includes("already exists")
		? { status: 409, code: ErrorCodes.CONFLICT }
		: lower.includes("not found")
			? { status: 404, code: ErrorCodes.NOT_FOUND }
			: { status: 400, code: defaultCode };
	return res.status(status).json(createErrorResponse(code, err));
};

// Open to any dispatcher who can read at least one tile group; each group is then
// gated on its own list permission (and module) so a missing right yields null,
// never a zero. Same any-of idiom as requireAnyPermission elsewhere.
const modulePermits = async (orgId: string, key: string) =>
	isAccessAllowed((await getEntitlements(orgId)).modules[key] ?? "not_in_plan", "read");

router.get(
	"/dashboard-today",
	requireAnyPermission(
		"view_reports",
		"view_jobs",
		"view_requests",
		"view_quotes",
		"view_recurring_plans",
		"view_visits",
	),
	async (req, res, next) => {
		try {
			const orgId = req.user!.organization_id as string;
			const can = (p: string) => hasPermission(req, p);
			const [org, quotesOn, recurringOn] = await Promise.all([
				db.organization.findFirst({ where: { id: orgId }, select: { timezone: true } }),
				modulePermits(orgId, "quotes"),
				modulePermits(orgId, "recurring_plans"),
			]);
			const result = await getDashboardToday(orgId, org?.timezone ?? "UTC", new Date(), {
				requests: can("view_requests"),
				quotes: can("view_quotes") && quotesOn,
				jobs: can("view_jobs"),
				recurring: can("view_recurring_plans") && recurringOn,
				// Org-wide visit counts and every tech's status: not for a caller
				// who may only see their own visits.
				visits: !assignedOnly(req) && (can("view_jobs") || can("view_visits")),
			});
			res.json(createSuccessResponse(result));
		} catch (err) {
			next(err);
		}
	},
);

router.get("/overview", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { startDate, endDate } = req.query as {
			startDate: string;
			endDate: string;
		};

		if (!startDate || !endDate) {
			return res
				.status(400)
				.json(
					createErrorResponse(
						ErrorCodes.VALIDATION_ERROR,
						"startDate and endDate are required",
					),
				);
		}

		const overview = await getOverviewMetrics(...(await orgRange(orgId, startDate, endDate)), orgId);
		res.json(createSuccessResponse(overview));
	} catch (err) {
		next(err);
	}
});

router.get("/revenue-ytd", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { year } = req.query as {
			year?: string;
		};

		const revenueYTD = await getRevenueYTD(
			orgId,
			year ? parseInt(year, 10) : undefined,
		);
		res.json(createSuccessResponse(revenueYTD));
	} catch (err) {
		next(err);
	}
});

router.get("/revenue-by-job-type", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { startDate, endDate } = req.query as {
			startDate: string;
			endDate: string;
		};

		if (!startDate || !endDate) {
			return res
				.status(400)
				.json(
					createErrorResponse(
						ErrorCodes.VALIDATION_ERROR,
						"startDate and endDate are required",
					),
				);
		}

		const revenueByJobType = await getRevenueByJobType(...(await orgRange(orgId, startDate, endDate)), orgId);
		res.json(createSuccessResponse(revenueByJobType));
	} catch (err) {
		next(err);
	}
});

router.get("/leads-by-source", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { startDate, endDate } = req.query as {
			startDate: string;
			endDate: string;
		};

		if (!startDate || !endDate) {
			return res
				.status(400)
				.json(
					createErrorResponse(
						ErrorCodes.VALIDATION_ERROR,
						"startDate and endDate are required",
					),
				);
		}

		const leadsBySource = await getLeadsBySource(...(await orgRange(orgId, startDate, endDate)), orgId);
		res.json(createSuccessResponse(leadsBySource));
	} catch (err) {
		next(err);
	}
});

router.get("/unscheduled-revenue", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const unscheduledRevenue = await getUnscheduledRevenue(orgId);
		res.json(createSuccessResponse(unscheduledRevenue));
	} catch (err) {
		next(err);
	}
});

router.get("/job-backlog", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const backlog = await getJobBacklog(orgId);
		res.json(createSuccessResponse(backlog));
	} catch (err) {
		next(err);
	}
});

router.get("/quote-pipeline", requireModule("quotes"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { startDate, endDate } = req.query as {
			startDate: string;
			endDate: string;
		};

		if (!startDate || !endDate) {
			return res
				.status(400)
				.json(
					createErrorResponse(
						ErrorCodes.VALIDATION_ERROR,
						"startDate and endDate are required",
					),
				);
		}

		const quotePipeline = await getQuotePipeline(...(await orgRange(orgId, startDate, endDate)), orgId);
		res.json(createSuccessResponse(quotePipeline));
	} catch (err) {
		next(err);
	}
});

router.get("/arrival-performance", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { startDate, endDate } = req.query as {
			startDate: string;
			endDate: string;
		};

		if (!startDate || !endDate) {
			return res
				.status(400)
				.json(
					createErrorResponse(
						ErrorCodes.VALIDATION_ERROR,
						"startDate and endDate are required",
					),
				);
		}

		const data = await getArrivalPerformance(...(await orgRange(orgId, startDate, endDate)), orgId);
		res.json(createSuccessResponse(data));
	} catch (err) {
		next(err);
	}
});

router.get("/mileage", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { startDate, endDate } = req.query as {
			startDate?: string;
			endDate?: string;
		};
		const data = await getMileageReport(...(await orgRange(orgId, startDate, endDate)), orgId);
		res.json(createSuccessResponse(data));
	} catch (err) {
		next(err);
	}
});

router.get("/tax-liability", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"tax-liability",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/timesheets", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { startDate, endDate } = req.query as {
			startDate?: string;
			endDate?: string;
		};
		const data = await getTimesheetReport(...(await orgRange(orgId, startDate, endDate)), orgId);
		res.json(createSuccessResponse(data));
	} catch (err) {
		next(err);
	}
});

router.get("/jobs", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"jobs",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/invoices", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"invoices",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/clients", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"clients",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/clients/retention", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"client-retention",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/clients/lifetime-value", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"client-lifetime-value",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/clients/discounts", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"client-discounts",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/clients/not-invoiced", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"not-invoiced",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/clients/invoice-lifecycle", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"invoice-lifecycle",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/purchases-by-supplier", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"purchases-by-supplier",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
})

router.get("/sales-by-product", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"sales-by-product",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});


router.get("/payments", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"payments",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/quote-funnel", requireModule("quotes"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"quotes",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/first-time-fix", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"first-time-fix",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/technician-scorecard", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { startDate, endDate } = req.query as {
			startDate?: string;
			endDate?: string;
		};
		const data = await getTechnicianScorecard(...(await orgRange(orgId, startDate, endDate)), orgId);
		res.json(createSuccessResponse(data));
	} catch (err) {
		next(err);
	}
});

router.get("/inventory/reorder-forecast", requireModule("inventory"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"reorder-forecast",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/inventory/full", requireModule("inventory"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"inventory",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/receivables/aging", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const data = await getAgedReceivables(orgId);
		res.json(createSuccessResponse(data));
	} catch (err) {
		next(err);
	}
});

router.get("/receivables/aging/by-client", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"aged-receivables-by-client",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/recurring-revenue", requireModule("recurring_plans"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"recurring-revenue",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/field-added-revenue", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"field-added-revenue",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/revenue-by-line-item-type", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"revenue-by-line-item-type",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/revenue-line-items", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"revenue-line-items",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.get("/job-profitability", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"job-profitability",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch (err) {
		next(err);
	}
});

router.post("/export", requirePermission("export_reports"), async (req, res, next) => {
	try {
		const parsed = exportReportSchema.safeParse(req.body);
		if (!parsed.success) {
			return res
				.status(400)
				.json(createErrorResponse(ErrorCodes.VALIDATION_ERROR, parsed.error.message));
		}

		const { filename, sheetName, columns, rows } = parsed.data;

		const mapped = rows.map((row) =>
			Object.fromEntries(columns.map((col) => [col.label, row[col.key] ?? ""])),
		);
		const buffer = rowsToXlsxBuffer(mapped, [], sheetName ?? "Report");

		const safeFilename = filename.replace(/["\\\r\n]/g, "_");
		res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}"`);
		res.setHeader(
			"Content-Type",
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		);
		res.send(buffer);
	} catch (err) {
		next(err);
	}
});

// Server-side export for paginated reports: regenerates the full filtered set
// (all pages) from the report key + active filters, so the sheet is complete.
router.post("/export/server", requirePermission("view_reports"), requirePermission("export_reports"), async (req, res, next) => {
	try {
		const parsed = exportServerSchema.safeParse(req.body);
		if (!parsed.success) {
			return res
				.status(400)
				.json(createErrorResponse(ErrorCodes.VALIDATION_ERROR, parsed.error.message));
		}

		const { report, filename, sheetName, columns, ...rest } = parsed.data;
		const def = getReportDefinition(report);
		if (!def) {
			return res
				.status(400)
				.json(createErrorResponse(ErrorCodes.VALIDATION_ERROR, `Unknown report: ${report}`));
		}

		const orgId = req.user!.organization_id as string;
		const refused = await ownerReadRefusal(orgId, report, REPORT_MODULE);
		if (refused) {
			return res
				.status(403)
				.json(
					createErrorResponse(
						ErrorCodes.MODULE_NOT_IN_PLAN,
						`${refused.label} is not included in your plan`,
					),
				);
		}
		const tz = await orgTimezone(orgId);
		const { rows } = await def.load(orgId, {
			tz,
			startDate: orgDayBound(rest.startDate, "start", tz),
			endDate: orgDayBound(rest.endDate, "end", tz),
			includeInactive: rest.includeInactive,
			lookbackDays: rest.lookbackDays,
			paymentStatus: rest.paymentStatus,
			stage: rest.stage,
			source: rest.source,
		});
		const filtered = filterRows(rows, {
			search: rest.search,
			searchTerms: rest.searchTerms,
			conditions: rest.conditions,
			join: rest.join,
			sortKey: rest.sortKey,
			sortDir: rest.sortDir,
			sortType: rest.sortType,
			// Must match the table path above, or an export search returns a
			// different row set than the screen the user exported from.
			searchKeys: def.searchKeys,
		});

		const mapped = filtered.map((row) =>
			Object.fromEntries(columns.map((col) => [col.label, row[col.key] ?? ""])),
		);
		const buffer = rowsToXlsxBuffer(mapped, [], sheetName ?? "Report");

		const safeFilename = filename.replace(/["\\\r\n]/g, "_");
		res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}"`);
		res.setHeader(
			"Content-Type",
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		);
		res.send(buffer);
	} catch (err) {
		next(err);
	}
});

router.get("/saved", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const uid = req.user!.uid as string;
		const result = await savedReports.listSavedReports(orgId, uid);
		if (result.err) {
			return sendControllerError(res, result.err);
		}
		res.json(createSuccessResponse(result.items));
	} catch (err) {
		next(err);
	}
});

router.post("/saved", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const uid = req.user!.uid as string;
		const result = await savedReports.insertSavedReport(req.body, orgId, uid, getUserContext(req));
		if (result.err) {
			return sendControllerError(res, result.err);
		}
		res.status(201).json(createSuccessResponse(result.item));
	} catch (err) {
		next(err);
	}
});

router.get("/saved/:id", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const uid = req.user!.uid as string;
		const result = await savedReports.getSavedReport(req.params.id as string, orgId, uid);
		if (result.err) {
			return sendControllerError(res, result.err);
		}
		res.json(createSuccessResponse(result.item));
	} catch (err) {
		next(err);
	}
});

router.put("/saved/:id", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const uid = req.user!.uid as string;
		const result = await savedReports.updateSavedReport(
			req.params.id as string,
			req.body,
			orgId,
			uid,
			getUserContext(req),
		);
		if (result.err) {
			return sendControllerError(res, result.err);
		}
		res.json(createSuccessResponse(result.item));
	} catch (err) {
		next(err);
	}
});

router.delete("/saved/:id", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const uid = req.user!.uid as string;
		const result = await savedReports.deleteSavedReport(
			req.params.id as string,
			orgId,
			uid,
			getUserContext(req),
		);
		if (result.err) {
			return sendControllerError(res, result.err, ErrorCodes.DELETE_ERROR);
		}
		res.json(createSuccessResponse(result.item));
	} catch (err) {
		next(err);
	}
});

router.get("/favorites", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const uid = req.user!.uid as string;
		const result = await savedReports.listFavorites(orgId, uid);
		if (result.err) {
			return sendControllerError(res, result.err);
		}
		res.json(createSuccessResponse(result.items));
	} catch (err) {
		next(err);
	}
});

router.post("/favorites", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const uid = req.user!.uid as string;
		const result = await savedReports.addFavorite(req.body, orgId, uid, getUserContext(req));
		if (result.err) {
			return sendControllerError(res, result.err);
		}
		res.status(201).json(createSuccessResponse(result.item));
	} catch (err) {
		next(err);
	}
});

router.delete("/favorites/:id", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const uid = req.user!.uid as string;
		const result = await savedReports.removeFavorite(
			req.params.id as string,
			orgId,
			uid,
			getUserContext(req),
		);
		if (result.err) {
			return sendControllerError(res, result.err, ErrorCodes.DELETE_ERROR);
		}
		res.json(createSuccessResponse(result.item));
	} catch (err) {
		next(err);
	}
});

router.get("/projects", requireModule("projects"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const { data, meta } = await handlePaginatedReport(
			"projects",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch(err) {
		next(err);
	}
});

router.get("/cogs-by-job", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		 const { data, meta } = await handlePaginatedReport(
			"cogs-by-job",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch(err) {
		next(err);
	}
});

router.get("/cogs-by-item", requireModule("advanced_reporting"), requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		 const { data, meta } = await handlePaginatedReport(
			"cogs-by-item",
			orgId,
			req.query as Record<string, unknown>,
		);
		res.json(createSuccessResponse(data, meta));
	} catch(err) {
		next(err);
	}
})

// A bound is either a full ISO instant (what the frontend sends) or a bare
// YYYY-MM-DD, which orgDayBound widens to that day on the org's calendar.
const reportDateParam = z.union([z.iso.datetime({ offset: true }), z.iso.date()]);
const GROUPINGS = [...new Set(Object.values(BREAKDOWNS).flat())] as [string, ...string[]];
const pageSummaryQuerySchema = z.object({
	page: z.enum(PAGES),
	startDate: reportDateParam.optional(),
	endDate: reportDateParam.optional(),
	// Per-page applicability is resolved in the controller (falls back to the
	// page's default dimension); this just rejects values that exist nowhere.
	groupBy: z.enum(GROUPINGS).optional(),
});

router.get("/page-summary", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const parsed = pageSummaryQuerySchema.safeParse(req.query);
		if (!parsed.success) {
			return res
				.status(400)
				.json(createErrorResponse(ErrorCodes.VALIDATION_ERROR, parsed.error.message));
		}
		const { page, startDate, endDate, groupBy } = parsed.data;

		const refused = await ownerReadRefusal(orgId, page, PAGE_SUMMARY_MODULE);
		if (refused) {
			return res
				.status(403)
				.json(
					createErrorResponse(
						ErrorCodes.MODULE_NOT_IN_PLAN,
						`${refused.label} is not included in your plan`,
					),
				);
		}

		const tz = await orgTimezone(orgId);
		const result = await getPageSummary(
			orgId,
			page,
			orgDayBound(startDate, "start", tz),
			orgDayBound(endDate, "end", tz),
			groupBy,
		);

		res.json(createSuccessResponse(result));
	} catch (err) {
		next(err);
	}
});

// The list-page subtitle: current state only, so no dates or grouping.
router.get("/page-snapshot", requirePermission("view_reports"), async (req, res, next) => {
	try {
		const orgId = req.user!.organization_id as string;
		const parsed = z.object({ page: z.enum(PAGES) }).safeParse(req.query);
		if (!parsed.success) {
			return res
				.status(400)
				.json(createErrorResponse(ErrorCodes.VALIDATION_ERROR, parsed.error.message));
		}
		const { page } = parsed.data;

		const refused = await ownerReadRefusal(orgId, page, PAGE_SUMMARY_MODULE);
		if (refused) {
			return res
				.status(403)
				.json(
					createErrorResponse(
						ErrorCodes.MODULE_NOT_IN_PLAN,
						`${refused.label} is not included in your plan`,
					),
				);
		}

		res.json(createSuccessResponse(await getPageSnapshot(orgId, page)));
	} catch (err) {
		next(err);
	}
});

export default router;
