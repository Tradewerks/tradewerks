import type { ColumnType, FilterCondition, FilterJoin } from "../reports/reportSources";
import type { StockStatus, UnitBasis } from "./inventory";

// ============================================================================
// REPORT CATEGORIES
// ============================================================================

export type ReportCategoryId = "financial" | "operational" | "technician" | "client";

// ============================================================================
// PAGINATION
// ============================================================================

export type ReportRowRecord = Record<string, unknown>;

export interface Paginated<T = ReportRowRecord> {
	rows: T[];
	total: number;
	page: number;
	pageSize: number;
	hasMore: boolean;
	summary?: Record<string, unknown>;
}

export interface ReportFetchParams {
	startDate?: string;
	endDate?: string;
	search?: string;
	searchTerms?: string[];
	conditions?: FilterCondition[];
	join?: FilterJoin;
	sortKey?: string;
	sortDir?: "asc" | "desc";
	sortType?: ColumnType;
	page?: number;
	limit?: number;
	include_inactive?: boolean;
	lookbackDays?: number;
	paymentStatus?: "open" | "paid";
	stage?: NotInvoicedStage;
	source?: "order" | "field";
}

// ============================================================================
// OVERVIEW
// ============================================================================

export interface OverviewMetric {
	value: number;
	previousValue: number;
	changePercent: number;
}

export interface OverviewResponse {
	periodStart: string;
	periodEnd: string;
	previousPeriodStart: string;
	previousPeriodEnd: string;
	grossRevenue: OverviewMetric;
	avgResponseTime: OverviewMetric;
	convertedQuotes: OverviewMetric;
	conversionRate: OverviewMetric;
	newOneOffJobs: OverviewMetric;
	newRecurringJobs: OverviewMetric;
	avgJobValue: OverviewMetric;
	unscheduledBacklog: OverviewMetric;
}

// ============================================================================
// RevenueYTD
// ============================================================================

export interface RevenueMonthData {
	month: string;
	currentYear: number;
	previousYear: number;
	forecast: number;
}

export interface RevenueYTDResponse {
	data: RevenueMonthData[];
	total: number;
	year: number;
}

export interface RevenueByJobTypeItem {
	type: string;
	revenue: number;
}

export interface RevenueByJobTypeResponse {
	data: RevenueByJobTypeItem[];
	total: number;
}

// ============================================================================
// LEADS BY SOURCE
// ============================================================================

export interface LeadsBySourceItem {
	source: string;
	count: number;
}

export interface LeadsBySourceResponse {
	data: LeadsBySourceItem[];
	total: number;
}

// ============================================================================
// UnscheduledJobRevenue 
// ============================================================================

export interface UnscheduledJobRevenue {
	revenue: number;
	count: number;
}

export interface UnscheduledRevenueResponse {
	totalRevenue: number;
	jobCount: number;
	new: UnscheduledJobRevenue;
	warning: UnscheduledJobRevenue;
	critical: UnscheduledJobRevenue;
}

// ============================================================================
// WORK ORDER STATUS BACKLOG
// ============================================================================

export type JobBacklogStatus = "Unscheduled" | "Scheduled" | "InProgress";

export interface JobBacklogBucket {
	count: number;
	revenue: number;
}

export interface JobBacklogRow {
	fresh: JobBacklogBucket;
	aging: JobBacklogBucket;
	stalled: JobBacklogBucket;
	total: JobBacklogBucket;
}

export interface JobBacklogStatusRow extends JobBacklogRow {
	status: JobBacklogStatus;
}

export interface JobBacklogResponse {
	statuses: JobBacklogStatusRow[];
	totals: JobBacklogRow;
}

// ============================================================================
// QUOTE PIPELINE
// ============================================================================

export interface QuotePipelineBucket {
	revenue: number;
	count: number;
}

export interface QuotePipelineResponse {
	totalRevenue: number;
	quoteCount: number;
	draft: QuotePipelineBucket;
	sent: QuotePipelineBucket;
	viewed: QuotePipelineBucket;
	disputed: QuotePipelineBucket;
}

