import { ZodError } from "zod";
import { db } from "../db.js";
import { getScopedDb, type UserContext } from "../lib/context.js";
import { findForeignInventoryItemIds, unknownInventoryItemsMessage } from "../lib/inventory.js";
import {
	applyInventoryTaxableToNewLines,
	lineTaxFieldsForCreate,
	lineTaxFieldsForUpdate,
} from "../lib/inventoryTaxable.js";
import { findForeignTaxGroupIds } from "../lib/taxHelpers.js";
import { resolveDocumentLineage } from "../lib/documentLineage.js";
import { centsToDollars, formatCurrency, toCents } from "../lib/money.js";
import { isQBConnected, getOrgRealmId, getQBStatus } from "../services/quickbooksService.js";
import { mirrorInvoiceVoidToQuickBooks, pushInvoiceDetached } from "../services/qb/qbInvoices.js"
import { confirmQuickBooksTax } from "../services/qb/qbAstAuthority.js";
import {
	createInvoiceSchema,
	updateInvoiceSchema,
	createInvoicePaymentSchema,
	createInvoiceNoteSchema,
	updateInvoiceNoteSchema,
	type CreateRefundInput,
} from "../lib/validate/invoices.js";
import { Request } from "express";
import { invoice_status as InvoiceStatus } from "../../generated/prisma/enums.js";
import { type ListSpec, type ParsedList } from "../lib/listQuery.js";
import { andOfOrs, containsInsensitive, enumListParam, singleParam } from "../lib/listSearch.js";
import { logActivity, buildChanges } from "../services/logger.js";
import { parentBreadcrumb } from "./logsController.js";
import { Prisma } from "../../generated/prisma/client.js";
import { log } from "../services/appLogger.js";
import {
	assertValidInvoiceTransition,
	DocumentRuleError,
	InvalidTransitionError,
	isInvoiceFinalizingTransition,
} from "../lib/statusTransitions.js";
import {
	voidBlockedByAdjustmentReason,
	voidBlockedByPaymentReason,
} from "../services/disputeAdapters.js";
import { openDisputeStatusChangeRefusal } from "../services/disputeService.js";
import { ErrorCodes, createSuccessResponse, createErrorResponse, isClientMessage } from "../types/responses.js";
import {
	type CreateInvoicePayload,
	createInvoiceRecord,
	syncBilledAmounts,
	syncInvoicePaymentTotals,
	invoicePaidTotalCents,
	lockInvoiceRow,
	recomputeInvoiceTotals,
	lockInvoiceTaxSnapshot,
	invoiceInclude,
} from "../services/invoiceService.js";
import { logExternalSync } from "../services/qb/qbSyncLog.js";
import { pushPaymentDetached, deleteQBPayment } from "../services/qb/qbPayments.js"
import { markQbDiverged } from "../services/qb/qbDivergence.js";
import { isModuleOn } from "../services/entitlementService.js";
import { notifyDispatchers } from "./notificationsController.js";
import { dropClientTaxTotals, getEffectiveTaxMode } from "../services/tax/taxMode.js";
import { qbAstTaxCents } from "../services/tax/snapshot.js";
import { holdsKeptRate } from "../lib/recomputeDocumentTotals.js";

// ============================================================================
// INVOICE CRUD
// ============================================================================

export const INVOICE_LIST_SPEC = {
	sortable: [
		"issue_date",
		"due_date",
		"invoice_number",
		"total",
		"balance_due",
		"status",
		"client",
		"memo",
	] as const,
	defaultSort: "issue_date" as const,
	defaultDir: "desc" as const,
	statuses: Object.values(InvoiceStatus),
} satisfies ListSpec<string, InvoiceStatus>;

type InvoiceListQuery = ParsedList<
	(typeof INVOICE_LIST_SPEC.sortable)[number],
	InvoiceStatus
>;

const QB_FILTERS = ["tax_mismatch", "attention"] as const;

// Beyond the shared contract: the page also filters by client and by the
// QuickBooks attention views, and tells us whether the caller chose a sort.
export const parseInvoiceListExtras = (query: Request["query"]) => ({
	client_id: singleParam(query, "client_id"),
	qb: enumListParam(query, "qb", QB_FILTERS)?.[0],
	explicitSort: singleParam(query, "sort") !== undefined,
});

const INVOICE_LIST_SELECT = {
	id: true,
	invoice_number: true,
	status: true,
	client_id: true,
	// The page's Subject column.
	memo: true,
	issue_date: true,
	due_date: true,
	total: true,
	amount_paid: true,
	balance_due: true,
	qb_sync_status: true,
	qb_diverged_at: true,
	qb_diverged_reason: true,
	account_id: true,
	client: { select: { id: true, name: true } },
} satisfies Prisma.invoiceSelect;

// A QuickBooks flag left by a previously connected company says nothing about
// the current one, so these views only count rows from the connected realm.
const qbViewWhere = (
	status: { connected: boolean; realmId: string | null },
	view: (typeof QB_FILTERS)[number],
): Prisma.invoiceWhereInput => {
	if (!status.connected || !status.realmId) return { id: { in: [] } };
	return view === "tax_mismatch"
		? { account_id: status.realmId, qb_sync_status: "tax_mismatch" }
		: {
				account_id: status.realmId,
				// A diverged Void invoice still needs a person, so there is deliberately no status exclusion.
				OR: [
					{ qb_sync_status: { in: ["failed", "tax_mismatch"] } },
					{ qb_diverged_at: { not: null } },
				],
			};
};

// Within each of the two default segments: status order, then soonest due (undated last).
const DEFAULT_ORDER: Prisma.invoiceOrderByWithRelationInput[] = [
	{ status: "asc" },
	{ due_date: { sort: "asc", nulls: "last" } },
	{ issue_date: "desc" },
	{ id: "asc" },
];

const CLOSED: ("Paid" | "Void")[] = ["Paid", "Void"];
// Overdue / not overdue as explicit complements: a NOT() of the conjunction would
// drop rows with no due_date (NULL compares as unknown).
const overdueClause = (now: Date): Prisma.invoiceWhereInput => ({
	status: { notIn: CLOSED },
	due_date: { lt: now },
});
const notOverdueClause = (now: Date): Prisma.invoiceWhereInput => ({
	OR: [{ status: { in: CLOSED } }, { due_date: null }, { due_date: { gte: now } }],
});

const invoiceOrderBy = (
	parsed: InvoiceListQuery,
	explicitSort: boolean,
): Prisma.invoiceOrderByWithRelationInput[] => {
	if (!explicitSort) return DEFAULT_ORDER;
	const { sort, dir } = parsed;
	const primary: Prisma.invoiceOrderByWithRelationInput =
		sort === "client"
			? { client: { name: dir } }
			: sort === "issue_date" || sort === "due_date"
				? { [sort]: { sort: dir, nulls: "last" } }
				: { [sort]: dir };
	// id breaks ties so a page boundary never repeats or drops a row.
	return [primary, { id: "asc" }];
};

