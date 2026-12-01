import { useId } from "react";
import { useTranslation } from "react-i18next";
import { PackagePlus, Truck, Undo2, Warehouse, Wrench } from "lucide-react";
import type { FieldPurchaseDisposition } from "../../../types/fieldPurchases";
import { dispositionSentence } from "../../fieldPurchases/dispositionSummary";
import { isNegativeLine, type LineDraft, type SheetDisposition } from "./lineDrafts";
import Segmented from "./Segmented";
import { FOLLOW_BUTTON } from "./followButton";

/**
 * The receipt's stock & billing answer, asked once for every line. Lines follow it
 * unless they were set on their own, and the ones that were are counted here so
 * the exceptions are never invisible behind the bulk answer.
 */
export default function BulkDispositionBar({
	value,
	lines,
	myVehicle,
	editable,
	onChange,
	onMatchAll,
}: {
	value: SheetDisposition;
	lines: LineDraft[];
	myVehicle?: { id: string; name: string } | null;
	editable: boolean;
	onChange: (next: SheetDisposition) => void;
	/** Lets every pinned line go back to following the sheet. */
	onMatchAll: () => void;
}) {
	const id = useId();
	const { t } = useTranslation();

	if (!editable) {
		const sentence = dispositionSentence(
			lines.map((l) => ({
				disposition: l.disposition || null,
				vehicleName: l.disposition_vehicle_id
					? l.disposition_vehicle_id === myVehicle?.id
						? myVehicle.name
						: t("stock.yourTruck")
					: null,
			}))
		);
		return sentence ? (
			<p className="mb-3 text-xs text-text-secondary">
				<span className="text-text-muted">{t("stock.titleDot")}</span>
				{sentence}
			</p>
		) : null;
	}

	const pinned = lines.filter((l) => l.dispositionPinned).length;
	// Following lines the stock answer passes by. Not pinned: nobody chose it for
	// them, the server simply will not take a discount onto a shelf.
	const exempt =
		value.disposition === "receive"
			? lines.filter((l) => !l.dispositionPinned && isNegativeLine(l)).length
			: 0;

	const pickDisposition = (d: FieldPurchaseDisposition) =>
		onChange({
			disposition: d,
			vehicleId:
				d === "receive"
					? value.disposition === "receive"
						? value.vehicleId
						: (myVehicle?.id ?? "")
					: "",
		});

	return (
		<div className="mb-3 rounded-lg border border-border bg-surface p-3">
			<p id={`${id}-what`} className="mb-1.5 text-xs text-text-muted">
				{t("stock.allItemsLabel")}
			</p>
			<Segmented
				labelledBy={`${id}-what`}
				value={value.disposition}
				onPick={pickDisposition}
				// The job first: it is the ordinary answer.
				options={(["non_stock", "receive"] as const).map((k) => ({
					value: k,
					label: t(`stock.disposition.${k}`),
					icon: k === "receive" ? PackagePlus : Wrench,
				}))}
			/>

			{value.disposition === "receive" && (
				<div className="mt-3 border-l-2 border-primary-border pl-3">
					<p id={`${id}-dest`} className="mb-1.5 text-xs text-text-muted">
						{t("stock.goesOnto")}
					</p>
					<Segmented
						labelledBy={`${id}-dest`}
						value={value.vehicleId}
						onPick={(vehicleId) => onChange({ ...value, vehicleId })}
						options={[
							{ value: "", label: t("stock.warehouse"), icon: Warehouse },
							...(myVehicle
								? [{ value: myVehicle.id, label: myVehicle.name, icon: Truck }]
								: []),
						]}
					/>
					{!myVehicle && (
						<p className="mt-1.5 text-xs text-text-muted">
							{t("stock.noTruck")}
						</p>
					)}
				</div>
			)}

			{(pinned > 0 || exempt > 0) && (
				<div className="mt-2.5 flex items-center gap-3">
					<p role="status" className="min-w-0 flex-1 text-xs text-text-muted">
						{[
							pinned > 0 ? t("stock.setSeparately", { count: pinned }) : "",
							exempt > 0 ? t("stock.discountsStay", { count: exempt }) : "",
						]
							.filter(Boolean)
							.join(" · ")}
					</p>
					{pinned > 0 && (
						<button type="button" onClick={onMatchAll} className={`${FOLLOW_BUTTON} h-9 text-xs`}>
							<Undo2 aria-hidden size={14} />
							{t("stock.makeAllMatch")}
						</button>
					)}
				</div>
			)}
		</div>
	);
}
