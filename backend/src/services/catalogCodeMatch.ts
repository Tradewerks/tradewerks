import type { Prisma } from "../../generated/prisma/client.js";
import { barcodeCandidates, normalizeProductCode } from "../lib/productCode.js";

export type CodeMatchTier = "vendor_sku" | "barcode" | "sku" | "alt_id";
export interface CodeMatch {
	inventory_item_id: string;
	tier: CodeMatchTier;
}

// Receipt-line code -> catalog item. Tiers run most- to least-specific and each
// is ONE query over every still-unresolved code. A code that hits two distinct
// items in a tier is ambiguous: it is dropped outright, never retried in a later
// tier, because a weaker tier must not "break the tie" a stronger one couldn't.
// Targets are always active, non-provisional items.
const TARGET = { is_active: true, provisional: false } as const;

// Records `code -> item` hits from one tier. Returns nothing; mutates `pending`
// (removes resolved + ambiguous codes) and `out` (resolved only).
const settle = (
	tier: CodeMatchTier,
	hits: Map<string, Set<string>>,
	pending: Set<string>,
	out: Map<string, CodeMatch>,
) => {
	for (const [code, ids] of hits) {
		pending.delete(code);
		if (ids.size === 1)
			out.set(code, { inventory_item_id: [...ids][0], tier });
	}
};

const addHit = (hits: Map<string, Set<string>>, code: string, id: string) => {
	const ids = hits.get(code) ?? new Set<string>();
	ids.add(id);
	hits.set(code, ids);
};

/** Keyed by normalized code. Absent key = no unique hit (none or ambiguous). */
export async function matchCatalogByCode(
	tx: Prisma.TransactionClient,
	orgId: string,
	supplierId: string | null,
	rawCodes: (string | null | undefined)[],
): Promise<Map<string, CodeMatch>> {
	const out = new Map<string, CodeMatch>();
	// normalized -> the raw spellings seen (alt_ids are stored raw)
	const rawByCode = new Map<string, Set<string>>();
	for (const raw of rawCodes) {
		const code = normalizeProductCode(raw);
		if (!code || !raw) continue;
		const raws = rawByCode.get(code) ?? new Set<string>();
		raws.add(raw.trim());
		rawByCode.set(code, raws);
	}
	const pending = new Set(rawByCode.keys());

	if (supplierId && pending.size > 0) {
		const rows = await tx.supplier_item.findMany({
			where: {
				organization_id: orgId,
				supplier_id: supplierId,
				vendor_sku_key: { in: [...pending] },
				inventory_item: TARGET,
			},
			select: { vendor_sku_key: true, inventory_item_id: true },
		});
		const hits = new Map<string, Set<string>>();
		for (const r of rows)
			if (r.vendor_sku_key)
				addHit(hits, r.vendor_sku_key, r.inventory_item_id);
		settle("vendor_sku", hits, pending, out);
	}

	if (pending.size > 0) {
		// stored/scanned form -> the normalized code it stands for
		const codeByCandidate = new Map<string, string>();
		for (const code of pending)
			for (const c of barcodeCandidates(code))
				codeByCandidate.set(c, code);
		const rows = await tx.inventory_item.findMany({
			where: {
				organization_id: orgId,
				...TARGET,
				barcode: { in: [...codeByCandidate.keys()] },
			},
			select: { id: true, barcode: true },
		});
		const hits = new Map<string, Set<string>>();
		for (const r of rows) {
			const code = r.barcode && codeByCandidate.get(r.barcode);
			if (code) addHit(hits, code, r.id);
		}
		settle("barcode", hits, pending, out);
	}

	if (pending.size > 0) {
		const codes = [...pending];
		// Must stay byte-identical to the expression index from the migration.
		const rows = await tx.$queryRaw<{ id: string; code_key: string }[]>`
			SELECT id, regexp_replace(upper(sku), '[\\s./-]', '', 'g') AS code_key
			FROM inventory_item
			WHERE organization_id = ${orgId}
				AND is_active = true
				AND provisional = false
				AND regexp_replace(upper(sku), '[\\s./-]', '', 'g') = ANY(${codes})`;
		const hits = new Map<string, Set<string>>();
		for (const r of rows) addHit(hits, r.code_key, r.id);
		settle("sku", hits, pending, out);
	}

	if (pending.size > 0) {
		// alt_ids are free-form raw strings, so the DB prefilter is exact-match on the
		// spellings we can guess (normalized, as-typed, upper/lower); formatting
		// variants we can't guess are missed rather than full-scanning the org.
		const variants = new Set<string>();
		for (const code of pending) {
			variants.add(code);
			for (const raw of rawByCode.get(code) ?? []) {
				variants.add(raw);
				variants.add(raw.toUpperCase());
				variants.add(raw.toLowerCase());
			}
		}
		const rows = await tx.inventory_item.findMany({
			where: {
				organization_id: orgId,
				...TARGET,
				alt_ids: { hasSome: [...variants] },
			},
			select: { id: true, alt_ids: true },
		});
		const hits = new Map<string, Set<string>>();
		for (const r of rows)
			for (const alt of r.alt_ids) {
				const key = normalizeProductCode(alt);
				if (key && pending.has(key)) addHit(hits, key, r.id);
			}
		settle("alt_id", hits, pending, out);
	}

	return out;
}
