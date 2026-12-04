/**
 * Textract's line-item ITEM is the printed block it thinks names the item, and on
 * many register formats that block also carries the row's SKU/UPC, its price, a
 * quantity, a register flag or a second abbreviated name. Home Depot prints
 * "045242518166 1X10MX4 <A>" above the full name; AutoZone prints
 * "#000525386 PYSFR11" above it. This keeps the product text and drops the rest.
 *
 * Pure and line-based: the row's own PRODUCT_CODE/PRICE/UNIT_PRICE values are the
 * strongest evidence of what is noise, so they are stripped by equality before any
 * pattern guesses. Sizes and part names ("16X25X1", "R-410A", "3/4 IN") survive
 * because a code-shaped token is only dropped when its whole line is codes.
 */
import { normalizeProductCode } from "./normalize.js";

export interface DescriptionRow {
	/** Every PRODUCT_CODE value Textract put on the row. */
	codes: string[];
	/** PRICE and UNIT_PRICE as parsed, to strip a price printed into the name. */
	money: (number | null)[];
	/** A trailing register flag shared by the receipt's lines (see `receiptTaxFlag`). */
	taxFlag?: string | null;
}

export interface CleanedDescription {
	description: string;
	/** A code found in the text, for a row Textract gave no PRODUCT_CODE. */
	code: string | null;
	/** Every line looked like noise and the raw text was kept: worth a second look. */
	fallback: boolean;
}

const MARKER = /^<[A-Z]{1,2}>?$/;
const MONEY = /^\$?-?\d{1,6}[.,]\d{2}-?$/;
const MONEY_LINE = /^\$?-?\d{1,6}[.,\s]\d{2}-?(?:\s?[A-Z]{1,2})?$/;
const QTY_LINE = /^(?:x\s*)?\d{1,3}(?:\s*@)?$/i;
const FILLER = /^(?:x\d*|@|\d{1,3}@?)$/i;
/**
 * Register/catalog numbers: a #-prefixed run, or a UPC/GTIN-length digit run. A
 * shorter run is a code only when it equals the row's PRODUCT_CODE.
 */
const NUMBER_CODE = /^(?:#\d{4,}|\d{11,14})$/;
const BOILERPLATE = [
	/^MAX REFUND VALUE\b/i,
	/\bWARRANTY\b/i,
	/^\[[^\]]*\]$/,
	/^price$/i,
];
/** "2015 Ford Focus": auto-parts counters print the vehicle under the part. */
const VEHICLE = /^(?:19|20)\d{2}\s+[A-Z][a-z]+(?:\s|$)/;

const isSkuLike = (t: string): boolean =>
	t.length >= 5 &&
	/^[A-Z0-9][A-Z0-9+\-/.]*$/.test(t) &&
	/\d/.test(t) &&
	/[A-Z]/.test(t);

/** "IDI", "VAL", "RAY": the brand line code an auto-parts counter prints before the part number. */
const isLineCode = (t: string): boolean => /^[A-Z]{2,4}$/.test(t);

const parseMoney = (t: string): number | null => {
	const n = Number(t.replace(/[$,]/g, "").replace(/-$/, ""));
	return Number.isFinite(n) ? n : null;
};

const compact = (s: string): string =>
	s.toUpperCase().replace(/[^A-Z0-9+]/g, "");

function isSubsequence(needle: string, hay: string): boolean {
	let i = 0;
	for (let j = 0; j < hay.length && i < needle.length; j++) {
		if (hay[j] === needle[i]) i++;
	}
	return i === needle.length;
}

/**
 * The register's abbreviation of a name printed in full beside it: "M18 FUEL 18-"
 * next to "M18 FUEL 18-VOLT LITHIUM-ION", "40G 6 EWH N3" next to
 * "40GAL/4500W ELEC MED PERF W/H N3".
 */
function abbreviates(tokens: string[], others: string): boolean {
	const hay = compact(others);
	// "3", "X", "18" are subsequences of almost anything; they prove nothing.
	const words = tokens.map(compact).filter((t) => t.length >= 3);
	if (words.length === 0 || hay === "") return false;
	const hits = words.filter((w) => isSubsequence(w, hay)).length;
	return hits / words.length >= 0.6;
}

type Line =
	| { kind: "content"; tokens: string[]; coded: boolean }
	| { kind: "weak"; text: string }
	| { kind: "drop" };

