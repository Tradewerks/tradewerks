import { describe, it, expect } from "vitest";
import {
	nameTokens,
	similarItems,
	SIMILAR_THRESHOLD,
	tokeniseCatalog,
} from "../catalogSimilar.js";

const item = (id: string, name: string, sku: string | null = null) => ({
	id,
	name,
	sku,
});

describe("nameTokens", () => {
	it("lowercases, splits number+unit, drops stop tokens", () => {
		expect(nameTokens("FOIL TAPE 2IN X 60YD")).toEqual(
			new Set(["foil", "tape", "2", "in", "60", "yd"]),
		);
	});

	it.each(['2"', "2 inch", "2in"])("normalizes %s to 2 + in", (s) => {
		const t = nameTokens(s);
		expect(t.has("2")).toBe(true);
		expect(t.has("in")).toBe(true);
	});

	it("joins halves around - and / inside a word", () => {
		expect(nameTokens("R-410A")).toEqual(new Set(["r410a"]));
		expect(nameTokens("3/4 copper")).toEqual(new Set(["34", "copper"]));
	});

	it("keeps other letter-digit mixes whole", () => {
		expect(nameTokens("A2L gas")).toEqual(new Set(["a2l", "gas"]));
	});
});

describe("similarItems", () => {
	it("matches on shared name tokens, ignoring weaker overlaps", () => {
		const catalog = [item("1", "Foil tape 2in"), item("2", "Duct tape")];
		expect(
			similarItems("FOIL TAPE 2IN X 60YD", catalog).map((c) => c.name),
		).toEqual(["Foil tape 2in"]);
	});

	it("matches across hyphenation", () => {
		expect(
			similarItems("R-410A refrigerant", [item("1", "R410A")]),
		).toHaveLength(1);
	});

	it("never suggests from numbers/units alone", () => {
		const catalog = [item("1", "Foil tape 2in")];
		expect(similarItems("2IN", catalog)).toEqual([]);
		expect(similarItems("3/4", [item("1", "Pipe 3/4 in")])).toEqual([]);
	});

	it("honours excludeId and limit, ordering by score then name", () => {
		const catalog = [
			item("1", "Copper elbow"),
			item("2", "Copper elbow 90"),
			item("3", "Copper elbow 45"),
			item("4", "Copper elbow 22"),
		];
		const all = similarItems("copper elbow", catalog);
		expect(all.map((c) => c.id)).toEqual(["1", "4", "3"]);
		expect(
			similarItems("copper elbow", catalog, { excludeId: "1" }).map(
				(c) => c.id,
			),
		).toEqual(["4", "3", "2"]);
		expect(
			similarItems("copper elbow", catalog, { limit: 1 }),
		).toHaveLength(1);
	});

	it("needs the words to agree, not just a shared size", () => {
		const catalog = [item("a", "Copper tee 3/4"), item("b", "Duct tape 2in")];
		expect(similarItems("Copper elbow 3/4", catalog)).toEqual([]);
		expect(similarItems("Foil tape 2in", catalog)).toEqual([]);
	});

	it("does not let a very long name swallow a short one", () => {
		const long = item(
			"a",
			"Universal High-Efficiency Variable-Speed Inverter-Driven Heat Pump Air Handler Replacement Assembly Kit (Commercial Rooftop, Left-Hand Return)",
		);
		expect(similarItems("Heat Exchanger Assembly", [long])).toEqual([]);
	});

	it("exposes the threshold", () => {
		expect(SIMILAR_THRESHOLD).toBe(0.6);
	});

	it("gives identical results with a pre-tokenised catalog", () => {
		const catalog = [
			item("1", "Copper elbow 3/4 in"),
			item("2", "Copper elbow 1/2 in"),
			item("3", "R-410A refrigerant 25lb"),
			item("4", "Foil tape 2in x 60yd"),
			item("5", "Elbow"),
			item("6", ""),
		];
		const tokenised = tokeniseCatalog(catalog);
		for (const q of [
			"copper elbow",
			"R410A",
			"FOIL TAPE 2IN X 60YD",
			"2IN",
			"nothing like it",
			"elbow",
		]) {
			for (const opts of [{}, { excludeId: "1" }, { limit: 1 }]) {
				expect(similarItems(q, tokenised, opts)).toEqual(
					similarItems(q, catalog, opts),
				);
			}
		}
	});

	it("does not treat prototype keys as units", () => {
		expect(nameTokens("constructor 2toString")).toEqual(
			new Set(["constructor", "2tostring"]),
		);
		expect(
			similarItems("constructor", [item("1", "Constructor kit")]),
		).toHaveLength(1);
	});
});