// ============================================================================
// ARRIVAL PERFORMANCE
// ============================================================================

export interface ArrivalPerformanceResponse {
	early: number;
	onTime: number;
	late: number;
	total: number;
	onTimeRate: number;
}

// ============================================================================
// DATE RANGE
// ============================================================================

export interface DateRange {
	startDate: Date;
	endDate: Date;
	label: string;
}

// ============================================================================
// MILEAGE REPORT
// ============================================================================

export interface MileageReportVisit {
	visitId: string;
	jobId: string;
	jobName: string;
	jobAddress: string;
	clientName: string;
	visitDate: string;
	miles: number;
	visitStatus: string;
	technicianNames: string;
}

// ============================================================================
// TIMESHEETS REPORT
// ============================================================================

export interface TimesheetReportEntry {
	shiftId: string;
	technicianId: string;
	technicianName: string;
	startedAt: string;
	endedAt: string;
	grossHours: number;
	breakHours: number;
	payableHours: number;
	visitHours: number;
	driveHours: number;
	visitCount: number;
}

// ============================================================================
// INVENTORY REORDER FORECAST
// ============================================================================

// The reorder verdict, computed server-side in reportsController's
// buildReorderForecast so this report's table, the priority chart, and the item
// detail page can never disagree about the same item. Never re-derive it
// locally from daysOfStock — that drift is exactly what this replaced.
export type ReorderSeverity = 'critical' | 'warning' | 'healthy' | 'unknown';

// Calculated over the last REORDER_FORECAST_WINDOW_DAYS days.
export interface ReorderForecastRow extends VendorSuggestion {
	itemId: string;
	itemName: string;
	sku: string | null;
	category: string | null;
	unit: string | null;
	// ORG-WIDE on-hand: warehouse + every vehicle, matching the org-wide
	// consumption it's divided by. The split is carried separately because
	// "order more" and "move some out to a van" are different actions.
	currentQuantity: number;
	warehouseQuantity: number;
	vehicleQuantity: number;
	// null when the consumption behind them spans a unit change (consumptionBasis
	// below). The on-hand figures above stay non-null: they come from the cached
	// quantity columns, always in the item's current unit, not from a ledger sum.
	qtyConsumed: number | null;
	avgDailyUsage: number | null;
	// Denomination of the consumption this forecast burns down, from the units stamped
	// on the movements — never from `unit` above, which is the item's CURRENT unit.
	// When mixed, the rate, runway and stockout date are withheld together and
	// `severity` falls back to the bands that need no rate.
	consumptionBasis: UnitBasis;
	// Days of history the rate was actually measured over — less than the window
	// for a young item. Carried so a rate built on 4 days isn't read as a 90-day
	// average. A time span, so it survives a unit break.
	observedDays: number;
	daysOfStock: number | null;
	projectedStockoutDate: string | null;
	// Warehouse-scoped reorder trigger (the low-stock threshold is a warehouse
	// number), unlike the org-wide runway above.
	lowStockThreshold: number | null;
	belowReorderPoint: boolean;
	severity: ReorderSeverity;
}

/**
 * Who to buy an item from, attached to any forecast row. Declared once and
 * extended by both forecast shapes so the org-wide report and the item detail
 * page can't drift apart on what "preferred vendor" means.
 *
 * Every field is null when the item has no vendor on file — the forecast still
 * says what to buy, it just can't say where.
 */
export interface VendorSuggestion {
	preferredSupplierId: string | null;
	preferredSupplierName: string | null;
	/** The vendor's own part number — what you actually order by. */
	vendorSku: string | null;
	preferredUnitPrice: number | null;
	/** A negotiated rate and a one-off counter price deserve different confidence. */
	priceSource: "contract" | "observed" | "none";
	/** Whether someone CHOSE this vendor, or we fell back to whoever sold it last. */
	vendorSource: "preferred" | "recent" | "none";
	/** Units to get back to the reorder point. Null when no threshold is set. */
	shortfallQty: number | null;
	estimatedShortfallCost: number | null;
}

