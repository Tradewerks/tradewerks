import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	AlertTriangle,
	ChevronDown,
	PackagePlus,
	Truck,
	Undo2,
	Warehouse,
	Wrench,
} from "lucide-react";
import CatalogItemPicker from "../../inventory/CatalogItemPicker";
import type { FieldPurchaseDisposition } from "../../../types/fieldPurchases";
import Segmented from "./Segmented";
import { FOLLOW_BUTTON } from "./followButton";
import type { LineDraft } from "./lineDrafts";

// The job first, as on the sheet's own answer: it is the ordinary one.
const DISPOSITIONS: FieldPurchaseDisposition[] = ["non_stock", "receive"];

/**
 * What becomes of the part, kept off the transcription path. A technician reading
 * the paper top to bottom types a description, a quantity, a price and a job; where
 * the part ended up and which SKU it maps to are inventory's questions, and asking
 * them inline put three more controls between one receipt line and the next.
 *
 * Folded away, never dropped: `disposition` is the sole gate on billing the visit
 * and on stock intake, so the summary states it out loud on every line — and warns
 * on the one value that does neither.
 */
export default function LineStockDisclosure({
	draft,
	editable,
	myVehicle,
	onChange,
	following,
	onFollow,
	seek,
}: {
	draft: LineDraft;
	editable: boolean;
	/**
	 * The truck this technician is signed onto — the only vehicle a field purchase
	 * can stock. The fleet is not offered here: the server refuses a purchase that
	 * stocks another crew's van, so offering that choice would only be offering
	 * one that fails on submit.
	 */
	myVehicle?: { id: string; name: string } | null;
	onChange: (patch: Partial<LineDraft>) => void;
	/**
	 * Whether this line takes the sheet's stock & billing answer (true) or was set on
	 * its own (false). Undefined where the sheet asks no bulk question — one line, or
	 * a refund — and the row reads as it always has.
	 */
	following?: boolean;
	/** Puts a line set on its own back onto the sheet's answer. */
	onFollow?: () => void;
	/**
	 * Opens this line and its item search, on the receipt's code or blank. A new `n`
	 * opens it again.
	 */
	seek?: { mode: "code" | "blank"; n: number } | null;
}) {
	// An unrecorded line bills nobody and stocks nothing. Opening it is the only
	// way a collapsed group can still ask the question.
	const [open, setOpen] = useState(draft.disposition === "");
	const panelId = useId();
	const seekN = seek?.n ?? 0;
	useEffect(() => {
		if (seekN) setOpen(true);
	}, [seekN]);
	const { t } = useTranslation();

	const summary =
		draft.disposition === "receive"
			? {
					text: draft.disposition_vehicle_id
						? t("stock.toTruck", {
								name:
									myVehicle?.name ??
									t("stock.yourTruck"),
							})
						: t("stock.toWarehouse"),
					warn: false,
				}
			: draft.disposition === "non_stock"
				? { text: t("stock.billed"), warn: false }
				: { text: t("stock.notRecorded"), warn: true };

	// A follower is inherited, so it recedes; a line set on its own is an exception
	// and is what a technician scanning the list needs to find.
	const pinned = following === false;
	const summaryTone = summary.warn
		? "text-warning-text"
		: following
			? "text-text-muted"
			: pinned
				? "text-text-primary"
				: "text-text-secondary";

	return (
		<div
			className={`mt-2 rounded-md border ${pinned ? "border-border border-l-2 border-l-primary" : "border-border"}`}
		>
			<button
				type="button"
				aria-expanded={open}
				aria-controls={panelId}
				onClick={() => setOpen((o) => !o)}
				className="flex min-h-11 w-full items-center gap-2 px-2.5 text-left"
			>
				<ChevronDown
					aria-hidden
					size={14}
					className={`flex-shrink-0 text-text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`}
				/>
				<span className="flex-shrink-0 text-xs text-text-muted">
					{t("stock.title")}
				</span>
				<span className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
					{draft.item && (
						<span className="min-w-0 truncate text-xs text-text-faint">
							{draft.item.name}
						</span>
					)}
					{/* Paired with an icon rather than carried by the colour alone:
					    this row is scanned down a list of lines, and the whole
					    point of the warn state is that it stands out. */}
					<span
						className={`inline-flex flex-shrink-0 items-center gap-1 text-xs font-medium ${summaryTone}`}
					>
						{summary.warn && (
							<AlertTriangle aria-hidden size={12} />
						)}
						{summary.text}
						{following && (
							<span className="font-normal text-text-faint">
								{t("stock.allItems")}
							</span>
						)}
						{pinned && !summary.warn && (
							<span className="font-normal text-text-muted">
								{t("stock.thisItem")}
							</span>
						)}
					</span>
				</span>
			</button>

			{open && (
				<div
					id={panelId}
					className="space-y-3 border-t border-border-subtle p-3"
				>
					{/* Same control as the sheet's Stock & billing answer above the
					    lines, which is what fills this in: a line is only ever moved
					    off that answer, never asked from blank. */}
					<div>
						<span
							id={`${panelId}-what`}
							className="mb-1.5 block text-xs text-text-muted"
						>
							{t("stock.whatHappened")}
						</span>
						<Segmented
							labelledBy={`${panelId}-what`}
							value={draft.disposition}
							disabled={!editable}
							options={DISPOSITIONS.map((k) => ({
								value: k,
								label: t(`stock.disposition.${k}`),
								icon:
									k === "receive"
										? PackagePlus
										: Wrench,
							}))}
							onPick={(disposition) =>
								onChange({
									disposition,
									disposition_vehicle_id:
										disposition ===
										"receive"
											? draft.disposition_vehicle_id ||
												(myVehicle?.id ??
													"")
											: "",
								})
							}
						/>

						{/* A follow-up to "Added to stock", so it hangs off that answer
						    rather than sitting beside it as a peer question. */}
						{draft.disposition === "receive" && (
							<div className="mt-3 border-l-2 border-primary-border pl-3">
								<span
									id={`${panelId}-dest`}
									className="mb-1.5 block text-xs text-text-muted"
								>
									{t("stock.goesOnto")}
								</span>
								<Segmented
									labelledBy={`${panelId}-dest`}
									value={
										draft.disposition_vehicle_id
									}
									disabled={!editable}
									options={[
										{
											value: "",
											label: t(
												"stock.warehouse"
											),
											icon: Warehouse,
										},
										...(myVehicle
											? [
													{
														value: myVehicle.id,
														label: myVehicle.name,
														icon: Truck,
													},
												]
											: []),
									]}
									onPick={(id) =>
										onChange({
											disposition_vehicle_id:
												id,
										})
									}
								/>
								{/* Warehouse is always a legitimate answer, so nothing here
								    blocks the line — a technician with no truck assigned just
								    has one destination, and is told why rather than left
								    wondering where their van went. */}
								{!myVehicle && (
									<p className="mt-1.5 text-xs text-text-muted">
										{t("stock.noTruck")}
									</p>
								)}
							</div>
						)}
						{/* Last, under the answers it would replace: full width so it is never
						    squeezed beside the question on a narrow phone. */}
						{pinned && editable && onFollow && (
							<button
								type="button"
								onClick={onFollow}
								className={`${FOLLOW_BUTTON} mt-3 h-11 w-full text-sm`}
							>
								<Undo2 aria-hidden size={16} />
								{t("stock.matchAll")}
							</button>
						)}
					</div>

					<div className="border-t border-border-subtle pt-3">
						<span className="mb-1.5 block text-xs text-text-muted">
							{t("stock.catalogItem")}
						</span>
						{/* Searched on the server. This was a native select holding every
						    item in the catalog, once per line — no search, no SKU, no
						    cost, and a scroll to the bottom of the whole catalog to
						    reach the fields underneath it. */}
						<CatalogItemPicker
							scope="catalog"
							value={draft.item}
							disabled={!editable}
							ariaLabel={t("stock.catalogAria")}
							initialQuery={
								seek?.mode === "code"
									? draft.product_code
									: ""
							}
							openToken={seekN}
							placeholder={t("stock.searchCatalog")}
							onChange={(item) =>
								onChange({
									item,
									inventory_item_id:
										item?.id ?? "",
								})
							}
						/>
					</div>
				</div>
			)}
		</div>
	);
}