export const getInvoicesPage = async (
	organizationId: string,
	parsed: InvoiceListQuery,
	extras: ReturnType<typeof parseInvoiceListExtras>,
) => {
	const sdb = getScopedDb(organizationId);
	const status = await getQBStatus(organizationId);
	const qbWhere = extras.qb
		? qbViewWhere(status, extras.qb)
		: undefined;
	const where: Prisma.invoiceWhereInput = {
		...(parsed.status && { status: { in: parsed.status } }),
		...(extras.client_id && { client_id: extras.client_id }),
		...((parsed.from || parsed.to) && {
			issue_date: {
				...(parsed.from && { gte: parsed.from }),
				...(parsed.to && { lt: parsed.to }),
			},
		}),
		...qbWhere,
		...andOfOrs<Prisma.invoiceWhereInput>(parsed.q, (term) => [
			{ invoice_number: containsInsensitive(term) },
			{ client: { name: containsInsensitive(term) } },
			{ memo: containsInsensitive(term) },
		]),
	};
	const withRealm = <T extends { account_id: string }>({ account_id, ...row }: T) => ({
		...row,
		qb_current_realm: status.connected && account_id === status.realmId,
	});
	if (extras.explicitSort) {
		const [rows, total] = await Promise.all([
			sdb.invoice.findMany({
				where,
				select: INVOICE_LIST_SELECT,
				orderBy: invoiceOrderBy(parsed, true),
				skip: parsed.skip,
				take: parsed.take,
			}),
			sdb.invoice.count({ where }),
		]);
		return { rows: rows.map(withRealm), total };
	}
	// Default order puts overdue invoices ahead of everything, whatever their status.
	// That is not one orderBy, so the page is cut from the overdue set first and
	// topped up from the rest, with one `now` so the two sets never overlap.
	const now = new Date();
	const overdueWhere: Prisma.invoiceWhereInput = { AND: [where, overdueClause(now)] };
	const restWhere: Prisma.invoiceWhereInput = { AND: [where, notOverdueClause(now)] };
	const [total, overdueCount] = await Promise.all([
		sdb.invoice.count({ where }),
		sdb.invoice.count({ where: overdueWhere }),
	]);
	const overdueTake = Math.max(0, Math.min(parsed.take, overdueCount - parsed.skip));
	const restTake = parsed.take - overdueTake;
	const [overdueRows, restRows] = await Promise.all([
		overdueTake > 0
			? sdb.invoice.findMany({
					where: overdueWhere,
					select: INVOICE_LIST_SELECT,
					orderBy: DEFAULT_ORDER,
					skip: parsed.skip,
					take: overdueTake,
				})
			: [],
		restTake > 0
			? sdb.invoice.findMany({
					where: restWhere,
					select: INVOICE_LIST_SELECT,
					orderBy: DEFAULT_ORDER,
					skip: Math.max(0, parsed.skip - overdueCount),
					take: restTake,
				})
			: [],
	]);
	const rows = [...overdueRows, ...restRows].map(withRealm);
	return { rows, total };
};

/**
 * The page's header cards and QuickBooks banners, which used to be summed over
 * the whole array. Outstanding and Overdue are balances, Paid is billed total.
 */
export const getInvoicesSummary = async (organizationId: string) => {
	const sdb = getScopedDb(organizationId);
	const now = new Date();
	const qbStatus = await getQBStatus(organizationId);
	// Void is excluded here (the old page summed its balance_due too): voiding only
	// stamps voided_at and leaves balance_due, so counting it would overstate what is owed.
	const open: Prisma.invoiceWhereInput = { status: { notIn: CLOSED } };
	const [outstanding, overdue, paid, qbTaxMismatchCount, qbAttentionCount] = await Promise.all([
		sdb.invoice.aggregate({
			where: { ...open, OR: [{ due_date: null }, { due_date: { gte: now } }] },
			_sum: { balance_due: true },
			_count: true,
		}),
		sdb.invoice.aggregate({
			where: { ...open, ...overdueClause(now) },
			_sum: { balance_due: true },
			_count: true,
		}),
		sdb.invoice.aggregate({
			where: { status: "Paid" },
			_sum: { total: true },
			_count: true,
		}),
		sdb.invoice.count({ where: qbViewWhere(qbStatus, "tax_mismatch") }),
		sdb.invoice.count({ where: qbViewWhere(qbStatus, "attention") }),
	]);
	return {
		outstanding: { amount: Number(outstanding._sum.balance_due ?? 0), count: outstanding._count },
		overdue: { amount: Number(overdue._sum.balance_due ?? 0), count: overdue._count },
		paid: { amount: Number(paid._sum.total ?? 0), count: paid._count },
		qbTaxMismatchCount,
		qbAttentionCount,
	};
};

export const getAllInvoices = async (organizationId: string) => {
	const sdb = getScopedDb(organizationId);
	return await sdb.invoice.findMany({
		include: invoiceInclude,
		orderBy: { created_at: "desc" },
	});
};

/**
 * The invoice without its revision-chain walk. The PDF renderer, the email
 * sender and the pre-send transition guard all call this and none read
 * `lineage`, so resolving the two recursive CTEs here made every send pay for
 * a value nobody uses — twice, on POST /:id/send. getInvoiceDetail adds it.
 */
export const getInvoiceById = async (id: string, organizationId: string) => {
	const sdb = getScopedDb(organizationId);
	return await sdb.invoice.findFirst({
		where: { id },
		include: invoiceInclude,
		omit: { account_id: false },
	});
};

/**
 * The job and visit rows a line names that the join tables do not.
 *
 * `source_job_id` / `source_visit_id` are bare scalars with no FK, so no include
 * reaches them, and an adjustment inherits its root's line attribution without
 * the root's `invoice_job` rows. Kept out of `jobs` / `visits`: these are not
 * billing links, carry no `billed_amount`, and must never be summed as one.
 */
const resolveUnlinkedLineSources = async (
	invoice: {
		line_items: { source_job_id: string | null; source_visit_id: string | null }[];
		jobs: { job_id: string }[];
		visits: { visit_id: string }[];
	},
	organizationId: string,
) => {
	const linkedJobIds = new Set(invoice.jobs.map((j) => j.job_id));
	const linkedVisitIds = new Set(invoice.visits.map((v) => v.visit_id));

	const jobIds = new Set<string>();
	const visitIds = new Set<string>();
	for (const line of invoice.line_items) {
		if (line.source_job_id && !linkedJobIds.has(line.source_job_id)) {
			jobIds.add(line.source_job_id);
		}
		if (line.source_visit_id && !linkedVisitIds.has(line.source_visit_id)) {
			visitIds.add(line.source_visit_id);
		}
	}
	if (jobIds.size === 0 && visitIds.size === 0) return { jobs: [], visits: [] };

	// Scoped: an id copied down an adjustment chain is still an id, and cross-org
	// attribution must resolve to nothing, not to another org's job number.
	const sdb = getScopedDb(organizationId);
	const [jobs, visits] = await Promise.all([
		jobIds.size > 0
			? sdb.job.findMany({
					where: { id: { in: [...jobIds] } },
					select: invoiceInclude.jobs.include.job.select,
				})
			: [],
		visitIds.size > 0
			? sdb.job_visit.findMany({
					where: { id: { in: [...visitIds] } },
					select: invoiceInclude.visits.include.visit.select,
				})
			: [],
	]);
	return { jobs, visits };
};

