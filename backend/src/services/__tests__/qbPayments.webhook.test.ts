const { sdb } = vi.hoisted(() => ({
	sdb: {
		invoice_payment: {
			findFirst: vi.fn(async () => null),
			create: vi.fn(async () => ({})),
			update: vi.fn(async () => ({})),
		},
		invoice: { findFirst: vi.fn() },
		$transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(sdb)),
	},
}));

vi.mock("../entitlementService.js", () => ({ isModuleOn: vi.fn(async () => true) }));
vi.mock("../../lib/context.js", () => ({ getScopedDb: vi.fn(() => sdb) }));
vi.mock("../quickbooksService.js", () => ({ qbFetch: vi.fn(), getOrgRealmId: vi.fn() }));
vi.mock("../qb/qbInvoices.js", () => ({ pushInvoice: vi.fn() }));
vi.mock("../invoiceService.js", () => ({ syncInvoicePaymentTotals: vi.fn() }));
vi.mock("../qb/qbSyncLog.js", () => ({ logExternalSync: vi.fn() }));
vi.mock("../qb/qbQuery.js", () => ({ qbQueryAll: vi.fn(async () => []) }));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleInboundPaymentEvent, pushPaymentToQB } from "../qb/qbPayments.js";
import { qbFetch, getOrgRealmId } from "../quickbooksService.js";
import { logExternalSync } from "../qb/qbSyncLog.js";
import { qbQueryAll } from "../qb/qbQuery.js";

const mockFn = (f: unknown) => f as ReturnType<typeof vi.fn>;

// Answers qbFetch by "METHOD /url"; an Error value is thrown.
const qbRoutes = (routes: Record<string, unknown>) =>
	mockFn(qbFetch).mockImplementation(async (_org: string, method: string, url: string) => {
		const r = routes[`${method} ${url}`];
		if (r instanceof Error) throw r;
		return r;
	});

const qbPayment = (methodId?: string) => ({
	Payment: {
		Id: "p-9",
		TotalAmt: 25,
		TxnDate: "2026-10-21",
		PaymentMethodRef: methodId ? { value: methodId } : undefined,
		Line: [{ Amount: 25, LinkedTxn: [{ TxnId: "158", TxnType: "Invoice" }] }],
	},
});

const qbMethod = (Name: string, Type: string) => ({ PaymentMethod: { Id: "m1", Name, Type } });

describe("handleInboundPaymentEvent create", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sdb.invoice_payment.findFirst.mockResolvedValue(null);
		sdb.invoice.findFirst.mockResolvedValue({ id: "inv1" });
	});

	it("skips a QuickBooks payment that applies a credit memo", async () => {
		mockFn(qbFetch).mockResolvedValue({
			Payment: {
				Id: "p-1",
				TotalAmt: 0,
				TxnDate: "2026-10-21",
				Line: [
					{ Amount: 17.93, LinkedTxn: [{ TxnId: "158", TxnType: "Invoice" }] },
					{ Amount: 17.93, LinkedTxn: [{ TxnId: "cm-1", TxnType: "CreditMemo" }] },
				],
			},
		});

		await handleInboundPaymentEvent("org1", "realm1", "p-1", "Create");

		expect(sdb.invoice_payment.create).not.toHaveBeenCalled();
		expect(logExternalSync).toHaveBeenCalledWith(
			expect.objectContaining({ action: "webhook_skipped_credit_application" }),
		);
	});

	it("records the cash of a payment that also applies a credit memo", async () => {
		mockFn(qbFetch).mockResolvedValue({
			Payment: {
				Id: "p-4",
				TotalAmt: 50,
				TxnDate: "2026-10-21",
				Line: [
					{ Amount: 60, LinkedTxn: [{ TxnId: "158", TxnType: "Invoice" }] },
					{ Amount: 10, LinkedTxn: [{ TxnId: "cm-1", TxnType: "CreditMemo" }] },
				],
			},
		});

		await handleInboundPaymentEvent("org1", "realm1", "p-4", "Create");

		expect(sdb.invoice_payment.create).toHaveBeenCalledWith({
			data: expect.objectContaining({ amount: 50, invoice_id: "inv1" }),
		});
	});

	it("skips a $0 payment even without a credit memo line", async () => {
		mockFn(qbFetch).mockResolvedValue({
			Payment: {
				Id: "p-2",
				TotalAmt: 0,
				TxnDate: "2026-10-21",
				Line: [{ Amount: 0, LinkedTxn: [{ TxnId: "158", TxnType: "Invoice" }] }],
			},
		});

		await handleInboundPaymentEvent("org1", "realm1", "p-2", "Create");

		expect(sdb.invoice_payment.create).not.toHaveBeenCalled();
	});

	it("still records an ordinary payment", async () => {
		mockFn(qbFetch).mockResolvedValue({
			Payment: {
				Id: "p-3",
				TotalAmt: 25,
				TxnDate: "2026-10-21",
				Line: [{ Amount: 25, LinkedTxn: [{ TxnId: "158", TxnType: "Invoice" }] }],
			},
		});

		await handleInboundPaymentEvent("org1", "realm1", "p-3", "Create");

		expect(sdb.invoice_payment.create).toHaveBeenCalledTimes(1);
	});
});

