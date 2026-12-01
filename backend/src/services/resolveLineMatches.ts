import type { Prisma } from "../../generated/prisma/client.js";
import type { field_purchase_match_source } from "../../generated/prisma/client.js";
import { normalizeProductCode } from "../lib/productCode.js";
import { matchCatalogByCode, type CodeMatch, type CodeMatchTier } from "./catalogCodeMatch.js";
import { provisionalItemFor } from "./provisionalItemFor.js";

export interface LineMatchInput {
	product_code?: string | null;
	inventory_item_id?: string | null;
	declined_code_match?: boolean;
	description?: string | null;
}

export interface LineMatchResult {
	inventory_item_id: string | null;
	match_source: field_purchase_match_source | null;
}

/**
 * A line as it stood before this save, for telling a resave from a human pick.
 * Expected in display (sort_order) order, so twins can be paired by rank.
 */
export interface PriorLineMatch {
	product_code: string | null;
	inventory_item_id: string | null;
	match_source: field_purchase_match_source | null;
	description?: string | null;
}

// The server alone says how a line got its item; the client only ever sends the
// item and the code. One batched matcher call per save, never per line.
export async function resolveLineMatches(
	tx: Prisma.TransactionClient,
	orgId: string,
	supplierId: string | null,
	lines: LineMatchInput[],
	provisionalIds: Set<string>,
	prior: PriorLineMatch[] = [],
): Promise<LineMatchResult[]> {
	const wanted = lines
		.filter((l) => !l.declined_code_match)
		.map((l) => l.product_code)
		.filter((c): c is string => !!normalizeProductCode(c));
	const hits =
		wanted.length > 0
			? await matchCatalogByCode(tx, orgId, supplierId, wanted)
			: new Map<string, CodeMatch>();

	const results: (LineMatchResult | null)[] = [];
	// Sent lines on a real item the code no longer finds, keyed by code|item.
	const unsure = new Map<number, string>();
	for (const [i, l] of lines.entries()) {
		const item = l.inventory_item_id ?? null;
		const isProvisional = item !== null && provisionalIds.has(item);
		if (l.declined_code_match) {
			// A provisional item is the server's own placeholder, so a resave of it is
			// still a decline, not a human pick.
			results.push({
				inventory_item_id: item,
				match_source: item && !isProvisional ? "manual" : "declined",
			});
			continue;
		}
		const code = normalizeProductCode(l.product_code);
		const hit = code ? hits.get(code) : undefined;
		if (!item || isProvisional) {
			// A provisional item is the server's own placeholder, not a human pick.
			results.push(
				hit
					? { inventory_item_id: hit.inventory_item_id, match_source: hit.tier }
					: { inventory_item_id: item, match_source: null },
			);
			continue;
		}
		if (hit && hit.inventory_item_id === item) {
			results.push({ inventory_item_id: item, match_source: hit.tier });
			continue;
		}
		results.push(null);
		if (code) unsure.set(i, `${code}|${item}`);
	}

	// The client echoes back whatever item the server linked last time. A code-tier
	// link resent unchanged is the server's own, so when the matcher no longer finds
	// it, it is lost - not promoted to a human pick (which approval would teach as a
	// vendor part number).
	const lost = pairWithPrior(lines, unsure, prior);
	return results.map((r, i): LineMatchResult => {
		if (r) return r;
		const line = lines[i]!;
		if (!lost.has(i)) {
			return { inventory_item_id: line.inventory_item_id ?? null, match_source: "manual" };
		}
		// As if nothing was sent: the code's current answer, if it has one.
		const hit = hits.get(normalizeProductCode(line.product_code) ?? "");
		return hit
			? { inventory_item_id: hit.inventory_item_id, match_source: hit.tier }
			: { inventory_item_id: null, match_source: null };
	});
}

const sameText = (a?: string | null, b?: string | null) =>
	a != null && b != null && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Twins share a code and item, so each unsure sent line is paired with the one prior
 * line it most likely is - same description and rank among its twins, then
 * description, then rank, then any - and a prior manual twin claims its line as
 * firmly as a code-tier one. Rank, not position, so an added or removed line
 * elsewhere does not shift the pairing. Returns the sent indexes whose partner was
 * a code-tier link.
 */