/** getInvoiceById plus the resolved revision lineage — for the detail GET. */
export const getInvoiceDetail = async (id: string, organizationId: string) => {
	const invoice = await getInvoiceById(id, organizationId);
	if (!invoice) return null;
	const sdb = getScopedDb(organizationId);
	const [lineage, unlinked_sources, parentJob, status] = await Promise.all([
		resolveDocumentLineage("invoice", id, organizationId),
		resolveUnlinkedLineSources(invoice, organizationId),
		// The job recompute takes a kept rate from (recomputeDocumentTotals loadDocument).
		sdb.job.findFirst({
			where: { invoice_jobs: { some: { invoice_id: id } } },
			orderBy: { created_at: "asc" },
			select: { tax_snapshot: true },
		}),
		getQBStatus(organizationId),
	]);
	const { account_id, ...rest } = invoice;
	return {
		...rest,
		lineage,
		unlinked_sources,
		parent_tax_snapshot: parentJob?.tax_snapshot ?? null,
		qb_current_realm: status.connected && account_id === status.realmId,
	};
};

export const getInvoicesByClientId = async (clientId: string, organizationId: string) => {
	const sdb = getScopedDb(organizationId);
	return await sdb.invoice.findMany({
		where: { client_id: clientId },
		include: invoiceInclude,
		orderBy: { created_at: "desc" },
	});
};

export const getInvoicesByJobId = async (jobId: string, organizationId: string) => {
	const sdb = getScopedDb(organizationId);
	return await sdb.invoice.findMany({
		where: { jobs: { some: { job_id: jobId } } },
		include: invoiceInclude,
		orderBy: { created_at: "desc" },
	});
};

export const getInvoicesByVisitId = async (visitId: string, organizationId: string) => {
	const sdb = getScopedDb(organizationId);
	return await sdb.invoice.findMany({
		where: { visits: { some: { visit_id: visitId } } },
		include: invoiceInclude,
		orderBy: { created_at: "desc" },
	});
};

export const insertInvoice = async (req: Request, organizationId: string, context?: UserContext) => {
	try {
		const parsed = createInvoiceSchema.parse(req.body);

		let created: Awaited<ReturnType<typeof db.invoice.findFirst>> | undefined;

		for (let attempt = 0; attempt < 5; attempt++) {
			try {
				created = await createInvoiceRecord(
					parsed,
					organizationId,
					context?.dispatcherId,
				);

				// Transaction committed — log outside so it is never rolled back
				if (created) {
					await logActivity({
						event_type: "invoice.created",
						action: "created",
						entity_type: "invoice",
						entity_id: created.id,
						organization_id: organizationId,
						actor_type: context?.dispatcherId
							? "dispatcher"
							: context?.techId
								? "technician"
								: "system",
						actor_id: context?.dispatcherId ?? context?.techId,
						changes: {
							invoice_number: {
								old: null,
								new: created.invoice_number,
							},
							client_id: { old: null, new: created.client_id },
							total: { old: null, new: created.total },
							status: { old: null, new: created.status },
						},
						ip_address: context?.ipAddress,
						user_agent: context?.userAgent,
					});
				}
				if (created) pushInvoiceDetached(created.id, organizationId);

				break; // success — exit retry loop
			} catch (e) {
				// Retry on invoice_number unique constraint collision
				if (
					attempt < 4 &&
					e instanceof Prisma.PrismaClientKnownRequestError &&
					e.code === "P2002" &&
					(e.meta?.target as string[] | undefined)?.includes(
						"invoice_number",
					)
				) {
					continue;
				}
				throw e;
			}
		}

		return { err: "", item: created ?? undefined };
	} catch (e) {
		if (e instanceof ZodError) {
			return {
				err: `Validation failed: ${e.issues.map((i) => i.message).join(", ")}`,
			};
		}
		if (isClientMessage(e)) return { err: e.message };
		log.error({ err: e }, "Insert invoice error");
		throw e;
	}
};

export interface UpdateInvoiceOptions {
	/** The caller already ran the QuickBooks tax finalize gate (the send route, before emailing). */
	qbTaxConfirmed?: boolean;
	/**
	 * The acting user holds send_invoices, the only permission that can acknowledge a QuickBooks
	 * tax review. Derived server-side from the caller's permissions, never from the request body.
	 */
	canAckQbTaxReview?: boolean;
}

export interface QbTaxReviewRefusal {
	err: string;
	code: typeof ErrorCodes.QB_TAX_REVIEW;
	details: { qb_tax_cents: number; ours_cents: number; reason: string | null };
}

export const isQbTaxReviewRefusal = (result: object): result is QbTaxReviewRefusal =>
	(result as { code?: unknown }).code === ErrorCodes.QB_TAX_REVIEW;

export interface QbTaxZeroRefusal {
	err: string;
	code: typeof ErrorCodes.QB_TAX_ZERO;
	details: { items: string[]; line_ids: string[] };
}

export const isQbTaxZeroRefusal = (result: object): result is QbTaxZeroRefusal =>
	(result as { code?: unknown }).code === ErrorCodes.QB_TAX_ZERO;

/**
 * Finalize gate for AST realms. QuickBooks charging $0 where we tax refuses everyone (it is a
 * misconfigured item, not a judgement call). An unacknowledged delta refuses only someone who can
 * acknowledge it; "unavailable" proceeds on our estimate because QuickBooks being down never
 * blocks billing.
 */
export const qbTaxFinalizeRefusal = async (
	invoiceId: string,
	organizationId: string,
	canAck = true,
): Promise<QbTaxReviewRefusal | QbTaxZeroRefusal | null> => {
	const confirmed = await confirmQuickBooksTax(invoiceId, organizationId);
	if (confirmed.status === "zero_blocked") {
		const items = confirmed.items ?? [];
		return {
			err: `QuickBooks charged no tax. Check the sales tax category on these QuickBooks items: ${items.join(", ")}`,
			code: ErrorCodes.QB_TAX_ZERO,
			details: { items, line_ids: confirmed.lineIds ?? [] },
		};
	}
	if (confirmed.status !== "needs_ack" || !canAck) return null;
	const qbCents = confirmed.qbTaxCents ?? 0;
	const oursCents = confirmed.oursCents ?? 0;
	return {
		err: `QuickBooks calculated ${formatCurrency(qbCents / 100)} (you estimated ${formatCurrency(oursCents / 100)}). Acknowledge the tax review to continue.`,
		code: ErrorCodes.QB_TAX_REVIEW,
		details: { qb_tax_cents: qbCents, ours_cents: oursCents, reason: confirmed.reason ?? null },
	};
};