// The forecast window is FIXED server-side (reportRegistry.ts's "reorder-forecast"
// entry defaults lookbackDays to 90 and this report sends no override). Stated in
// one place so the report labels the same window ReorderHealthCard does.
export const REORDER_FORECAST_WINDOW_DAYS = 90;

export interface InventoryReportRow {
	id: string;
	name: string;
	sku: string | null;
	category: string | null;
	description: string;
	unit: string;
	isActive: boolean;
	quantity: number;
	fleetQty: number;
	fleetStandard: number;
	totalQty: number;
	lowStockThreshold: number | null;
	cost: number | null;
	unitPrice: number | null;
	assetValue: number | null;
	// null when this item's consumption spans a unit change — never 0, which is the
	// real answer for "never consumed" and has to stay distinguishable in a report
	// people export and act on.
	qtyUsed: number | null;
	qtyUsedBasis: UnitBasis;
	stockStatus: StockStatus;
	location: string | null;
	tags: { label: string }[];
	altIds: string[];
	updatedAt: string;
}

// ============================================================================
// Aged Receivables
// ============================================================================

export interface AgedReceivablesBucket {
	bucket: "current" | "0-30" | "31-60" | "61-90" | "90+";
	amount: number;
	count: number;
}

export interface AgedReceivablesResponse {
	data: AgedReceivablesBucket[];
	totalOutstanding: number;
	// Disputed invoices are still owed, so they stay in totalOutstanding, but
	// are excluded from the ageing buckets above and reported here instead.
	disputedTotal: number;
	// Their invoice count, likewise excluded from every bucket's `count`.
	disputedCount: number;
}

export interface AgedReceivablesClientRow {
	clientId: string;
	clientName: string;
	// Not yet due, plus credits.
	bucketCurrent: number;
	bucket0_30: number;
	bucket31_60: number;
	bucket61_90: number;
	bucket90plus: number;
	// Disputed balance for this client — already included in `total`, but
	// broken out on its own since it's excluded from the ageing buckets.
	disputed: number;
	total: number;
	count: number;
}

// ============================================================================
// Tax Liability
// ============================================================================

export interface TaxLiabilityRow {
	rateKey: string;
	jurisdiction: string;
	rateName: string;
	rate: number;
	taxableBase: number;
	taxCollected: number;
	invoiceCount: number;
}

// ============================================================================
// JOBS REPORT
// ============================================================================

export interface JobsReportRow {
	id: string;
	jobNumber: string;
	name: string;
	clientName: string;
	status: string;
	priority: string;
	jobType: string;
	source: string;
	address: string;
	createdAt: string;
	completedAt: string | null;
	cancelledAt: string | null;
	estimatedTotal: number | null;
	actualTotal: number | null;
	variance: number | null;
	subtotal: number;
	taxAmount: number;
	discountAmount: number | null;
	visitCount: number;
}

// ============================================================================
// INVOICES REPORT
// ============================================================================

export interface InvoicesReportRow {
	id: string;
	invoiceNumber: string;
	clientName: string;
	status: string;
	issueDate: string | null;
	dueDate: string | null;
	paidAt: string | null;
	sentAt: string | null;
	total: number;
	amountPaid: number;
	balanceDue: number;
	subtotal: number;
	taxAmount: number;
	daysOverdue: number;
	qbSyncStatus: string;
}

// ============================================================================
// CLIENTS REPORT
// ============================================================================

export interface ClientsReportRow {
	id: string;
	name: string;
	status: string;
	taxExempt: string;
	primaryContact: string | null;
	email: string | null;
	phone: string | null;
	address: string;
	contactCount: number;
	taxGroup: string | null;
	taxRate: number | null;
	createdAt: string;
	lastActivity: string;
	jobCount: number;
	invoiceCount: number;
	lifetimeRevenue: number;
	openBalance: number;
}

