// Product-code helpers shared by inventory, supplier catalog and receipt matching.
// Lives here so non-OCR code does not import OCR internals.
export { normalizeProductCode } from "../services/receiptOcr/normalize.js";

// UPC-A (12 digits) and EAN-13 (13 digits, UPC-compatible when 0-prefixed) encode
// the same barcode — a scanner and the stored record can disagree on which form
// was kept. Only the barcode field gets this treatment; sku/alt_ids are opaque
// strings with no digit-form equivalence.
export const barcodeCandidates = (trimmed: string): string[] => {
	const candidates = [trimmed];
	if (/^0\d{12}$/.test(trimmed)) candidates.push(trimmed.slice(1));
	if (/^\d{12}$/.test(trimmed)) candidates.push("0" + trimmed);
	return candidates;
};
