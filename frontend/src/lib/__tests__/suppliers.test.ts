import { describe, expect, test } from "vitest";
import { cleanReceiptVendorName, supplierNameMatches } from "../suppliers";

describe("cleanReceiptVendorName", () => {
	test.each([
		["FERGUSON #418", "FERGUSON"],
		["Ferguson # 418", "Ferguson"],
		["Home Depot Store 0412", "Home Depot"],
		["Home Depot STORE #0412", "Home Depot"],
		["Johnstone Supply No. 12", "Johnstone Supply"],
		["Johnstone Supply no12", "Johnstone Supply"],
		["Grainger 1234 5678", "Grainger"],
		["Lowe's #1234 - ", "Lowe's"],
		["  Ferguson   Enterprises  ", "Ferguson Enterprises"],
		["84 Lumber", "84 Lumber"],
		["", ""],
	])("%j -> %j", (raw, want) => {
		expect(cleanReceiptVendorName(raw)).toBe(want);
	});
});

describe("supplierNameMatches", () => {
	test("the name holds the query", () => {
		expect(supplierNameMatches("Ferguson Enterprises", "ferg")).toBe(true);
	});

	test("the query holds the whole name as words", () => {
		expect(supplierNameMatches("Ferguson", "FERGUSON #418")).toBe(true);
		expect(supplierNameMatches("Ferguson", "Ferguson Plumbing Supply")).toBe(true);
	});

	test("a name inside another word is not a match", () => {
		expect(supplierNameMatches("Fergus", "Ferguson Plumbing")).toBe(false);
		expect(supplierNameMatches("Grainger", "Ferguson")).toBe(false);
	});

	test("an empty query matches everything", () => {
		expect(supplierNameMatches("Grainger", "  ")).toBe(true);
	});
});
