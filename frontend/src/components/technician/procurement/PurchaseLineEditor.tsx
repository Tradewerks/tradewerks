import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Plus, ScanLine, Search, Split, Trash2, X } from "lucide-react";
import { MatchSourceTag } from "../../fieldPurchases/MatchSourceTag";
import { OcrLineMark } from "../../fieldPurchases/OcrLineMark";
import { money } from "../../fieldPurchases/fieldPurchaseFormat";
import type { FieldPurchase, FieldPurchaseMatchSource } from "../../../types/fieldPurchases";
import BulkDispositionBar from "./BulkDispositionBar";
import {
	applySheetDisposition,
	blankLine,
	draftsFromOcr,
	pendingOcrLines,
	splitLine,
	type ExtractedReceiptLine,
	type LineDraft,
	type SheetDisposition,
} from "./lineDrafts";
import LineStockDisclosure from "./LineStockDisclosure";
import RefundPartPicker, { RefundLineStock } from "./RefundPartPicker";
import TechSelect from "./TechSelect";
import { sheetCopy } from "./sheetCopy";

const CODE_TIERS: FieldPurchaseMatchSource[] = ["vendor_sku", "barcode", "sku", "alt_id"];
const codeLinked = (d: LineDraft) =>
	d.match_source != null && CODE_TIERS.includes(d.match_source);
const CODE_ACTION =
	"flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap border-l border-border px-3 text-xs font-medium transition-colors duration-150 ease-out";

/** A job the receipt covers, as the line editor needs to name it. */
export interface LineJobOption {
	key: string;
	label: string;
}

interface Props {
	purchase: FieldPurchase;
	editable: boolean;
	lines: LineDraft[];
	onChange: (next: LineDraft[]) => void;
	/**
	 * The jobs on the roster. One job is the common case and the control stays
	 * hidden for it — the answer is not in doubt, and Flow A must not grow a step
	 * for the ordinary counter trip.
	 */
	jobs?: LineJobOption[];
	/**
	 * The truck the technician is signed onto. Seeds a stocked line's destination —
	 * the flow usually starts at that vehicle — and is the only vehicle a line may
	 * name at all.
	 */
	myVehicle?: { id: string; name: string } | null;
	/**
	 * What the receipt read. The server refuses to overwrite lines the technician
	 * entered, so an extraction that lost the race to their typing reaches them
	 * only through here — offered, never applied behind their back.
	 */
	extractedLines?: ExtractedReceiptLine[];
	/**
	 * The total and tax as the SHEET holds them, not as the server does. The
	 * technician types both at the counter and neither is persisted until submit,
	 * so checking against `purchase.total` never fired on the draft the check
	 * exists for - and on a pre-approved purchase it compared against the estimate.
	 */
	totalPaid?: number;
	taxAmount?: number;
	/**
	 * The sheet's one stock & billing answer, which every line follows unless it was
	 * set on its own. Absent on refunds, which make no stock or billing claim.
	 */
	sheetDisposition?: SheetDisposition;
	onSheetDispositionChange?: (next: SheetDisposition) => void;
}

/**
 * The lines, as part of the sheet rather than a form of their own. Controlled: the
 * parent holds the drafts and sends them with the one submit, so confirming a
 * line and editing it can't chase each other through separate saves.
 *
 * Mapping to a SKU stays optional; what happened to the part is asked either way,
 * because that is what bills the job.
 */
