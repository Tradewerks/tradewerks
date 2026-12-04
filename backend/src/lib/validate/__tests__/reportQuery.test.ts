import { describe, it, expect } from "vitest";
import { parsePaginateQuery } from "../reportQuery.js";

const condition = {
	id: "c1",
	columnKey: "amount",
	operator: "gt",
	value: "100",
};

describe("parsePaginateQuery", () => {
	it("parses valid params", () => {
		expect(
			parsePaginateQuery({
				search: "acme",
				conditions: JSON.stringify([condition]),
				sortKey: "amount",
				sortDir: "desc",
				page: "2",
				limit: "50",
			}),
		).toEqual({
			search: "acme",
			conditions: [condition],
			sortKey: "amount",
			sortDir: "desc",
			page: 2,
			limit: 50,
		});
	});

	it.each([
		["limit over 200", { limit: "500" }, "limit"],
		[
			"unknown operator",
			{
				conditions: JSON.stringify([
					{ ...condition, operator: "like" },
				]),
			},
			"conditions.0.operator",
		],
		["uppercase sortDir", { sortDir: "DESC" }, "sortDir"],
	])(
		"rejects %s with a 400 instead of dropping every filter",
		(_, query, path) => {
			expect(() =>
				parsePaginateQuery({ search: "acme", ...query }),
			).toThrow(
				expect.objectContaining({
					statusCode: 400,
					message: `Invalid report query: ${path}`,
				}),
			);
		},
	);

	it("drops values that aren't numbers or JSON without failing the rest", () => {
		expect(
			parsePaginateQuery({
				search: "acme",
				limit: "abc",
				conditions: "{bad",
			}),
		).toEqual({
			search: "acme",
		});
	});
});