export interface ClientRetentionRow {
	id: string;
	name: string;
	primaryContact: string;
	email: string;
	phone: string;
	lastActivity: string;
	lifetimeRevenue: number;
	jobCount: number;
}

export interface ClientLifetimeValueRow {
	id: string;
	name: string;
	primaryContact: string;
	firstPurchaseAt: string;
	tenureMonths: number;
	jobCount: number;
	invoiceCount: number;
	lifetimeRevenue: number;
	avgInvoiceValue: number;
}

export interface ClientLifetimeValueSummary {
	clientCount: number;
	totalLifetimeRevenue: number;
	avgClv: number;
}

// ============================================================================
// DISCOUNTING BY CLIENT
// ============================================================================

export interface ClientDiscountRow {
	id: string;
	clientName: string;
	invoiceCount: number;
	totalBilled: number;
	totalDiscount: number;
	discountRate: number;
	avgDiscount: number;
}

export interface ClientDiscountSummary {
	clientCount: number;
	totalDiscount: number;
	totalBilled: number;
	avgDiscountRate: number;
}

// ============================================================================
// NOT INVOICED (SOLD BUT UNBILLED)
// ============================================================================

export type NotInvoicedStage = "approved" | "in_progress" | "ready";

// Amounts are pre-tax, matching invoice billed_amount.
export interface NotInvoicedItem {
	stage: NotInvoicedStage;
	kind: "job" | "quote";
	id: string;
	number: string;
	title: string;
	status: string;
	date: string | null;
	value: number;
	billed: number;
	unbilled: number;
}

export interface NotInvoicedRow {
	id: string;
	clientName: string;
	approved: number;
	inProgress: number;
	readyToBill: number;
	total: number;
	oldestDate: string | null;
	items: NotInvoicedItem[];
}

export interface NotInvoicedSummary {
	clientCount: number;
	totalApproved: number;
	totalInProgress: number;
	totalReady: number;
	agedBuckets: { bucket: string; in_progress: number; approved: number; ready: number, total: number }[]
}

// ============================================================================
// INVOICE LIFECYCLE
// ============================================================================

// Durations are in days; null when either date is missing. Negative daysLate = paid early.
export interface InvoiceLifecycleItem {
	id: string;
	number: string;
	status: string;
	createdAt: string;
	sentAt: string | null;
	dueDate: string | null;
	paidDate: string | null;
	completedAt: string | null;
	completedToInvoiced: number | null;
	createdToSent: number | null;
	sentToPaid: number | null;
	createdToPaid: number | null;
	daysLate: number | null;
}

export interface InvoiceLifecycleRow {
	id: string;
	clientName: string;
	invoiceCount: number;
	openCount: number;
	avgCompletedToInvoiced: number | null;
	avgCreatedToSent: number | null;
	avgSentToPaid: number | null;
	avgCreatedToPaid: number | null;
	avgDaysLate: number | null;
	onTimePct: number | null;
	items: InvoiceLifecycleItem[];
}

export interface InvoiceLifecycleSummary {
	clientCount: number;
	invoiceCount: number;
	avgCreatedToPaid: number | null;
	onTimePct: number | null;
	timeBuckets: { bucket: string; paid: number; open: number }[];
}

// ============================================================================
// PURCHASES BY SUPPLIER
// ============================================================================

// Money is pre-tax; refunds come back negative.
export interface PurchasesBySupplierItem {
	id: string;
	number: string | null;
	source: "order" | "field";
	kind: "purchase" | "refund";
	status: string;
	techName: string | null;
	date: string;
	subtotal: number;
	tax: number;
}

export interface PurchasesBySupplierRow {
	id: string; // supplier id, "v:<vendor name>" or "unknown"
	supplierId: string | null;
	supplierName: string;
	purchaseCount: number;
	refundCount: number;
	subtotal: number;
	tax: number;
	orderSpend: number;
	fieldSpend: number;
	lastPurchaseAt: string;
	items: PurchasesBySupplierItem[];
}