export default function PurchaseLineEditor({
	purchase,
	editable,
	lines,
	onChange,
	jobs = [],
	myVehicle,
	extractedLines = [],
	totalPaid = 0,
	taxAmount = 0,
	sheetDisposition,
	onSheetDispositionChange,
}: Props) {
	const { t } = useTranslation();
	const copy = sheetCopy(purchase.kind);
	const noun = copy.noun;
	// Null off a refund, so every refund-only branch below keys off this.
	const parentLines = purchase.kind === "refund" ? (purchase.parent?.lines ?? []) : null;
	const isSplit = jobs.length > 1;
	const linesTotal = lines.reduce(
		(n, d) => n + (Number(d.quantity) || 0) * (Number(d.unit_price) || 0),
		0
	);
	const pending = pendingOcrLines(extractedLines, lines);
	const bulk = parentLines ? undefined : sheetDisposition;
	// One line is its own bulk answer: a bar above it would ask the same question twice.
	const showBulk = bulk != null && lines.length >= 2;

	// The line whose picker should open: on its code ("Find by code") or blank (after
	// "Not this item", where the code would only find the item just rejected).
	// `n` re-opens it on a second press.
	const [seek, setSeek] = useState<{ key: string; mode: "code" | "blank"; n: number } | null>(
		null
	);
	const seekLine = (key: string, mode: "code" | "blank") =>
		setSeek((s) => ({ key, mode, n: (s?.n ?? 0) + 1 }));

	// Every change goes out with following lines already on the sheet's answer, so a
	// line added, seeded, split or repriced never carries a stale one to submit.
	const emit = (next: LineDraft[]) =>
		onChange(bulk ? applySheetDisposition(next, bulk) : next);

	// Lines plus tax must reconcile to what was paid, within a cent — checked
	// here as well as at submit because here is
	// the only place it can still be fixed - at submit the technician has left the
	// counter. A cent of slack, for a receipt that rounds its own tax.
	const paid = totalPaid;
	const expected = linesTotal + taxAmount;
	const shortfall = paid > 0 ? paid - expected : 0;
	const mismatched = Math.abs(shortfall) > 0.01;
	const unconfirmed = lines.filter((l) => !l.acknowledged).length;
	const unassigned = lines.filter((l) => !l.allocationKey).length;

	// One summary region rather than a live region per line: OCR lands on every line
	// at once, and N regions announcing together is unreadable. The per-line marks
	// stay visual and are still reachable by navigating the line itself.
	// The cutoff is the one the scan was judged by. A purchase scanned before it was
	// recorded has none, and gets no marks rather than a guessed threshold.
	const lineCutoff = purchase.ocr_field_flags?.line_cutoff ?? null;
	const isLowLine = (score: number | null) =>
		lineCutoff != null && score != null && score < lineCutoff;
	const lowConfidenceCount = lines.filter(
		(l) => !l.acknowledged && isLowLine(l.ocrConfidence)
	).length;

	// Pressing the offer is what unmounts it, so focus would fall to <body> and
	// drop a keyboard user at the top of the page - away from the very lines they
	// just asked for. Held as an index because the rows do not exist yet.
	const listRef = useRef<HTMLDivElement>(null);
	const [seedFrom, setSeedFrom] = useState<number | null>(null);
	useEffect(() => {
		if (seedFrom == null) return;
		listRef.current
			?.querySelector<HTMLInputElement>(`[data-line-index="${seedFrom}"]`)
			?.focus();
		setSeedFrom(null);
	}, [seedFrom]);

	const seedExtracted = () => {
		setSeedFrom(lines.length);
		emit([
			...lines,
			...draftsFromOcr(pending, jobs.length === 1 ? jobs[0]!.key : ""),
		]);
	};

	// Answering stock & billing on the line itself takes it off the sheet's answer;
	// `applySheetDisposition` lets it go again if the answer is the same one.
	const edit = (i: number, patch: Partial<LineDraft>) => {
		const own = "disposition" in patch || "disposition_vehicle_id" in patch;
		emit(
			lines.map((d, j) =>
				j === i ? { ...d, ...patch, ...(own ? { dispositionPinned: true } : {}) } : d
			)
		);
	};

	// The halves land next to each other, because the second one is only
	// intelligible beside the line it came out of.
	const split = (i: number) => {
		const other = jobs.find((j) => j.key !== lines[i]!.allocationKey) ?? jobs[0]!;
		const halves = splitLine(lines[i]!, other.key);
		emit([...lines.slice(0, i), ...halves, ...lines.slice(i + 1)]);
	};

	return (
		<section className="rounded-xl border border-border bg-base p-4">
			<div className="mb-3 flex items-baseline justify-between">
				<h2 className="text-sm font-semibold text-text-primary">
					{copy.linesTitle}
				</h2>
				<span className="text-xs tabular-nums text-text-muted">
					{t("lines.count", { count: lines.length, total: money(linesTotal) })}
				</span>
			</div>

			{/* Above the lines, because it is about lines that are not there. The
			    seeded rows land beside what was typed and each arrives unconfirmed,
			    so nothing is overwritten and submit stays blocked until they are
			    checked. */}
			{editable && pending.length > 0 && (
				<button
					type="button"
					onClick={seedExtracted}
					className="mb-3 flex w-full items-center gap-2 rounded-lg border border-warning-border bg-warning-bg px-3 py-2.5 text-left text-xs text-warning-text transition-colors duration-150 ease-out hover:border-warning"
				>
					<ScanLine aria-hidden size={14} className="flex-shrink-0" />
					<span className="min-w-0 flex-1">
						{t("lines.pending", { count: pending.length, noun })}
					</span>
				</button>
			)}

			{/* Both announcements share the one region: OCR lands on every line at
			    once, and regions announcing over each other read worse than one that
			    changes. */}
			<div role="status" aria-live="polite" className="sr-only">
				{[
					pending.length > 0
						? t("lines.pendingStatus", { count: pending.length, noun })
						: "",
					lowConfidenceCount > 0
						? t("lines.lowConfidence", { count: lowConfidenceCount, noun })
						: "",
				]
					.filter(Boolean)
					.join(" ")}
			</div>

			{showBulk && (
				<BulkDispositionBar
					value={bulk}
					lines={lines}
					myVehicle={myVehicle}
					editable={editable}
					onChange={(next) => onSheetDispositionChange?.(next)}
					onMatchAll={() =>
						emit(lines.map((d) => ({ ...d, dispositionPinned: false })))
					}
				/>
			)}

			{editable && parentLines && (
				<RefundPartPicker
					parentLines={parentLines}
					lines={lines}
					allocationKey={jobs.length === 1 ? jobs[0]!.key : ""}
					onChange={onChange}
				/>
			)}

			<div ref={listRef} className="space-y-3">
				{lines.map((d, i) => {
					const lowConfidence = isLowLine(d.ocrConfidence);
					return (
						<div
							key={d.key}
							className="rounded-lg border border-border bg-surface p-3"
							data-testid="purchase-line"
						>
							<div className="flex items-start gap-2">
								<input
									value={d.description}
									data-line-index={i}
									disabled={!editable}
									onChange={(e) =>
										edit(i, {
											description:
												e
													.target
													.value,
										})
									}
									placeholder={copy.linePlaceholder}
									className="h-11 min-w-0 flex-1 rounded-md border border-border bg-base px-2 text-sm text-text-primary placeholder:text-text-muted disabled:opacity-60"
								/>
								{/* One counter item can genuinely serve two jobs, and the only
								    honest answer is two lines. Offered only where there is a
								    second job to send half of it to. */}
								{editable && isSplit && (
									<button
										type="button"
										aria-label={t("lines.split", {
											name: d.description || t("lines.thisItem"),
										})}
										onClick={() =>
											split(i)
										}
										className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-md border border-border text-text-muted hover:text-text-primary"
									>
										<Split
											aria-hidden
											size={14}
										/>
									</button>
								)}
								{editable && (
									<button
										type="button"
										aria-label={t("lines.remove")}
										onClick={() =>
											emit(
												lines.filter(
													(
														_,
														j
													) =>
														j !==
														i
												)
											)
										}
										className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-md border border-border text-text-muted hover:text-error-text"
									>
										<Trash2
											aria-hidden
											size={14}
										/>
									</button>
								)}
							</div>

							{d.product_code && (
								<div className="mt-2">
									<span className="mb-1 block text-xs text-text-muted">
										{t("lines.partCode")}
									</span>
									{/* Read as a field beside qty and price; the action is a
									    segment of it rather than a button floating loose. */}
									<div className="flex min-h-11 items-stretch overflow-hidden rounded-md border border-border bg-base">
										<span className="flex min-w-0 flex-1 items-center break-all px-2 py-1 font-mono text-sm text-text-primary">
											{d.product_code}
										</span>
									{editable && d.item && codeLinked(d) && (
										<button
											type="button"
											onClick={() => {
												seekLine(d.key, "blank");
												edit(i, {
													item: null,
													inventory_item_id: "",
													match_source: "declined",
													declinedCodeMatch: true,
												});
											}}
											className={`${CODE_ACTION} text-text-secondary hover:bg-surface hover:text-error-text`}
										>
											<X aria-hidden size={14} />
											{t("lines.notThisItem")}
										</button>
									)}
									{/* An unknown or shared code links nothing on its own; the
									    search is offered rather than run for every such line. */}
									{editable && !d.item && !d.declinedCodeMatch && (
										<button
											type="button"
											onClick={() => seekLine(d.key, "code")}
											className={`${CODE_ACTION} bg-primary-bg text-primary-text hover:bg-primary-bg-dim`}
										>
											<Search aria-hidden size={14} />
											{t("lines.findByCode")}
										</button>
									)}
									</div>
									{/* The name in the summary below truncates, and a wrong
									    size or rating only shows at the end of it. */}
									{d.item && d.match_source && (
										<p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-text-secondary">
											<MatchSourceTag source={d.match_source} />
											{codeLinked(d) && (
												<span className="min-w-0 break-words">
													{t("lines.linkedTo", { name: d.item.name })}
												</span>
											)}
										</p>
									)}
								</div>
							)}

							{/* Laid out as the sum it is - qty × price = total - so the
							    total reads as the result rather than a field that lost
							    its border. */}
							<div className="mt-2 flex items-end gap-1.5">
								<label className="w-20 flex-shrink-0">
									<span className="mb-1 block text-xs text-text-muted">
										{t("lines.qty")}
									</span>
									<input
										value={d.quantity}
										disabled={!editable}
										inputMode="decimal"
										onChange={(e) =>
											edit(i, {
												quantity: e
													.target
													.value,
											})
										}
										className="h-11 w-full rounded-md border border-border bg-base px-2 text-sm tabular-nums text-text-primary disabled:opacity-60"
									/>
								</label>
								<span
									aria-hidden
									className="flex h-11 flex-shrink-0 items-center text-sm text-text-muted"
								>
									×
								</span>
								<label className="min-w-0 flex-1">
									<span className="mb-1 block text-xs text-text-muted">
										{t("lines.unitPrice")}
									</span>
									<input
										value={d.unit_price}
										disabled={!editable}
										inputMode="decimal"
										onChange={(e) =>
											edit(i, {
												unit_price: e
													.target
													.value,
											})
										}
										className="h-11 w-full rounded-md border border-border bg-base px-2 text-sm tabular-nums text-text-primary disabled:opacity-60"
									/>
								</label>
								<span
									aria-hidden
									className="flex h-11 flex-shrink-0 items-center text-sm text-text-muted"
								>
									=
								</span>
								<div className="min-w-[4.5rem] flex-shrink-0 text-right">
									<span className="mb-1 block text-xs text-text-muted">
										{t("lines.lineTotal")}
									</span>
									<p className="flex h-11 items-center justify-end text-sm font-semibold tabular-nums text-text-primary">
										{money(
											(Number(
												d.quantity
											) || 0) *
												(Number(
													d.unit_price
												) ||
													0)
										)}
									</p>
								</div>
							</div>

							{/* Only on a split receipt. With one job this is a question
							    with one answer, and asking it costs every ordinary
							    counter trip a step. */}
							{isSplit && (
								<label className="mt-2 block min-w-0">
									<span className="mb-1 block text-xs text-text-muted">
										{t("lines.job")}
									</span>
									<TechSelect
										value={
											d.allocationKey
										}
										disabled={!editable}
										onChange={(e) =>
											edit(i, {
												allocationKey:
													e
														.target
														.value,
											})
										}
									>
										{/* Blank is a real state, not a placeholder: submit
										    refuses while any line is still on it. */}
										<option value="">{t("lines.chooseJob")}</option>
										{jobs.map((j) => (
											<option
												key={
													j.key
												}
												value={
													j.key
												}
											>
												{
													j.label
												}
											</option>
										))}
									</TechSelect>
								</label>
							)}

							{parentLines ? (
								<RefundLineStock
									draft={d}
									parentLines={parentLines}
								/>
							) : (
								<LineStockDisclosure
									draft={d}
									editable={editable}
									myVehicle={myVehicle}
									seek={
										seek?.key === d.key
											? { mode: seek.mode, n: seek.n }
											: null
									}
									onChange={(patch) => {
										if ("item" in patch) {
											// A hand pick on a coded line is `manual` once saved;
											// shown so now rather than after the round trip.
											if (patch.item) {
												patch = {
													...patch,
													match_source: d.product_code
														? "manual"
														: null,
												};
											} else if (
												d.product_code &&
												(d.item || d.declinedCodeMatch)
											) {
												// Clearing any item off a coded line, hand-picked
												// or not, is rejecting the code: left unsaid, the
												// server re-links its match on save.
												patch = {
													...patch,
													match_source: "declined",
													declinedCodeMatch: true,
												};
											} else {
												patch = { ...patch, match_source: null };
											}
											setSeek(null);
										}
										edit(i, patch);
									}}
									following={
										showBulk
											? !d.dispositionPinned
											: undefined
									}
									onFollow={() =>
										emit(
											lines.map((x, j) =>
												j === i
													? {
															...x,
															dispositionPinned: false,
														}
													: x
											)
										)
									}
								/>
							)}

							{lowConfidence && !d.acknowledged && (
								<p className="mt-2 inline-flex items-center gap-1 text-xs text-warning-text">
									<OcrLineMark confidence={d.ocrConfidence!} />{" "}
									{t("lines.lowLine", { noun })}
								</p>
							)}

							{/* A full-width toggle rather than a bare checkbox: every line
							    blocks submit until confirmed, so the pending ones have to
							    stand out from the done ones at a glance. Low-confidence
							    lines go amber because those are the ones likely misread. */}
							{editable && (
								<label
									className={`relative mt-3 flex min-h-12 cursor-pointer items-center justify-center gap-2.5 rounded-lg border px-3 py-2 text-center text-sm transition-colors duration-150 ease-out has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
										d.acknowledged
											? "border-success-border bg-success-bg font-medium text-success-text"
											: lowConfidence
												? "border-warning bg-warning-bg font-semibold text-warning-text"
												: "border-primary bg-primary-bg font-semibold text-primary-text hover:bg-primary-bg-dim"
									}`}
								>
									{/* The visible copy changes with the state; the name stays
									    the one statement being checked. */}
									<input
										type="checkbox"
										aria-label={t("lines.matches", { noun })}
										checked={
											d.acknowledged
										}
										onChange={(e) =>
											edit(i, {
												acknowledged:
													e
														.target
														.checked,
											})
										}
										className="sr-only"
									/>
									{d.acknowledged ? (
										<>
											<span
												aria-hidden
												className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-success text-[var(--color-base)]"
											>
												<Check
													size={12}
													strokeWidth={3}
												/>
											</span>
											<span aria-hidden className="min-w-0 text-balance">
												{t("lines.approvedMatch", { noun })}
											</span>
										</>
									) : (
										<>
											<Check
												aria-hidden
												size={16}
												strokeWidth={2.5}
												className="flex-shrink-0"
											/>
											<span aria-hidden className="min-w-0 text-balance">
												{t("lines.confirmMatch", { noun })}
											</span>
										</>
									)}
								</label>
							)}
							{!editable && d.acknowledged && (
								<p className="mt-3 flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-success-border bg-success-bg px-3 text-xs font-medium text-success-text">
									<Check
										aria-hidden
										size={14}
									/>
									{t("lines.approvedMatch", { noun })}
								</p>
							)}
						</div>
					);
				})}
			</div>

			{editable && (
				<button
					type="button"
					onClick={() =>
						emit([
							...lines,
							blankLine(
								jobs.length === 1
									? jobs[0]!.key
									: ""
							),
						])
					}
					// An empty slot at the end of the list rather than a peer of the
					// lines: a scanned receipt usually brings its own, so this is the
					// fallback, not the next step.
					className="mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-sm font-medium text-text-muted transition-colors duration-150 ease-out hover:border-primary-border hover:bg-primary-bg-subtle hover:text-primary-text"
				>
					<Plus aria-hidden size={14} /> {t("lines.add")}
				</button>
			)}

			{editable && unconfirmed > 0 && (
				<p className="mt-2 text-xs text-text-muted">
					{t("lines.unconfirmed", { count: unconfirmed, noun })}
				</p>
			)}

			{/* Said here rather than only at the submit button: the fix is on these
			    rows, so the count belongs beside them. */}
			{editable && isSplit && unassigned > 0 && (
				<p className="mt-2 text-xs text-warning-text">
					{t(parentLines ? "lines.unassignedRefund" : "lines.unassigned", {
						count: unassigned,
					})}
				</p>
			)}

			{editable && mismatched && (
				// One string rather than interpolated fragments: it is a plain
				// sentence, and split across nodes it is read out in pieces.
				<p className="mt-2 text-xs text-warning-text">
					{t(shortfall > 0 ? "lines.short" : "lines.over", {
						paid: money(paid),
						verb: copy.reconcileVerb,
						diff: money(Math.abs(shortfall)),
					})}
				</p>
			)}

		</section>
	);
}
