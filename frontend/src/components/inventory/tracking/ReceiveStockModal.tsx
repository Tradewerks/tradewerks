import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { InventoryItem } from "../../../types/inventory";
import type { ReceiveInventoryInput } from "../../../types/tracking";
import { useReceiveInventoryMutation } from "../../../hooks/useTracking";
import { useLabelQueueStore } from "../../../stores/labelQueueStore";
import { useToast } from "../../ui/useToast";
import SerialCaptureList from "./SerialCaptureList";
import BatchCaptureFields, { type BatchCaptureValue } from "./BatchCaptureFields";
import { isStorableStockQty } from "../stockQtyPrecision";
import SupplierPicker from "../SupplierPicker";
import type { SupplierCapture } from "../../../types/suppliers";
import { FieldLabel, FIELD_INVALID, describedBy } from "../../ui/forms/FormField";
import { FormFooterError } from "../../ui/forms/FormFooterError";
import { useRevealedErrors, type FieldErrors } from "../../ui/forms/formErrors";
import { errorMessage } from "../../../util/util";
import { INPUT, LABEL } from "../../ui/forms/fieldStyles";

interface ReceiveStockModalProps {
	isOpen: boolean;
	onClose: () => void;
	item: Pick<InventoryItem, "id" | "name" | "is_serialized" | "is_batch_tracked">;
}

const emptyBatch: BatchCaptureValue = {
	mode: "new",
	batch_number: "",
	expires_at: null,
};