export const updateInvoice = async (
	req: Request,
	organizationId: string,
	context?: UserContext,
	options: UpdateInvoiceOptions = {},
) => {
	try {
		const id = req.params.id as string;
		const taxMode = await getEffectiveTaxMode(organizationId);
		const raw = updateInvoiceSchema.parse(req.body);

		const sdb = getScopedDb(organizationId);
		const existing = await sdb.invoice.findFirst({
			where: { id },
			include: { line_items: true },
		});
		if (!existing) return { err: "Invoice not found" };

		const isLocked =
			existing.tax_snapshot != null &&
			(existing.tax_snapshot as { locked_at?: string }).locked_at !== "draft";
		const sentTotals = [
			raw.subtotal,
			raw.tax_rate,
			raw.tax_amount,
			raw.discount_amount,
			raw.total,
		].some((v) => v !== undefined);
		// A draft holding a kept address rate (its own, or its job's) is taxed server-side, as in
		// auto mode; the editor's flat-rate figures would overwrite the recompute.
		const keptDraft =
			taxMode !== "auto" &&
			!isLocked &&
			sentTotals &&
			(await holdsKeptRate("invoice", id, sdb as unknown as Prisma.TransactionClient));
		const parsed = dropClientTaxTotals(raw, keptDraft ? "auto" : taxMode);

		if (existing.status === "Void") {
			return { err: "Void invoices cannot be modified" };
		}

		// Moving an invoice out of Disputed from here strands the dispute: the
		// resolve endpoint requires the invoice to still be Disputed, and Void
		// is terminal, so the open row could never be closed — and it holds the
		// one-open-dispute index forever. Resolution is the only exit.
		if (parsed.status && parsed.status !== existing.status) {
			const openRefusal = await openDisputeStatusChangeRefusal(
				sdb as unknown as Prisma.TransactionClient,
				"invoice",
				id,
			);
			if (openRefusal) return { err: openRefusal };
		}

		if (parsed.status === "Void" && !parsed.void_reason) {
			return { err: "void_reason is required when voiding an invoice" };
		}

		// Before the transaction, because the void write also stamps voided_at
		// and fires voidQBInvoice — a partially-paid invoice was being voided
		// in QuickBooks with its payment rows still standing. Same rule the
		// dispute outcomes enforce, same sentence, one source. This read is the
		// fast refusal only; the transaction re-judges from the rows under lock.
		if (parsed.status === "Void") {
			const blocked = voidBlockedByPaymentReason(
				centsToDollars(toCents(existing.amount_paid)),
			);
			if (blocked) return { err: blocked };
			// The rule Repeal enforces too: an adjustment is its own live
			// document, so voiding the invoice it adjusts would leave the credit
			// standing in receivables against a dead parent.
			const liveAdjustments = await sdb.invoice.findMany({
				where: { adjusts_invoice_id: id, status: { not: "Void" } },
				select: { invoice_number: true },
			});
			const adjusted = voidBlockedByAdjustmentReason(liveAdjustments);
			if (adjusted) return { err: adjusted };
		}

		// Enforce valid status transitions
		if (parsed.status && parsed.status !== existing.status) {
			try {
				assertValidInvoiceTransition(existing.status, parsed.status);
			} catch (e) {
				if (e instanceof InvalidTransitionError) {
					return { err: e.message };
				}
				throw e;
			}
		}

		const { line_items: _li, ...parsedScalars } = parsed;

		const changes = buildChanges(existing, parsedScalars, [
			"status",
			"issue_date",
			"due_date",
			"payment_terms_days",
			"sent_at",
			"viewed_at",
			"subtotal",
			"tax_rate",
			"tax_amount",
			"discount_type",
			"discount_value",
			"discount_amount",
			"total",
			"memo",
			"internal_notes",
			"void_reason",
		] as const);

		// Did anything that QuickBooks mirrors change? Drives both the
		// qb_sync_status write below and whether we fire a re-push.
		const qbRelevantChanged =
			parsed.line_items !== undefined ||
			"status" in changes ||
			"due_date" in changes ||
			"memo" in changes ||
			"discount_type" in changes ||
			"discount_value" in changes ||
			"total" in changes;

		// Returned rather than thrown: the catch below collapses every non-Zod
		// Error into "Internal server error".
		if (parsed.line_items && parsed.line_items.length > 0) {
			const foreignItems = await findForeignInventoryItemIds(
				sdb,
				organizationId,
				parsed.line_items.map((li) => li.inventory_item_id),
			);
			if (foreignItems.length > 0) {
				return { err: unknownInventoryItemsMessage(foreignItems) };
			}
			const foreignGroups = await findForeignTaxGroupIds(
				sdb,
				organizationId,
				parsed.line_items.map((li) => li.tax_group_id),
			);
			if (foreignGroups.length > 0) {
				return { err: `Tax group not found: ${foreignGroups.join(", ")}` };
			}
		}

		// Before the transaction: the confirm pushes to QuickBooks and writes the adopted figure
		// onto the draft, which the lock below then keeps (recompute re-applies it).
		if (
			!options.qbTaxConfirmed &&
			isInvoiceFinalizingTransition(existing.status, parsed.status)
		) {
			// The gates below judge the stored draft; inputs changed in the same request would
			// finalize unjudged.
			const taxInputs = [parsed.line_items];
			if (taxMode === "auto" && taxInputs.some((v) => v !== undefined)) {
				return { err: "Save changes before finalizing." };
			}
			// A review never hard-blocks someone who cannot clear it. They finalize on
			// QuickBooks' adopted figure and the review stays open for a send_invoices holder.
			const refusal = await qbTaxFinalizeRefusal(
				id,
				organizationId,
				!!options.canAckQbTaxReview,
			);
			if (refusal) return refusal;
		}

		const updated = await sdb.$transaction(async (tx) => {
			// The check above read amount_paid before any lock; a payment
			// committing since would be stranded on a void invoice. Re-judged
			// from the rows under the lock the payment paths take.
			if (parsed.status === "Void") {
				const txc = tx as unknown as Prisma.TransactionClient;
				await lockInvoiceRow(txc, id, organizationId);
				const paidCents = await invoicePaidTotalCents(id, txc);
				const blocked = voidBlockedByPaymentReason(
					centsToDollars(paidCents),
				);
				if (blocked) throw new DocumentRuleError(blocked);
			}

			// ── Line item replacement ──────────────────────────────────────
			if (parsed.line_items !== undefined) {
				// Guard: cannot modify line items on a finalized (snapshot-locked) invoice
				if (isLocked) {
					throw new DocumentRuleError(
						"This invoice is no longer a draft — its line items are locked. Issue an adjustment instead.",
					);
				}

				const incoming = parsed.line_items;
				const existingIds = new Set(
					existing.line_items.map((i) => i.id),
				);
				const incomingIds = new Set(
					incoming.filter((i) => i.id).map((i) => i.id!),
				);
				// New lines take the inventory default; existing lines keep theirs.
				const withInventoryTaxable = await applyInventoryTaxableToNewLines(
					tx,
					organizationId,
					incoming,
					existingIds,
				);

				for (const item of existing.line_items) {
					if (!incomingIds.has(item.id)) {
						await tx.invoice_line_item.delete({
							where: { id: item.id },
						});
					}
				}

				for (const item of incoming) {
					if (item.id && existingIds.has(item.id)) {
						await tx.invoice_line_item.update({
							where: { id: item.id },
							data: {
								name: item.name,
								description: item.description ?? null,
								quantity: item.quantity,
								unit_price: item.unit_price,
								total:
									item.total !== undefined
										? item.total
										: item.quantity * item.unit_price,
								item_type: item.item_type ?? null,
								sort_order: item.sort_order ?? 0,
								source_job_id: item.source_job_id ?? null,
								source_visit_id: item.source_visit_id ?? null,
								inventory_item_id: item.inventory_item_id ?? null,
								...lineTaxFieldsForUpdate(item),
							},
						});
					} else {
						await tx.invoice_line_item.create({
							data: {
								invoice_id: id,
								name: item.name,
								description: item.description ?? null,
								quantity: item.quantity,
								unit_price: item.unit_price,
								total:
									item.total !== undefined
										? item.total
										: item.quantity * item.unit_price,
								item_type: item.item_type ?? null,
								sort_order: item.sort_order ?? 0,
								source_job_id: item.source_job_id ?? null,
								source_visit_id: item.source_visit_id ?? null,
								inventory_item_id: item.inventory_item_id ?? null,
								...lineTaxFieldsForCreate(withInventoryTaxable(item)),
							},
						});
					}
				}

				// Recompute billed_amount for all linked jobs and visits
				// from the now-current line items' source attribution.
				await syncBilledAmounts(id, tx as unknown as Prisma.TransactionClient);

				// Recompute invoice tax totals via taxEngine
				await recomputeInvoiceTotals(id, organizationId, tx as unknown as Prisma.TransactionClient);
			}

			// Recompute when discount changes without a line_items replacement
			const discountChanged =
				parsed.discount_type !== undefined || parsed.discount_value !== undefined;
			if (discountChanged && parsed.line_items === undefined && !isLocked) {
				await tx.invoice.update({
					where: { id },
					data: {
						...(parsed.discount_type !== undefined && {
							discount_type: parsed.discount_type,
						}),
						...(parsed.discount_value !== undefined && {
							discount_value: parsed.discount_value,
						}),
					},
				});
				await recomputeInvoiceTotals(id, organizationId, tx as unknown as Prisma.TransactionClient);
			}

			/**
			 * Finalization — this app's posting act. It freezes the tax basis
			 * and dates the document, and it fires on the FIRST EXIT FROM
			 * DRAFT, not on a particular target status.
			 *
			 * Issued and Sent are two delivery choices, not two steps: Issued
			 * means "it is final and I am delivering it myself" (download the
			 * PDF, hand it over, use your own mail), Sent means "it is final
			 * and the system emailed it". Both commit to the same claim for the
			 * same amount, so both must freeze the same way — keying this on
			 * `=== "Issued"` left the emailed path unfrozen and undated.
			 *
			 * Void is excluded on purpose: killing a draft commits to nothing.
			 */
			const finalizedAt = isInvoiceFinalizingTransition(
				existing.status,
				parsed.status,
			)
				? new Date()
				: undefined;

			/**
			 * Both doors date the document. The `parsed.status === "Sent"`
			 * fallback is a safety net for rows finalized before this stamped
			 * on both doors — a document in the client's hands must carry a
			 * date, and reports fall back to created_at when it is null, which
			 * dates the revenue to when the draft was first opened.
			 * `!existing.issue_date` keeps it idempotent and preserves the
			 * TxnDate on invoices imported from QuickBooks.
			 */
			const issueDateStamp =
				finalizedAt ??
				(parsed.status === "Sent" ? new Date() : undefined);

			// Manual mode keeps the client's totals, but an adopted QuickBooks figure (re-applied by
			// recompute above, or written by the finalize confirm) outranks the client's estimate.
			let keepClientTotals = !isLocked && !keptDraft && taxMode !== "auto";
			if (keepClientTotals && sentTotals) {
				const current = await tx.invoice.findFirst({
					where: { id },
					select: { tax_snapshot: true },
				});
				if (qbAstTaxCents(current?.tax_snapshot) != null) keepClientTotals = false;
			}

			const invoice = await tx.invoice.update({
				where: { id },
				data: {
					...(parsed.status !== undefined && {
						status: parsed.status,
					}),
					...(parsed.issue_date !== undefined && {
						issue_date: parsed.issue_date,
					}),
					...(parsed.due_date !== undefined && {
						due_date: parsed.due_date,
					}),
					...(parsed.payment_terms_days !== undefined && {
						payment_terms_days: parsed.payment_terms_days,
					}),
					...(parsed.sent_at !== undefined && {
						sent_at: parsed.sent_at,
					}),
					...(parsed.viewed_at !== undefined && {
						viewed_at: parsed.viewed_at,
					}),
					...(keepClientTotals && parsed.subtotal !== undefined && {
						subtotal: parsed.subtotal,
					}),
					...(keepClientTotals && parsed.tax_rate !== undefined && {
						tax_rate: parsed.tax_rate,
					}),
					...(keepClientTotals && parsed.tax_amount !== undefined && {
						tax_amount: parsed.tax_amount,
					}),
					...(!isLocked && !discountChanged && parsed.discount_type !== undefined && {
						discount_type: parsed.discount_type,
					}),
					...(!isLocked && !discountChanged && parsed.discount_value !== undefined && {
						discount_value: parsed.discount_value,
					}),
					...(keepClientTotals && !discountChanged && parsed.discount_amount !== undefined && {
						discount_amount: parsed.discount_amount,
					}),
					...(keepClientTotals && parsed.total !== undefined && { total: parsed.total }),
					...(parsed.memo !== undefined && { memo: parsed.memo }),
					...(parsed.internal_notes !== undefined && {
						internal_notes: parsed.internal_notes,
					}),
					...(parsed.void_reason !== undefined && {
						void_reason: parsed.void_reason,
					}),
					...(finalizedAt !== undefined &&
						!existing.issued_at && { issued_at: finalizedAt }),
					...(parsed.status === "Sent" &&
						!existing.sent_at && { sent_at: new Date() }),
					...(issueDateStamp !== undefined &&
						!existing.issue_date && {
							issue_date: issueDateStamp,
						}),
					...(parsed.status === "Void" && {
						voided_at: new Date(),
					}),
					...(keepClientTotals && parsed.total !== undefined && {
						balance_due: centsToDollars(
							Math.max(
								0,
								toCents(parsed.total) - toCents(existing.amount_paid),
							),
						),
					}),
					...(parsed.qb_sync_status !== undefined
						? { qb_sync_status: parsed.qb_sync_status }
						: qbRelevantChanged
							? { qb_sync_status: "not_synced" }
							: {}),
				},
				include: invoiceInclude,
			});

			// Voiding an adjustment has to stop its credit counting against the
			// job; every void door re-derives the chain.
			if (parsed.status === "Void") {
				await syncBilledAmounts(id, tx as unknown as Prisma.TransactionClient);
			}

			// Freeze the tax basis on whichever door the document left Draft
			// through. Without this on the Sent branch, an invoice the client
			// is already holding keeps editable line items: isLocked is
			// derived from the snapshot, so an unlocked snapshot means the
			// server still accepts a line-item rewrite.
			if (finalizedAt !== undefined) {
				await lockInvoiceTaxSnapshot(
					id,
					organizationId,
					tx as unknown as Prisma.TransactionClient,
					finalizedAt,
				);
			}

			return invoice;
		});

		// QB sync — fire only when a QB-mirrored field changed
		if (qbRelevantChanged) {
			if (parsed.status === "Void") {
				mirrorInvoiceVoidToQuickBooks(
					organizationId,
					id,
					existing.qb_invoice_id,
					...(existing.qb_credit_memo_id
						? [
								{
									id: existing.qb_credit_memo_id,
									appliedPaymentId: existing.qb_credit_applied_payment_id,
								},
							]
						: []),
				);
			} else {
				pushInvoiceDetached(updated.id, organizationId);
			}
		}

		if (Object.keys(changes).length > 0) {
			await logActivity({
				event_type: "invoice.updated",
				action: "updated",
				entity_type: "invoice",
				entity_id: id,
				organization_id: organizationId,
				actor_type: context?.dispatcherId
					? "dispatcher"
					: context?.techId
						? "technician"
						: "system",
				actor_id: context?.dispatcherId ?? context?.techId,
				changes: { ...changes, _invoice_number: { old: null, new: existing.invoice_number } },
				ip_address: context?.ipAddress,
				user_agent: context?.userAgent,
			});
		}

		return { err: "", item: updated };
	} catch (e) {
		if (e instanceof ZodError) {
			return {
				err: `Validation failed: ${e.issues.map((i) => i.message).join(", ")}`,
			};
		}
		// A rule refusing the write is the caller's answer, not a fault, so it
		// must not flatten into "Internal server error".
		if (e instanceof DocumentRuleError) {
			return { err: e.message };
		}
		// An unrecognised throw is a fault, not the caller's answer. Returning
		// a string here mapped it to 400 at the route and kept it out of the
		// 5xx metrics; rethrow so the global handler logs it and answers 500.
		throw e;
	}
};