export interface PurchasesBySupplierSummary {
	supplierCount: number;
	purchaseCount: number;
	netSpend: number;
	fieldSharePct: number | null;
}

// ============================================================================
// SALES BY PRODUCT
// ============================================================================

// Pre-tax. Cost is each line at the item's average purchase cost on the sale date
// (same as COGS), falling back to today's cost; null when nothing could be priced.
export interface SalesByProductRow {
	id: string;
	itemName: string;
	unitsSold: number;
	invoiceCount: number;
	grossRevenue: number;
	discount: number;
	netRevenue: number;
	cost: number | null;
	grossProfit: number | null;
	marginPct: number | null;
	costCoverage: "Full" | "Estimated" | "Partial" | "No Cost Data";
	lastSold: string;
}

export interface SalesByProductSummary {
	productCount: number;
	unitsSold: number;
	netRevenue: number;
	grossProfit: number;
	marginPct: number | null;
	truncated?: boolean;
}

// ============================================================================
// FIELD-ADDED REVENUE (TECH UPSELL)
// ============================================================================

export interface FieldAddedRevenueRow {
	id: string;
	technician: string;
	itemCount: number;
	jobCount: number;
	fieldAddedRevenue: number;
	avgPerItem: number;
}

export interface FieldAddedRevenueTrend {
	// Filter options, ordered by revenue desc (same order as rows), incl. "Unassigned".
	techs: { id: string; name: string }[];
	// Long format: one entry per (tech, month) with field-added revenue.
	points: { month: string; techId: string; revenue: number }[];
}

export interface FieldAddedRevenueSummary {
	technicianCount: number;
	totalFieldAddedRevenue: number;
	// distinct field-added items (a split item counts once here, once per tech in rows)
	fieldAddedItems: number;
	topTechnician: string;
	// org-wide denominator for upsell rate = fieldAdded / orgVisitRevenue
	orgVisitRevenue: number;
	// the backend row cap was reached; totals cover only the newest items
	truncated?: boolean;
	// per-(tech, month) field-added revenue for the trend chart's local tech filter
	trend: FieldAddedRevenueTrend;
}

// ============================================================================
// COGS trend 
// ============================================================================

export interface CogsTrendPoint {
	month: string;
	totalCogs: number;
}

// ============================================================================
// RECURRING REVENUE (MRR)
// ============================================================================

export interface RecurringRevenueRow {
	id: string;
	name: string;
	clientName: string;
	status: string;
	billingBasis: string;
	perPeriodAmount: number | string;
	monthlyValue: number;
	nextInvoiceAt: string;
	lastInvoicedAt: string;
	occCompleted: number;
	occSkipped: number;
}

export interface RecurringRevenueTrendPoint {
	month: string; // YYYY-MM
	revenue: number;
}

export interface RecurringRevenueSummary {
	mrr: number;
	arr: number;
	activePlans: number;
	pausedPlans: number;
	newPlans: number;
	churnedPlans: number;
	churnedMrr: number;
	completionRate: number;
	skipRate: number;
	trend: RecurringRevenueTrendPoint[];
}

// ============================================================================
// REVENUE BY LINE ITEM TYPE
// ============================================================================

export interface RevenueByLineItemTypeRow {
	id: string; // the item_type key: labor | material | equipment | other
	label: string;
	revenue: number;
	lineCount: number;
	pctOfTotal: number;
}

export interface RevenueByLineItemTypeSummary {
	totalRevenue: number;
	totalLineItems: number;
}

export interface RevenueLineItemRow {
	id: string;
	_invoiceId: string;
	invoiceNumber: string;
	clientName: string;
	issueDate: string;
	name: string;
	description: string;
	quantity: number;
	unitPrice: number;
	total: number;
	itemType: string;
}

// ============================================================================
// PAYMENTS REPORT
// ============================================================================

export interface PaymentsReportRow {
	paymentId: string;
	paidAt: string;
	invoiceId: string;
	invoiceNumber: string;
	clientName: string;
	amount: number;
	method: string | null;
	note: string | null;
	recordedBy: string | null;
	qbSynced: boolean;
}