// Standalone "Receive Stock" modal — the post-creation counterpart to the
// create wizard's capture step (CreateInventoryItem's handleAdvanceFromCapture).
// Reuses the same capture components + receive mutation so serials/batches can
// be added to an item that already exists.
export default function ReceiveStockModal({ isOpen, onClose, item }: ReceiveStockModalProps) {
	// A string, not a number: coercing on every keystroke snapped "0.5" to 1
	// and the native min=1/no-step input rejected "2.5" outright, so a batch-
	// tracked measured item could never receive a fractional quantity even
	// though the ledger stores 2 dp (review I7). Serialized items stay whole —
	// a serial is one indivisible unit.
	const [qty, setQty] = useState("1");
	const [serialValues, setSerialValues] = useState<string[]>([]);
	const [autoSerial, setAutoSerial] = useState(false);
	const [batchValue, setBatchValue] = useState<BatchCaptureValue>(emptyBatch);
	// Kept as a string, not a number: "" must stay distinguishable from 0 so a
	// blank field records "cost unknown" rather than a free purchase.
	const [unitCost, setUnitCost] = useState("");
	const [supplier, setSupplier] = useState<SupplierCapture>({});
	const [error, setError] = useState<string | null>(null);

	const receiveMutation = useReceiveInventoryMutation(item.id);
	const addToLabelQueue = useLabelQueueStore((s) => s.add);
	const toast = useToast();
	const formRef = useRef<HTMLFormElement>(null);

	// Mirrors the backend: z.number().positive() + isStorableStockQty, and the
	// controller's whole-number rule for serialized items.
	const parsedQty = Number(qty.trim());
	const qtyError =
		qty.trim() === "" || !Number.isFinite(parsedQty) || parsedQty <= 0
			? "Must be more than 0"
			: item.is_serialized && !Number.isInteger(parsedQty)
				? "Whole units only (serialized)"
				: !isStorableStockQty(parsedQty)
					? "Max 2 decimals"
					: null;
	const parsedUnitCost = unitCost.trim() === "" ? null : Number(unitCost);
	const unitCostError =
		parsedUnitCost != null && (!Number.isFinite(parsedUnitCost) || parsedUnitCost < 0)
			? "0 or more, or leave blank"
			: null;
	const fieldErrors: FieldErrors = {};
	if (qtyError) fieldErrors.qty = qtyError;
	if (unitCostError) fieldErrors.unitCost = unitCostError;
	const getFormRoot = useCallback(() => formRef.current, []);
	const { shown, attempt, reset: resetReveal } = useRevealedErrors(fieldErrors, getFormRoot);
	// Serial entry needs a whole count to size itself by; while the field is
	// blank or invalid it sizes to nothing rather than a guessed 1.
	const serialTarget = qtyError == null && Number.isInteger(parsedQty) ? parsedQty : 0;

	// Reset to a clean slate every time the modal opens so a prior receive's
	// values never leak into the next one.
	useEffect(() => {
		if (isOpen) {
			setQty("1");
			setSerialValues([]);
			setAutoSerial(false);
			setBatchValue(emptyBatch);
			setUnitCost("");
			setSupplier({});
			setError(null);
			resetReveal();
		}
	}, [isOpen, item.id, resetReveal]);

	if (!isOpen) return null;

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (receiveMutation.isPending) return;
		setError(null);

		if (!attempt()) return;
		// Mirrors handleAdvanceFromCapture's guards in CreateInventoryItem.
		// Auto-assign skips the per-unit entry (the backend synthesizes them).
		if (item.is_serialized && !autoSerial && serialValues.length !== serialTarget) {
			setError(
				`Enter exactly ${serialTarget} serial number${serialTarget === 1 ? "" : "s"} (currently ${serialValues.length}).`,
			);
			return;
		}
		if (item.is_batch_tracked && batchValue.mode === "new" && !batchValue.batch_number.trim()) {
			setError("Enter a batch/lot number.");
			return;
		}

		const input: ReceiveInventoryInput = {
			qty: parsedQty,
			// Omitted when blank — the paid-cost history counts a receipt with no
			// recorded cost as unknown rather than averaging in a zero.
			...(parsedUnitCost != null ? { unit_cost: parsedUnitCost } : {}),
			// Optional everywhere: an unattributed receipt is better than a blocked one.
			...supplier,
			...(item.is_serialized
				? autoSerial
					? { auto_serial: true }
					: { serial_numbers: serialValues.map((s) => s.trim()) }
				: {}),
			...(item.is_batch_tracked
				? batchValue.mode === "existing"
					? { batch_id: batchValue.batch_id }
					: {
							batch: {
								batch_number: batchValue.batch_number.trim(),
								expires_at: batchValue.expires_at,
							},
						}
				: {}),
		};

		try {
			const result = await receiveMutation.mutateAsync(input);

			// Best-effort — mirrors the create wizard; never block on label-queue.
			try {
				for (const serial of result.created_serials ?? []) {
					addToLabelQueue({
						id: serial.id,
						code: serial.code,
						kind: "serial",
						primaryLabel: item.name,
						secondaryLabel: serial.serial_number,
					});
				}
				if (result.batch) {
					addToLabelQueue({
						id: result.batch.id,
						code: result.batch.code,
						kind: "batch",
						primaryLabel: item.name,
						secondaryLabel: result.batch.batch_number,
					});
				}
			} catch {
				// no-op
			}

			toast.success("Stock received");
			onClose();
		} catch (err) {
			console.error("Failed to receive stock:", err);
			const message = errorMessage(err, "Failed to receive stock");
			setError(message);
			toast.error(message);
		}
	};

	return (
		<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
			<div className="bg-base rounded-xl w-full max-w-lg border border-border-subtle max-h-[90vh] flex flex-col overflow-hidden">
				<div className="flex shrink-0 justify-between items-center px-6 pt-6 pb-5">
					<div>
						<h2 className="text-2xl font-bold text-text-primary">Receive Stock</h2>
						<p className="text-sm text-text-tertiary mt-0.5">{item.name}</p>
					</div>
					<button
						onClick={onClose}
						className="text-text-tertiary hover:text-text-primary transition-colors"
						aria-label="Close"
					>
						<X size={24} />
					</button>
				</div>

				{/* noValidate: the quantity rules (positive, 2 dp, whole for serialized)
				    are checked in handleSubmit with the same messages as the rest of
				    this form, rather than the browser's generic step/min tooltip. The form
				    is the flex column so the buttons stay inside it and still submit,
				    while only the fields scroll. */}
				<form
					ref={formRef}
					onSubmit={handleSubmit}
					noValidate
					className="flex min-h-0 flex-1 flex-col"
				>
					<div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6">
						<div>
							<FieldLabel
								htmlFor="receive-qty"
								messageId="receive-qty-msg"
								error={shown.qty}
								className={LABEL}
							>
								Quantity
							</FieldLabel>
							<input
								id="receive-qty"
								type="number"
								min={item.is_serialized ? 1 : 0.01}
								step={item.is_serialized ? 1 : 0.01}
								inputMode={item.is_serialized ? "numeric" : "decimal"}
								value={qty}
								onChange={(e) => setQty(e.target.value)}
								aria-invalid={!!shown.qty}
								aria-describedby={describedBy("receive-qty-msg", shown.qty)}
								className={`${INPUT} ${shown.qty ? FIELD_INVALID : ""}`}
							/>
							{item.is_serialized && (
								<p className="text-xs text-text-muted mt-1">
									{autoSerial
										? `${serialTarget} serial number${serialTarget === 1 ? "" : "s"} will be auto-assigned.`
										: "Enter one serial number per unit below."}
								</p>
							)}
						</div>

						<div>
							<FieldLabel
								htmlFor="receive-unit-cost"
								messageId="receive-unit-cost-msg"
								error={shown.unitCost}
								className={LABEL}
							>
								Unit cost paid
							</FieldLabel>
							<input
								id="receive-unit-cost"
								type="number"
								min={0}
								step="0.01"
								placeholder="—"
								value={unitCost}
								onChange={(e) => setUnitCost(e.target.value)}
								aria-invalid={!!shown.unitCost}
								aria-describedby={describedBy("receive-unit-cost-msg", shown.unitCost)}
								className={`${INPUT} ${shown.unitCost ? FIELD_INVALID : ""}`}
							/>
							<p className="text-xs text-text-muted mt-1">
								What the supplier billed per unit on this receipt. Leave blank if
								unknown — it's recorded as unknown, not as zero.
							</p>
						</div>

						<div>
							<SupplierPicker value={supplier} onChange={setSupplier} />
							<p className="text-xs text-text-muted mt-1">
								Who this stock was bought from. Drives the cost origin on the
								item's price history.
							</p>
						</div>

						{item.is_serialized && (
							<div className="space-y-2">
								<label className="flex items-center gap-2 text-sm text-text-secondary cursor-pointer">
									<input
										type="checkbox"
										checked={autoSerial}
										onChange={(e) => setAutoSerial(e.target.checked)}
										className="h-4 w-4 rounded border-border bg-base text-primary focus:ring-primary cursor-pointer"
									/>
									Auto-assign serial numbers
								</label>
								{autoSerial ? (
									<p className="text-xs text-text-muted">
										Use this when units have no manufacturer serial — each gets a
										unique scannable code automatically.
									</p>
								) : (
									<SerialCaptureList
										itemId={item.id}
										targetCount={serialTarget}
										value={serialValues}
										onChange={setSerialValues}
									/>
								)}
							</div>
						)}

						{item.is_batch_tracked && (
							<BatchCaptureFields itemId={item.id} value={batchValue} onChange={setBatchValue} />
						)}
					</div>

					{/* Capture-count and batch errors have no single field to sit beside,
					    so they share the footer's error slot with save failures. */}
					<div className="flex shrink-0 items-center justify-between gap-3 px-6 pt-4 pb-6">
						<FormFooterError message={error} />
						<div className="flex shrink-0 gap-3">
							<button
								type="button"
								onClick={onClose}
								className="px-4 py-2 bg-surface hover:bg-surface-raised text-text-primary rounded-md transition-colors"
							>
								Cancel
							</button>
							<button
								type="submit"
								disabled={receiveMutation.isPending}
								className="px-4 py-2 bg-primary-hover hover:bg-primary-active disabled:bg-primary-disabled disabled:cursor-not-allowed text-on-primary rounded-md transition-colors"
							>
								{receiveMutation.isPending ? "Receiving…" : "Receive Stock"}
							</button>
						</div>
					</div>
				</form>
			</div>
		</div>
	);
}