export function cleanDescription(
	text: string,
	row: DescriptionRow,
): CleanedDescription {
	const raw = text
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l !== "");
	const known = new Set(
		row.codes.flatMap((c) =>
			[c, ...c.split(/\s+/)]
				.map((p) => normalizeProductCode(p))
				.filter((p): p is string => !!p && p.length >= 3),
		),
	);
	const money = row.money.filter((m): m is number => m != null);
	let found: string | null = null;

	const isCode = (t: string): boolean => {
		if (NUMBER_CODE.test(t)) return true;
		const n = normalizeProductCode(t);
		return !!n && known.has(n);
	};

	const classify = (line: string): Line => {
		if (!/[A-Za-z0-9]/.test(line)) return { kind: "drop" };
		if (MONEY_LINE.test(line) || QTY_LINE.test(line))
			return { kind: "drop" };
		if (/^[A-Za-z]$/.test(line)) return { kind: "drop" };
		if (BOILERPLATE.some((re) => re.test(line)) || VEHICLE.test(line))
			return { kind: "weak", text: line };

		const tokens = line.split(/\s+/);
		const isMarker = (t: string) =>
			MARKER.test(t) || /^<[A-Z]{1,2}$/.test(t);
		let last = tokens.length - 1;
		while (last > 0 && isMarker(tokens[last])) last--;
		let marked = false;
		let codeHit = false;
		let priced = false;
		let afterCode = false;
		const words: string[] = [];
		tokens.forEach((t, i) => {
			const bare = t.replace(/[>]+/g, "");
			if (isMarker(t)) {
				marked = true;
				afterCode = false;
			} else if (isCode(bare)) {
				codeHit = true;
				afterCode = true;
				if (!found && NUMBER_CODE.test(bare)) found = bare;
			} else if (afterCode && FILLER.test(t)) {
				// "042000355018 x 1": the quantity printed beside the code.
			} else if (
				i === last &&
				MONEY.test(t) &&
				money.some((m) => parseMoney(t) === Math.abs(m))
			) {
				// Only the trailing price: "SENSOR 12.50 OHM" keeps its 12.50.
				priced = true;
			} else {
				afterCode = false;
				words.push(t);
			}
		});
		const coded = codeHit || marked;
		if (coded && words.every((t) => isSkuLike(t))) return { kind: "drop" };
		if (codeHit && words.length === 1 && isLineCode(words[0]))
			return { kind: "drop" };
		// A line of nothing but catalog numbers ("G2SYL25WG252P") says nothing a name needs.
		if (!coded && !priced && words.every((t) => isSkuLike(t)))
			return { kind: "weak", text: line };
		return { kind: "content", tokens: words, coded };
	};

	// A code read on a dropped code line ("#000288140 830026Z") is also a code where it
	// leads the name below it ("830026Z Rain-X Silicone").
	for (const line of raw) {
		const tokens = line.split(/\s+/);
		if (!tokens.some((t) => isCode(t.replace(/[>]+/g, "")))) continue;
		if (classify(line).kind !== "drop") continue;
		for (const t of tokens) {
			const n = normalizeProductCode(t);
			if (n && isSkuLike(t)) known.add(n);
		}
	}

	const lines = raw.map(classify);
	const content = lines.filter(
		(l): l is Extract<Line, { kind: "content" }> => l.kind === "content",
	);
	const plain = content.filter((l) => !l.coded);
	const parts: string[] = [];
	for (const l of lines) {
		if (l.kind !== "content") continue;
		if (l.coded) {
			const others = plain.map((p) => p.tokens.join(" ")).join(" ");
			if (abbreviates(l.tokens, others)) continue;
		}
		if (l.tokens.length) parts.push(l.tokens.join(" "));
	}
	if (parts.length === 0) {
		// Nothing read as content: weak lines are still the best words on the row.
		for (const l of lines) if (l.kind === "weak") parts.push(l.text);
	}

	let description = parts
		.join(" ")
		.replace(/\s+/g, " ")
		.replace(/^[>\-\s]+/, "")
		.trim();
	if (row.taxFlag && description.endsWith(` ${row.taxFlag}`)) {
		description = description.slice(0, -row.taxFlag.length).trim();
	}
	if (description === "") {
		return {
			description: raw.join(" ").replace(/\s+/g, " ").trim(),
			code: null,
			fallback: true,
		};
	}
	return { description, code: found, fallback: false };
}

/**
 * Sam's Club and grocery registers print a tax flag after the name ("JACKS PEPP F").
 * One trailing capital is often part of a name ("GLOVES L"), so a letter counts as a
 * flag only when at least two different items on the receipt end in it. S, M and L
 * are never flags: on gloves, vests and filters they are the size.
 */
export function receiptTaxFlag(items: string[]): string | null {
	const byLetter = new Map<string, Set<string>>();
	for (const item of items) {
		const last = item.trim().split(/\r?\n/).pop() ?? "";
		const m = /^(.*\S)\s([A-KN-RT-Z])$/.exec(last);
		if (!m) continue;
		const set = byLetter.get(m[2]) ?? new Set<string>();
		set.add(m[1]);
		byLetter.set(m[2], set);
	}
	let pick: string | null = null;
	let most = 1;
	for (const [letter, bodies] of byLetter) {
		if (bodies.size > most) {
			pick = letter;
			most = bodies.size;
		}
	}
	return pick;
}
