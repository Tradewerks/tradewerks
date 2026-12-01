export interface SimilarCandidate {
	id: string;
	name: string;
	sku: string | null;
}

export const SIMILAR_THRESHOLD = 0.6;

const UNITS: ReadonlyMap<string, string> = new Map(Object.entries({
	in: "in",
	inch: "in",
	inches: "in",
	ft: "ft",
	feet: "ft",
	yd: "yd",
	yard: "yd",
	yards: "yd",
}));
const UNIT_VALUES: ReadonlySet<string> = new Set(UNITS.values());
const STOP = new Set(["x", "and", "the", "of"]);

const NUMBER_UNIT = /^(\d+)([a-z]+)$/;

// Lowercased tokens with sizes normalized so "2IN", '2"' and "2 inch" agree.
// Hyphen/slash inside a word is deleted ("R-410A" -> "r410a", "3/4" -> "34").
export function nameTokens(name: string): Set<string> {
	const text = name
		.toLowerCase()
		.replace(/(\d)\s*"/g, "$1 in ")
		.replace(/(\d)\s*'/g, "$1 ft ")
		.replace(/([a-z0-9])[-/](?=[a-z0-9])/g, "$1");
	const out = new Set<string>();
	for (const raw of text.split(/[^a-z0-9]+/)) {
		if (!raw) continue;
		const split = NUMBER_UNIT.exec(raw);
		if (split && UNITS.has(split[2])) {
			out.add(split[1]);
			out.add(UNITS.get(split[2])!);
			continue;
		}
		const token = UNITS.get(raw) ?? raw;
		if (!STOP.has(token)) out.add(token);
	}
	return out;
}

// Numbers and units describe size, not identity: a match needs at least one
// shared token that is a real word-ish term.
const isDistinctive = (token: string) =>
	token.length >= 3 &&
	/[a-z]/.test(token) &&
	!STOP.has(token) &&
	!UNIT_VALUES.has(token);

const countWords = (tokens: Set<string>) => {
	let n = 0;
	for (const t of tokens) if (isDistinctive(t)) n++;
	return n;
};

/** Share of the longer name's tokens that must be shared. */
const MIN_COVERAGE = 0.2;

export interface TokenisedCatalog<T extends SimilarCandidate> {
	entries: readonly { item: T; tokens: Set<string> }[];
}

// Tokenise once per request; similarItems is called once per queue row.
export function tokeniseCatalog<T extends SimilarCandidate>(
	catalog: readonly T[],
): TokenisedCatalog<T> {
	return {
		entries: catalog.map((item) => ({ item, tokens: nameTokens(item.name) })),
	};
}

export function similarItems<T extends SimilarCandidate>(
	name: string,
	catalog: readonly T[] | TokenisedCatalog<T>,
	opts: { excludeId?: string; limit?: number } = {},
): T[] {
	const query = nameTokens(name);
	if (query.size === 0) return [];
	const { entries } = Array.isArray(catalog)
		? tokeniseCatalog(catalog as readonly T[])
		: (catalog as TokenisedCatalog<T>);
	const scored: { item: T; score: number }[] = [];
	for (const { item, tokens } of entries) {
		if (item.id === opts.excludeId) continue;
		if (tokens.size === 0) continue;
		const shared = [...query].filter((t) => tokens.has(t));
		const sharedWords = shared.filter(isDistinctive).length;
		if (sharedWords === 0) continue;
		const score = shared.length / Math.min(query.size, tokens.size);
		if (score < SIMILAR_THRESHOLD) continue;
		// A shared size plus one shared material word clears `score` alone
		// ("Copper elbow 3/4" vs "Copper tee 3/4"), so the words must agree too.
		const words = Math.min(countWords(query), countWords(tokens));
		if (sharedWords / words < SIMILAR_THRESHOLD) continue;
		// Containment lets a long name swallow any short one sharing two words.
		if (shared.length / Math.max(query.size, tokens.size) < MIN_COVERAGE) continue;
		scored.push({ item, score });
	}
	scored.sort(
		(a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name),
	);
	return scored.slice(0, opts.limit ?? 3).map((s) => s.item);
}