describe("handleInboundPaymentEvent payment method", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sdb.invoice_payment.findFirst.mockResolvedValue(null);
		sdb.invoice.findFirst.mockResolvedValue({ id: "inv1" });
	});

	const createdMethod = () => sdb.invoice_payment.create.mock.calls[0][0].data.method;

	it("saves card for a CREDIT_CARD method", async () => {
		qbRoutes({
			"GET /payment/p-9": qbPayment("m1"),
			"GET /paymentmethod/m1": qbMethod("Visa", "CREDIT_CARD"),
		});
		await handleInboundPaymentEvent("org1", "realm1", "p-9", "Create");
		expect(createdMethod()).toBe("card");
	});

	it("maps a method back by name", async () => {
		qbRoutes({
			"GET /payment/p-9": qbPayment("m1"),
			"GET /paymentmethod/m1": qbMethod("Check", "NON_CREDIT_CARD"),
		});
		await handleInboundPaymentEvent("org1", "realm1", "p-9", "Create");
		expect(createdMethod()).toBe("check");
	});

	it("saves other for an unknown method name", async () => {
		qbRoutes({
			"GET /payment/p-9": qbPayment("m1"),
			"GET /paymentmethod/m1": qbMethod("Venmo", "NON_CREDIT_CARD"),
		});
		await handleInboundPaymentEvent("org1", "realm1", "p-9", "Create");
		expect(createdMethod()).toBe("other");
	});

	it("saves null when the payment has no method", async () => {
		qbRoutes({ "GET /payment/p-9": qbPayment() });
		await handleInboundPaymentEvent("org1", "realm1", "p-9", "Create");
		expect(createdMethod()).toBeNull();
	});

	it("still records the payment when the method lookup fails", async () => {
		qbRoutes({
			"GET /payment/p-9": qbPayment("m1"),
			"GET /paymentmethod/m1": new Error("QB down"),
		});
		await handleInboundPaymentEvent("org1", "realm1", "p-9", "Create");
		expect(createdMethod()).toBeNull();
		expect(logExternalSync).toHaveBeenCalledWith(
			expect.objectContaining({ action: "payment_method_failed" }),
		);
	});

	it("refreshes the method on update", async () => {
		sdb.invoice_payment.findFirst.mockResolvedValue({ id: "ip1", invoice_id: "inv1" });
		qbRoutes({
			"GET /payment/p-9": qbPayment("m1"),
			"GET /paymentmethod/m1": qbMethod("Cash", "NON_CREDIT_CARD"),
		});
		await handleInboundPaymentEvent("org1", "realm1", "p-9", "Update");
		expect(sdb.invoice_payment.update).toHaveBeenCalledWith({
			where: { id: "ip1" },
			data: expect.objectContaining({ method: "cash" }),
		});
	});
});

describe("pushPaymentToQB payment method", () => {
	const ours = (method: string | null) => ({
		id: "ip1",
		method,
		amount: 25,
		paid_at: new Date("2026-10-21"),
		qb_payment_id: null,
		account_id: null,
		invoice: {
			id: "inv1",
			qb_invoice_id: "158",
			account_id: "realm1",
			client: { client_external_mapping: [{ provider: "quickbooks", external_id: "c1" }] },
		},
	});

	beforeEach(() => {
		vi.clearAllMocks();
		mockFn(getOrgRealmId).mockResolvedValue("realm1");
		mockFn(qbQueryAll).mockResolvedValue([]);
	});

	const pushedBody = () =>
		mockFn(qbFetch).mock.calls.find((c) => c[1] === "POST" && c[2] === "/payment")?.[3];

	it("sends the existing QBO method", async () => {
		sdb.invoice_payment.findFirst.mockResolvedValue(ours("cash"));
		mockFn(qbQueryAll).mockResolvedValue([{ Id: "m-cash" }]);
		qbRoutes({ "POST /payment": { Payment: { Id: "qb1" } } });

		await pushPaymentToQB("ip1", "org1");

		expect(qbQueryAll).toHaveBeenCalledWith("org1", "PaymentMethod", "Name = 'Cash'");
		expect(pushedBody().PaymentMethodRef).toEqual({ value: "m-cash" });
	});

	it("creates a missing card method as CREDIT_CARD", async () => {
		sdb.invoice_payment.findFirst.mockResolvedValue(ours("card"));
		qbRoutes({
			"POST /paymentmethod": { PaymentMethod: { Id: "m-new" } },
			"POST /payment": { Payment: { Id: "qb1" } },
		});

		await pushPaymentToQB("ip1", "org1");

		expect(qbFetch).toHaveBeenCalledWith("org1", "POST", "/paymentmethod", {
			Name: "Credit Card",
			Type: "CREDIT_CARD",
		});
		expect(pushedBody().PaymentMethodRef).toEqual({ value: "m-new" });
	});

	it("sends no method for other", async () => {
		sdb.invoice_payment.findFirst.mockResolvedValue(ours("other"));
		qbRoutes({ "POST /payment": { Payment: { Id: "qb1" } } });

		await pushPaymentToQB("ip1", "org1");

		expect(qbQueryAll).not.toHaveBeenCalled();
		expect(pushedBody().PaymentMethodRef).toBeUndefined();
	});

	it("still pushes the payment when the method lookup throws", async () => {
		sdb.invoice_payment.findFirst.mockResolvedValue(ours("check"));
		mockFn(qbQueryAll).mockRejectedValue(new Error("QB down"));
		qbRoutes({ "POST /payment": { Payment: { Id: "qb1" } } });

		await pushPaymentToQB("ip1", "org1");

		expect(pushedBody().PaymentMethodRef).toBeUndefined();
		expect(sdb.invoice_payment.update).toHaveBeenCalled();
	});
});