export const deleteInvoice = async (id: string, organizationId: string, context?: UserContext) => {
	try {
		const sdb = getScopedDb(organizationId);
		const existing = await sdb.invoice.findFirst({ where: { id } });
		if (!existing) return { err: "Invoice not found" };

		if (existing.status !== "Draft") {
			return {
				err: "Only Draft invoices can be deleted. Void the invoice instead.",
			};
		}

		await sdb.invoice.delete({ where: { id } });

		await logActivity({
			event_type: "invoice.deleted",
			action: "deleted",
			entity_type: "invoice",
			entity_id: id,
			organization_id: organizationId,
			actor_type: context?.dispatcherId
				? "dispatcher"
				: context?.techId
					? "technician"
					: "system",
			actor_id: context?.dispatcherId ?? context?.techId,
			changes: {
				invoice_number: { old: existing.invoice_number, new: null },
				status: { old: existing.status, new: null },
				total: { old: existing.total, new: null },
			},
			ip_address: context?.ipAddress,
			user_agent: context?.userAgent,
		});

		return { err: "", item: { id } };
	} catch (e) {
		log.error({ err: e }, "Delete invoice error");
		if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
			return { err: "This invoice is part of a dispute, so it can't be deleted." };
		}
		throw e;
	}
};

// ============================================================================
// PAYMENTS
// ============================================================================