// ============================================================================
// QUOTE CONVERSION FUNNEL
// ============================================================================

export interface QuoteFunnelStages {
	created: number;
	issued: number;
	sent: number;
	viewed: number;
	approved: number;
}

export interface QuoteFunnelSourceRow {
	source: string;
	quotes: number;
	approved: number;
	rate: number;
}

export interface QuoteFunnelQuoteRow {
	quoteId: string;
	quoteNumber: string;
	title: string;
	clientName: string;
	status: string;
	source: string;
	total: number;
	createdAt: string;
	issuedAt: string | null;
	sentAt: string | null;
	viewedAt: string | null;
	approvedAt: string | null;
	daysToApprove: number | null;
}

export interface QuoteFunnelResponse {
	funnel: QuoteFunnelStages;
	winRate: number | null;
	avgDaysToApprove: number | null;
	valueWon: number;
	valueLost: number;
	bySource: QuoteFunnelSourceRow[];
	quotes: QuoteFunnelQuoteRow[];
}

// ============================================================================
// FIRST-TIME FIX RATE
// ============================================================================

export interface FirstTimeFixRow {
	id: string;
	jobNumber: string;
	name: string;
	clientName: string;
	completedAt: string;
	visitCount: number;
	firstTimeFix: string;
}

export interface FirstTimeFixSummary {
	completedJobs: number;
	firstTimeFix: number;
	repeatVisit: number;
	ftfrPercent: number;
}

// ============================================================================
// TECHNICIAN SCORECARD
// ============================================================================

export interface TechScorecardVisitRow {
	techId: string;
	techName: string;
	visitId: string;
	jobId: string;
	jobName: string;
	clientName: string;
	scheduledStartAt: string;
	actualStartAt: string | null;
	arrival: "Early" | "On Time" | "Late" | null;
	hoursWorked: number;
	revenueShare: number;
}

// ============================================================================
// SAVED REPORTS + FAVORITES
// ============================================================================

export interface SavedReportConfig {
	hidden: string[];
	date: string;
	search: string;
	sortKey: string;
	sortDir: "asc" | "desc";
	join: FilterJoin;
	conditions: FilterCondition[];
}

export interface SavedReport {
	id: string;
	organization_id: string;
	name: string;
	description: string | null;
	source: string;
	config: SavedReportConfig;
	created_by_id: string | null;
	created_at: string;
	updated_at: string;
}

export interface CreateSavedReportInput {
	name: string;
	source: string;
	description?: string | null;
	config: SavedReportConfig;
}

export interface UpdateSavedReportInput {
	name?: string;
	description?: string | null;
	config?: SavedReportConfig;
}

export type ReportFavoriteKind = "built_in" | "saved";

export interface ReportFavorite {
	id: string;
	organization_id: string;
	dispatcher_id: string;
	kind: ReportFavoriteKind;
	ref: string;
	created_at: string;
}

export interface CreateFavoriteInput {
	kind: ReportFavoriteKind;
	ref: string;
}

// ===========================================================================
// Page summary
// ===========================================================================
export interface PageSummaryResponse {
	page: string;
	stats: { label: string; value: number; format: "number" | "currency" | "percent" | "duration"; note?: string }[];
	breakdown: { label: string; value: number; }[];
	breakdownLabel: string;
}

export interface PageSnapshotResponse {
	page: string;
	stats: PageSummaryResponse["stats"];
}

export interface DashboardTodayResponse {
	requests_new: number | null;
	requests_reviewing: number | null;
	quotes_pending_approval: number | null;
	quotes_approved: number | null;
	jobs_unscheduled: number | null;
	recurring_active: number | null;
	recurring_paused: number | null;
	visits_today: number | null;
	visits_unassigned_today: number | null;
	visits_late_now: number | null;
	visits_in_progress: number | null;
	visits_completed_today: number | null;
	techs: { tech_id: string; on_job: boolean; next_visit_at: string | null }[] | null;
	as_of: string;
}
