/**
 * Identity that a receipt marker and a supplier rollup row agree on.
 *
 * Falls back to the NAME because a legacy free-text vendor has no id — matching
 * on id alone would leave every pre-migration purchase unhighlightable. Returns
 * "" when the origin was never recorded, which is the unattributed bucket.
 */
export function supplierKey(supplierId: string | null, supplierName: string | null): string {
	// normalizeSupplierName (not a plain .toLowerCase()) so two legacy receipts
	// differing only in internal whitespace ("Grainger Co" vs "Grainger  Co")
	// key the same way the backend's rollup already groups them — otherwise the
	// hover-highlight in SupplierOriginStrip misses a receipt the rollup counts
	// as the same vendor.
	return supplierId ?? (supplierName ? `name:${normalizeSupplierName(supplierName)}` : "");
}

/**
 * Same normalization the backend keys suppliers on (`normalizeSupplierName` in
 * services/suppliers.ts). Kept in sync so the picker adopts exactly the vendors
 * the server would consider duplicates — case and spacing only, never fuzzy.
 */
export function normalizeSupplierName(name: string): string {
	return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * A receipt's vendor line as a supplier search: drops the store number a register
 * prints ("FERGUSON #418", "Store 12", "No. 7"), which no supplier's name carries.
 */
export function cleanReceiptVendorName(raw: string): string {
	return raw
		.replace(/\bstore\s*#?\s*\d+/gi, " ")
		.replace(/#\s*\d+/g, " ")
		.replace(/\bno\.?\s*\d+/gi, " ")
		.replace(/(\s+\d+)+\s*$/, " ")
		.replace(/\s+/g, " ")
		.replace(/[\s,\-–—]+$/, "")
		.trim();
}

/**
 * Whether a supplier belongs in the results for `query`. Either way round: the
 * name may hold the query ("Ferg"), or the query may hold the whole name as words
 * ("Ferguson Plumbing Supply" finds "Ferguson").
 */
export function supplierNameMatches(supplierName: string, query: string): boolean {
	const q = normalizeSupplierName(query);
	if (!q) return true;
	const name = normalizeSupplierName(supplierName);
	if (!name) return false;
	if (name.includes(q)) return true;
	const nameWords = words(name);
	const queryWords = words(q);
	if (nameWords.length === 0) return false;
	for (let i = 0; i + nameWords.length <= queryWords.length; i++) {
		if (nameWords.every((w, j) => queryWords[i + j] === w)) return true;
	}
	return false;
}

const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Same rule as the backend's `normalizePhone`: digits only, US leading 1 dropped. */
export function normalizePhone(value: string | null | undefined): string {
	return (value ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
}