export const getInvoicePayments = async (invoiceId: string, organizationId: string) => {
	const sdb = getScopedDb(organizationId);
	return await sdb.invoice_payment.findMany({
		where: { invoice_id: invoiceId },
		orderBy: { paid_at: "asc" },
		include: {
			recorded_by_dispatcher: { select: { id: true, name: true } },
			recorded_by_tech: { select: { id: true, name: true } },
		},
	});
};

export const insertInvoicePayment = async (
	invoiceId: string,
	data: unknown,
	organizationId: string,
	context?: UserContext,
) => {
	try {
		const parsed = createInvoicePaymentSchema.parse(data);

		const sdb = getScopedDb(organizationId);
		// Every check below reads under the invoice row lock. Payments stay
		// allowed while a dispute is open, so a payment racing a Repeal on
		// the same invoice is ordinary use: resolveDispute takes the same lock,
		// and whichever commits second reads the other's write instead of both
		// passing a money check made against stale rows.
		const outcome = await sdb.$transaction(async (tx) => {
			const txc = tx as unknown as Prisma.TransactionClient;
			await lockInvoiceRow(txc, invoiceId, organizationId);

			const invoice = await tx.invoice.findFirst({
				where: { id: invoiceId },
			});
			if (!invoice) return { err: "Invoice not found" };

			if (invoice.status === "Void") {
				return { err: "Cannot record payment on a void invoice" };
			}

			// A draft is not yet a receivable, so there is nothing to pay against
			// it. This is not only a bookkeeping nicety: syncInvoicePaymentTotals
			// writes the payment-derived status directly, bypassing both the
			// transition table and updateInvoice, so a payment on a draft promoted
			// it straight to PartiallyPaid/Paid without ever finalizing — no
			// issued_at, no issue_date (which dates the revenue to when the draft
			// was opened), and no locked tax snapshot, leaving a PAID invoice whose
			// line items the server still accepted a rewrite of. Issue or email the
			// invoice first; both doors finalize it.
			// The UI has always refused this; the server now agrees.
			if (invoice.status === "Draft") {
				return {
					err: "Create or send the invoice before recording a payment.",
				};
			}

			const amountCents = toCents(parsed.amount);
			const alreadyPaidCents = await invoicePaidTotalCents(invoiceId, txc);
			if (alreadyPaidCents + amountCents > toCents(invoice.total)) {
				return { err: "Payment would exceed invoice total" };
			}

			const payment = await tx.invoice_payment.create({
				data: {
					invoice_id: invoiceId,
					amount: centsToDollars(amountCents),
					paid_at: parsed.paid_at ?? new Date(),
					method: parsed.method ?? null,
					note: parsed.note ?? null,
					recorded_by_dispatcher_id: context?.dispatcherId ?? null,
					recorded_by_tech_id: context?.techId ?? null,
				},
			});

			await syncInvoicePaymentTotals(invoiceId, txc);

			return { err: "", payment, invoiceNumber: invoice.invoice_number };
		});
		if (!outcome.payment) return { err: outcome.err };
		const created = outcome.payment;

		await logActivity({
			event_type: "invoice_payment.created",
			action: "created",
			entity_type: "invoice_payment",
			entity_id: created.id,
			organization_id: organizationId,
			actor_type: context?.dispatcherId
				? "dispatcher"
				: context?.techId
					? "technician"
					: "system",
			actor_id: context?.dispatcherId ?? context?.techId,
			changes: {
				invoice_id: { old: null, new: invoiceId },
				amount: { old: null, new: parsed.amount },
				method: { old: null, new: parsed.method ?? null },
				_invoice_number: { old: null, new: outcome.invoiceNumber },
			},
			ip_address: context?.ipAddress,
			user_agent: context?.userAgent,
		});

		notifyDispatchers({
			type: "invoice_paid",
			title: `Payment on Invoice ${outcome.invoiceNumber}`,
			body: `${formatCurrency(parsed.amount)} recorded${parsed.method ? ` by ${parsed.method}` : ""}.`,
			actionUrl: `/dispatch/invoices/${invoiceId}`,
		}, organizationId, context?.dispatcherId).catch((err: unknown) =>
			log.error({ err, invoiceId, organizationId }, "Could not notify dispatchers of a payment"),
		);

		pushPaymentDetached(created.id, invoiceId, organizationId);

		return { err: "", item: created };
	} catch (e) {
		if (e instanceof ZodError) {
			return {
				err: `Validation failed: ${e.issues.map((i) => i.message).join(", ")}`,
			};
		}
		log.error({ err: e }, "Insert invoice payment error");
		throw e;
	}
};