function pairWithPrior(
	lines: LineMatchInput[],
	unsure: Map<number, string>,
	prior: PriorLineMatch[],
): Set<number> {
	type Candidate = { at: number; codeTier: boolean; description?: string | null };
	const pools = new Map<string, Candidate[]>();
	for (const p of prior) {
		const code = normalizeProductCode(p.product_code);
		if (!code || !p.inventory_item_id) continue;
		const key = `${code}|${p.inventory_item_id}`;
		const pool = pools.get(key) ?? [];
		pool.push({
			at: pool.length,
			codeTier: CODE_TIERS.includes(p.match_source as CodeMatchTier),
			description: p.description,
		});
		pools.set(key, pool);
	}
	const rank = new Map<number, number>();
	const seen = new Map<string, number>();
	for (const [i, key] of unsure) {
		rank.set(i, seen.get(key) ?? 0);
		seen.set(key, (seen.get(key) ?? 0) + 1);
	}

	const passes: ((i: number, p: Candidate) => boolean)[] = [
		(i, p) => p.at === rank.get(i) && sameText(lines[i]!.description, p.description),
		(i, p) => sameText(lines[i]!.description, p.description),
		(i, p) => p.at === rank.get(i),
		() => true,
	];
	const lost = new Set<number>();
	const paired = new Set<number>();
	const taken = new Set<Candidate>();
	for (const fits of passes) {
		for (const [i, key] of unsure) {
			if (paired.has(i)) continue;
			const p = pools.get(key)?.find((q) => !taken.has(q) && fits(i, q));
			if (!p) continue;
			taken.add(p);
			paired.add(i);
			if (p.codeTier) lost.add(i);
		}
	}
	return lost;
}

const CODE_TIERS: CodeMatchTier[] = ["vendor_sku", "barcode", "sku", "alt_id"];

// Past this point the catalog link has been signed off on (or the purchase is
// dead), so a supplier change must not move what a reviewer approved.
const SETTLED_STATUSES = ["approved", "rejected", "pending_second_signoff"];

// A vendor part number only means something once the supplier is known, so a
// supplier link or change re-runs the matcher over the lines no human decided.
// Updates in place by line id: dispositions, vehicles and allocations ride on the
// row and must not move. Returns how many lines changed.
export async function rematchLines(
	tx: Prisma.TransactionClient,
	orgId: string,
	purchaseId: string,
	supplierId: string | null,
): Promise<number> {
	const purchase = await tx.field_purchase.findFirst({
		where: { id: purchaseId, organization_id: orgId },
		select: { status: true, technician_id: true },
	});
	if (!purchase || SETTLED_STATUSES.includes(purchase.status)) return 0;

	const lines = await tx.field_purchase_line.findMany({
		where: {
			field_purchase_id: purchaseId,
			product_code: { not: null },
			OR: [{ match_source: null }, { match_source: { in: CODE_TIERS } }],
		},
		select: {
			id: true,
			product_code: true,
			inventory_item_id: true,
			match_source: true,
			description: true,
			unit_price: true,
			disposition: true,
			inventory_item: { select: { provisional: true } },
		},
	});
	// A null-source line on a real item predates code matching or was linked by a
	// person; only the server's own placeholder or its own code link is ours to move.
	const movable = lines.filter(
		(l) => l.match_source !== null || !l.inventory_item_id || l.inventory_item?.provisional,
	);
	const codes = movable.map((l) => l.product_code).filter((c): c is string => !!c);
	if (codes.length === 0) return 0;
	const hits = await matchCatalogByCode(tx, orgId, supplierId, codes);

	let changed = 0;
	for (const l of movable) {
		const key = normalizeProductCode(l.product_code);
		const hit = key ? hits.get(key) : undefined;
		let data: LineMatchResult | null = null;
		if (hit) {
			if (hit.inventory_item_id !== l.inventory_item_id || hit.tier !== l.match_source) {
				data = { inventory_item_id: hit.inventory_item_id, match_source: hit.tier };
			}
		} else if (l.match_source !== null) {
			// The link was the code's own and the code no longer finds it. A line going
			// onto the truck still needs a catalog row to move, so it falls back to the
			// same placeholder a save would give it.
			const fallback =
				l.disposition === "receive"
					? await provisionalItemFor(
							tx,
							orgId,
							l.description,
							Number(l.unit_price),
							purchase.technician_id,
							{ product_code: l.product_code!, supplier_id: supplierId },
						)
					: null;
			data = { inventory_item_id: fallback, match_source: null };
		}
		if (!data) continue;
		await tx.field_purchase_line.update({ where: { id: l.id }, data });
		changed++;
	}
	return changed;
}