export const deleteInvoicePayment = async (
	invoiceId: string,
	paymentId: string,
	organizationId: string,
	context?: UserContext,
) => {
	try {
		const sdb = getScopedDb(organizationId);
		// Under the same lock insertInvoicePayment and recordRefund take, so a
		// delete racing a refund cannot both pass a check made against stale
		// rows and leave the invoice with more refunded than paid.
		const outcome = await sdb.$transaction(async (tx) => {
			const txc = tx as unknown as Prisma.TransactionClient;
			await lockInvoiceRow(txc, invoiceId, organizationId);

			const invoice = await tx.invoice.findFirst({
				where: { id: invoiceId },
			});
			if (!invoice) return { err: "Invoice not found" };
			if (invoice.status === "Void") {
				return { err: "Cannot modify payments on a void invoice" };
			}

			const payment = await tx.invoice_payment.findFirst({
				where: { id: paymentId, invoice_id: invoiceId },
				omit: { account_id: false },
			});
			if (!payment) return { err: "Payment not found" };

			// Deleting this row mirrors as a delete of the whole QB payment,
			// and that webhook would take the other invoices' rows with it.
			if (payment.qb_payment_id) {
				const siblings = await tx.invoice_payment.count({
					where: {
						qb_payment_id: payment.qb_payment_id,
						account_id: payment.account_id,
						id: { not: paymentId },
					},
				});
				if (siblings > 0) {
					return {
						err: "This payment is split across several invoices in QuickBooks. Change it in QuickBooks.",
						status: 409,
						code: ErrorCodes.QB_SPLIT_PAYMENT,
					};
				}
			}

			// A refund row is negative, so deleting one only raises the total;
			// deleting a positive payment a refund was drawn against would
			// leave a net-negative paid total with no money behind the refund.
			const paidCents = await invoicePaidTotalCents(invoiceId, txc);
			if (paidCents - toCents(payment.amount) < 0) {
				return {
					err: "This payment has refunds recorded against it. Delete the refund first.",
				};
			}

			await tx.invoice_payment.delete({ where: { id: paymentId } });
			await syncInvoicePaymentTotals(invoiceId, txc);
			return { err: "", payment };
		});
		if (!outcome.payment) {
			return { err: outcome.err, status: outcome.status, code: outcome.code };
		}
		const existing = outcome.payment;

		// The delete is committed: nothing below may turn it into an error.
		try {
			await logActivity({
				event_type: "invoice_payment.deleted",
				action: "deleted",
				entity_type: "invoice_payment",
				entity_id: paymentId,
				organization_id: organizationId,
				actor_type: context?.dispatcherId
					? "dispatcher"
					: context?.techId
						? "technician"
						: "system",
				actor_id: context?.dispatcherId ?? context?.techId,
				changes: {
					invoice_id: { old: invoiceId, new: null },
					amount: { old: existing.amount, new: null },
					...parentBreadcrumb("invoice", invoiceId),
				},
				ip_address: context?.ipAddress,
				user_agent: context?.userAgent,
			});
		} catch (err) {
			log.error(
				{ err, invoiceId, paymentId, organizationId },
				"Payment deleted, but recording it in the activity log failed",
			);
		}

		try {
			await mirrorPaymentDeleteToQuickBooks(invoiceId, existing, organizationId);
		} catch (err) {
			log.error(
				{ err, invoiceId, paymentId, organizationId },
				"Payment deleted, but mirroring the delete to QuickBooks failed",
			);
		}

		return { err: "", item: { id: paymentId } };
	} catch (e) {
		log.error({ err: e }, "Delete invoice payment error");
		throw e;
	}
};

// The payment is gone here but still in QuickBooks whenever this cannot delete
// it there; a re-push cannot remove it, so the invoice is flagged for a person.
async function mirrorPaymentDeleteToQuickBooks(
	invoiceId: string,
	payment: { qb_payment_id: string | null; account_id: string | null },
	organizationId: string,
): Promise<void> {
	const qbPaymentId = payment.qb_payment_id;
	// Only a payment synced to the connected company exists there to delete.
	if (!qbPaymentId) return;
	if (payment.account_id !== (await getOrgRealmId(organizationId))) return;

	const reachable =
		(await isModuleOn(organizationId, "quickbooks")) && (await isQBConnected(organizationId));
	if (!reachable) {
		await markQbDiverged(invoiceId, organizationId, "qb_payment_delete_failed");
		return;
	}
	deleteQBPayment(qbPaymentId, organizationId).catch(async (e) => {
		await logExternalSync({
			provider: "quickbooks",
			external_id: qbPaymentId,
			entity_type: "payment",
			action: "delete_failed",
			payload: { message: String(e) },
			organization_id: organizationId,
		});
		await markQbDiverged(invoiceId, organizationId, "qb_payment_delete_failed");
	});
}

/**
 * Records a refund as a negative invoice_payment row — same table, same
 * syncInvoicePaymentTotals arithmetic, no new model. Recording a refund does
 * not move money: the card/bank action happens outside the system (Housecall
 * Pro model). Refund rows are never pushed to QuickBooks — qb_payment_id
 * stays null and qb_sync_status is untouched. Instead, an invoice already in
 * the connected QuickBooks company is flagged diverged after the refund
 * commits, so someone records the refund there by hand.
 *
 * Return shape follows this file's convention (insertInvoicePayment above):
 * `{ err: "", item }` on success, `{ err: "<message>" }` on failure — NOT the
 * bare-object-or-{err} shape some other callers use.
 */
export const recordRefund = async (
	invoiceId: string,
	input: CreateRefundInput,
	organizationId: string,
	context: UserContext,
) => {
	const sdb = getScopedDb(organizationId);

	const result = await sdb.$transaction(async (tx) => {
		const txc = tx as unknown as Prisma.TransactionClient;

		// Lock the invoice before reading it: two near-simultaneous refunds
		// (double-click, client retry) must not both read the same
		// pre-refund paid total and both pass the ceiling check below.
		await lockInvoiceRow(txc, invoiceId, organizationId);

		const invoice = await tx.invoice.findFirst({ where: { id: invoiceId } });
		if (!invoice) return { err: "Invoice not found" };
		if (invoice.status === "Void") return { err: "Void invoices cannot be modified" };

		// Derived from the payment rows rather than the cached amount_paid
		// column: under the lock this is authoritative, where the cached
		// column is a denormalisation that can drift.
		const paidCents = await invoicePaidTotalCents(invoiceId, txc);
		const refundCents = toCents(input.amount);
		if (refundCents > paidCents) {
			return {
				err: `Cannot refund ${centsToDollars(refundCents).toFixed(2)} — only ${centsToDollars(paidCents).toFixed(2)} has been paid on this invoice.`,
			};
		}

		const refund = await tx.invoice_payment.create({
			data: {
				invoice_id: invoiceId,
				amount: centsToDollars(-refundCents),
				note: input.reason,
				method: input.method ?? null,
				recorded_by_dispatcher_id: context.dispatcherId ?? null,
			},
		});

		// amount_paid is the signed sum, so a refunded invoice falls back out
		// of Paid on its own.
		await syncInvoicePaymentTotals(invoiceId, txc);

		await logActivity({
			event_type: "invoice_payment.refunded",
			action: "created",
			entity_type: "invoice_payment",
			entity_id: refund.id,
			organization_id: organizationId,
			actor_type: context.dispatcherId ? "dispatcher" : "system",
			actor_id: context.dispatcherId,
			reason: input.reason,
			changes: {
				amount_paid: {
					old: centsToDollars(paidCents),
					new: centsToDollars(paidCents - refundCents),
				},
				_invoice_number: { old: null, new: invoice.invoice_number },
			},
			ip_address: context.ipAddress,
			user_agent: context.userAgent,
		});

		return { err: "", item: refund };
	});

	if (!result.err) {
		// The refund is committed; a failed flag must not turn it into an error.
		await markQbDiverged(invoiceId, organizationId, "refund_not_in_qb").catch((e) =>
			log.error({ err: e, invoiceId }, "Flag QuickBooks divergence after refund failed"),
		);
	}
	return result;
};

// ============================================================================
// NOTES
// ============================================================================

export const getInvoiceNotes = async (invoiceId: string, organizationId: string) => {
	const sdb = getScopedDb(organizationId);
	return await sdb.invoice_note.findMany({
		where: { invoice_id: invoiceId },
		orderBy: { created_at: "desc" },
		include: {
			creator_tech: { select: { id: true, name: true, email: true } },
			creator_dispatcher: {
				select: { id: true, name: true, email: true },
			},
			last_editor_tech: { select: { id: true, name: true, email: true } },
			last_editor_dispatcher: {
				select: { id: true, name: true, email: true },
			},
		},
	});
};

export const insertInvoiceNote = async (
	invoiceId: string,
	data: unknown,
	organizationId: string,
	context?: UserContext,
) => {
	try {
		const parsed = createInvoiceNoteSchema.parse(data);

		const sdb = getScopedDb(organizationId);
		const invoice = await sdb.invoice.findFirst({
			where: { id: invoiceId },
		});
		if (!invoice) return { err: "Invoice not found" };

		const created = await sdb.invoice_note.create({
			data: {
				organization_id: organizationId,
				invoice_id: invoiceId,
				content: parsed.content,
				creator_tech_id: context?.techId ?? null,
				creator_dispatcher_id: context?.dispatcherId ?? null,
				last_editor_tech_id: context?.techId ?? null,
				last_editor_dispatcher_id: context?.dispatcherId ?? null,
			},
			include: {
				creator_tech: {
					select: { id: true, name: true, email: true },
				},
				creator_dispatcher: {
					select: { id: true, name: true, email: true },
				},
			},
		});

		await logActivity({
			event_type: "invoice_note.created",
			action: "created",
			entity_type: "invoice_note",
			entity_id: created.id,
			organization_id: organizationId,
			actor_type: context?.dispatcherId
				? "dispatcher"
				: context?.techId
					? "technician"
					: "system",
			actor_id: context?.dispatcherId ?? context?.techId,
			changes: {
				invoice_id: { old: null, new: invoiceId },
				content: { old: null, new: parsed.content },
			},
			ip_address: context?.ipAddress,
			user_agent: context?.userAgent,
		});

		return { err: "", item: created };
	} catch (e) {
		if (e instanceof ZodError) {
			return {
				err: `Validation failed: ${e.issues.map((i) => i.message).join(", ")}`,
			};
		}
		log.error({ err: e }, "Insert invoice note error");
		throw e;
	}
};

export const updateInvoiceNote = async (
	invoiceId: string,
	noteId: string,
	data: unknown,
	organizationId: string,
	context?: UserContext,
) => {
	try {
		const parsed = updateInvoiceNoteSchema.parse(data);

		const sdb = getScopedDb(organizationId);
		const existing = await sdb.invoice_note.findFirst({
			where: { id: noteId, invoice_id: invoiceId },
		});
		if (!existing) return { err: "Note not found" };

		const updated = await sdb.invoice_note.update({
			where: { id: noteId },
			data: {
				...(parsed.content !== undefined && {
					content: parsed.content,
				}),
				last_editor_tech_id: context?.techId ?? null,
				last_editor_dispatcher_id: context?.dispatcherId ?? null,
			},
			include: {
				creator_tech: {
					select: { id: true, name: true, email: true },
				},
				creator_dispatcher: {
					select: { id: true, name: true, email: true },
				},
				last_editor_tech: {
					select: { id: true, name: true, email: true },
				},
				last_editor_dispatcher: {
					select: { id: true, name: true, email: true },
				},
			},
		});

		if (parsed.content !== undefined) {
			await logActivity({
				event_type: "invoice_note.updated",
				action: "updated",
				entity_type: "invoice_note",
				entity_id: noteId,
				organization_id: organizationId,
				actor_type: context?.dispatcherId
					? "dispatcher"
					: context?.techId
						? "technician"
						: "system",
				actor_id: context?.dispatcherId ?? context?.techId,
				changes: {
					content: { old: existing.content, new: parsed.content },
				},
				ip_address: context?.ipAddress,
				user_agent: context?.userAgent,
			});
		}

		return { err: "", item: updated };
	} catch (e) {
		if (e instanceof ZodError) {
			return {
				err: `Validation failed: ${e.issues.map((i) => i.message).join(", ")}`,
			};
		}
		log.error({ err: e }, "Update invoice note error");
		throw e;
	}
};

export const deleteInvoiceNote = async (
	invoiceId: string,
	noteId: string,
	organizationId: string,
	context?: UserContext,
) => {
	try {
		const sdb = getScopedDb(organizationId);
		const existing = await sdb.invoice_note.findFirst({
			where: { id: noteId, invoice_id: invoiceId },
		});
		if (!existing) return { err: "Note not found" };

		await sdb.invoice_note.delete({ where: { id: noteId } });

		await logActivity({
			event_type: "invoice_note.deleted",
			action: "deleted",
			entity_type: "invoice_note",
			entity_id: noteId,
			organization_id: organizationId,
			actor_type: context?.dispatcherId
				? "dispatcher"
				: context?.techId
					? "technician"
					: "system",
			actor_id: context?.dispatcherId ?? context?.techId,
			changes: {
				invoice_id: { old: invoiceId, new: null },
				content: { old: existing.content, new: null },
				...parentBreadcrumb("invoice", invoiceId),
			},
			ip_address: context?.ipAddress,
			user_agent: context?.userAgent,
		});

		return { err: "", message: "Note deleted successfully" };
	} catch (e) {
		log.error({ err: e }, "Delete invoice note error");
		throw e;
	}
};
