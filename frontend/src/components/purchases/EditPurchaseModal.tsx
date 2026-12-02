import {
	updatePurchaseSchema,
	replaceLinesSchema,
	DESCRIPTION_MAX,
	type UpdatePurchaseInput,
	type ReplacePurchaseLinesInput,
} from "../../api/purchases";
import type { ReconcileTarget } from "../../api/inventory";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { useEffect, useId, useMemo, useState } from "react";
import SupplierFormModal from "../suppliers/SupplierFormModal";
import FilterableSelect, { type FilterableOption } from "../ui/forms/FilterableSelect";
import { useJobOptions, useJobVisitsByJobIdQuery } from "../../hooks/useJobs";
import { useVehiclesQuery } from "../../hooks/useVehicles";
import { useSuppliers } from "../../hooks/useSuppliers";
import { useTaxGroups } from "../../hooks/useTaxGroups";
import {
	useUpdatePurchaseMutation,
	useReplacePurchaseLinesMutation,
} from "../../hooks/usePurchases";
import { normalizeSupplierName } from "../../lib/suppliers";
import { useCatalogSearchQuery } from "../../hooks/useInventory";
import { type PurchaseLineDisposition, type Purchase } from "../../types/purchases";
import type { SupplierCapture } from "../../types/suppliers";
import { errorMessage, formatCurrency, formatDateTime } from "../../util/util";
import { Plus, Trash2, X } from "lucide-react";
import { usePermission } from "../../hooks/usePermission";
import { FieldError, FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import { FormErrorBanner } from "../ui/forms/FormErrorBanner";
import { useRevealedErrors, zodFieldErrors, type FieldErrors } from "../ui/forms/formErrors";
import { INPUT, LABEL } from "../ui/forms/fieldStyles";
import Dropdown from "../ui/Dropdown";

/** Synthetic option id for "+ Create supplier …", prepended to the supplier field's list. */
const CREATE_SUPPLIER_OPTION_ID = "__create_supplier__";

/** Form-local line shape — qty/price stay strings while typed, converted at submit. */
interface PurchaseLineDraft {
	key: string;
	description: string;
	quantity: string;
	unit_price: string;
	inventory_item_id: string | null;
	catalogItem: ReconcileTarget | null;
	disposition: PurchaseLineDisposition | null;
	disposition_vehicle_id: string | null;
	job_id: string | null;
	job_visit_id: string | null;
}

const blankLine = (): PurchaseLineDraft => ({
	key: crypto.randomUUID(),
	description: "",
	quantity: "",
	unit_price: "",
	inventory_item_id: null,
	catalogItem: null,
	disposition: null,
	disposition_vehicle_id: null,
	job_id: null,
	job_visit_id: null,
});

/** Per-line messages, keyed like the line schema's fields. */
type LineErrors = Partial<
	Record<"description" | "quantity" | "unit_price" | "disposition" | "job_id", string>
>;

interface PurchaseLineRowProps {
	draft: PurchaseLineDraft;
	vehicles: { id: string; name: string }[];
	onChange: (patch: Partial<PurchaseLineDraft>) => void;
	onRemove: () => void;
	errors?: LineErrors;
}

function PurchaseLineRow({ draft, vehicles, onChange, onRemove, errors }: PurchaseLineRowProps) {
	const { data: visits } = useJobVisitsByJobIdQuery(draft.job_id ?? "");
	const lineTotal = (Number(draft.quantity) || 0) * (Number(draft.unit_price) || 0);

	// Server-searched, like CatalogItemPicker — the catalog is too large to filter client-side.
	const [debouncedDescription, setDebouncedDescription] = useState(draft.description);
	useEffect(() => {
		const t = setTimeout(() => setDebouncedDescription(draft.description.trim()), 200);
		return () => clearTimeout(t);
	}, [draft.description]);
	const { data: catalogResults } = useCatalogSearchQuery({
		q: debouncedDescription || undefined,
	});
	const catalogOptions = useMemo<FilterableOption[]>(
		() =>
			(catalogResults ?? []).map((t) => ({
				id: t.id,
				label: t.name,
				sublabel: t.sku ?? undefined,
			})),
		[catalogResults]
	);
	const [jobQuery, setJobQuery] = useState("");
	const { options: jobOptions, selectedLabel: selectedJobLabel } = useJobOptions(
		jobQuery,
		draft.job_id,
		draft.disposition === "non_stock"
	);

	const [priceFocused, setPriceFocused] = useState(false);
	const fid = useId();
	const le = errors ?? {};

	return (
		<div className="space-y-2 rounded-lg border border-border-subtle p-3">
			<FieldLabel
				error={le.description}
				messageId={`${fid}-item-msg`}
				required
				className={LABEL}
			>
				Item
			</FieldLabel>
			<div className="!mt-0 flex items-start gap-2">
				<div className="min-w-0 flex-1 space-y-1">
					<FilterableSelect
						placeholder="Item"
						ariaLabel="Item"
						error={!!le.description}
						maxLength={DESCRIPTION_MAX}
						value={draft.description}
						onChange={(text) => onChange({ description: text })}
						options={catalogOptions}
						preFiltered
						onSelect={(opt) => {
							const item =
								catalogResults?.find(
									(t) => t.id === opt.id
								) ?? null;
							draft.unit_price = String(item?.cost);
							onChange({
								description: opt.label,
								inventory_item_id: item?.id ?? null,
								catalogItem: item,
							});
						}}
					/>
					{draft.catalogItem && (
						<div className="flex items-center justify-between gap-2 rounded border border-primary-border bg-primary-bg px-2 py-1 text-xs">
							<span className="truncate text-text-primary">
								Linked to catalog
								{draft.catalogItem.sku
									? ` · ${draft.catalogItem.sku}`
									: ""}
							</span>
							<button
								type="button"
								aria-label="Unlink catalog item"
								onClick={() =>
									onChange({
										inventory_item_id:
											null,
										catalogItem: null,
									})
								}
								className="shrink-0 text-text-muted hover:text-error-text"
							>
								<X size={12} />
							</button>
						</div>
					)}
				</div>
				<button
					type="button"
					aria-label="Remove line"
					onClick={onRemove}
					className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md border border-border text-text-muted hover:text-error-text"
				>
					<Trash2 size={14} />
				</button>
			</div>

			<div className="grid grid-cols-3 gap-2">
				<div>
					<FieldLabel
						htmlFor={`${fid}-qty`}
						messageId={`${fid}-qty-msg`}
						error={le.quantity}
						className={LABEL}
					>
						Qty
					</FieldLabel>
					<input
						id={`${fid}-qty`}
						aria-invalid={!!le.quantity}
						aria-describedby={describedBy(
							`${fid}-qty-msg`,
							le.quantity
						)}
						className={`${INPUT} text-right tabular-nums ${le.quantity ? FIELD_INVALID : ""}`}
						inputMode="decimal"
						value={draft.quantity}
						onChange={(e) =>
							onChange({
								quantity: e.target.value.replace(
									/[^0-9.]/g,
									""
								),
							})
						}
					/>
				</div>
				<div>
					<FieldLabel
						htmlFor={`${fid}-price`}
						messageId={`${fid}-price-msg`}
						error={le.unit_price}
						className={LABEL}
					>
						Unit price
					</FieldLabel>
					<input
						id={`${fid}-price`}
						aria-invalid={!!le.unit_price}
						aria-describedby={describedBy(
							`${fid}-price-msg`,
							le.unit_price
						)}
						className={`${INPUT} text-right tabular-nums ${le.unit_price ? FIELD_INVALID : ""}`}
						inputMode="decimal"
						value={
							priceFocused
								? draft.unit_price
								: formatCurrency(
										Number(
											draft.unit_price
										) || 0
									)
						}
						onChange={(e) =>
							onChange({
								unit_price: e.target.value.replace(
									/[^0-9.]/g,
									""
								),
							})
						}
						onFocus={() => setPriceFocused(true)}
						onBlur={() => setPriceFocused(false)}
					/>
				</div>
				<div>
					<label className={LABEL}>Line total</label>
					<p className="flex h-[34px] items-center justify-end px-2.5 text-sm tabular-nums text-text-secondary">
						{formatCurrency(lineTotal)}
					</p>
				</div>
			</div>

			<div className="grid grid-cols-2 gap-2">
				<div>
					<FieldLabel
						htmlFor={`${fid}-disposition`}
						messageId={`${fid}-disposition-msg`}
						error={le.disposition}
						className={LABEL}
					>
						Disposition
					</FieldLabel>
					<Dropdown
						id={`${fid}-disposition`}
						error={!!le.disposition}
						aria-describedby={describedBy(
							`${fid}-disposition-msg`,
							le.disposition
						)}
						value={draft.disposition ?? ""}
						onChange={(v) => {
							const disposition = (v ||
								null) as PurchaseLineDisposition | null;
							onChange({
								disposition,
								disposition_vehicle_id:
									disposition === "receive"
										? draft.disposition_vehicle_id
										: null,
								job_id:
									disposition === "non_stock"
										? draft.job_id
										: null,
								job_visit_id:
									disposition === "non_stock"
										? draft.job_visit_id
										: null,
							});
						}}
						entries={
							<>
								<option value="">Not set</option>
								<option value="non_stock">Job-costed</option>
								<option value="receive">Receive into stock</option>
							</>
						}
					/>
				</div>

				{draft.disposition === "receive" && (
					<div>
						<label className={LABEL}>Destination</label>
						<Dropdown
							value={draft.disposition_vehicle_id ?? ""}
							onChange={(v) => onChange({
									disposition_vehicle_id:
										v ||
										null,
								})}
							entries={
								<>
									<option value="">Warehouse</option>
									{vehicles.map((v) => (
										<option key={v.id} value={v.id}>
											{v.name}
										</option>
									))}
								</>
							}
						/>
					</div>
				)}

				{draft.disposition === "non_stock" && (
					<div>
						<FieldLabel
							error={le.job_id}
							messageId={`${fid}-job-msg`}
							className={LABEL}
						>
							Job
						</FieldLabel>
						<FilterableSelect
							ariaLabel="Job"
							error={!!le.job_id}
							placeholder="Search jobs…"
							value={selectedJobLabel ?? jobQuery}
							options={jobOptions}
							preFiltered
							onChange={(text) => {
								setJobQuery(text);
								if (draft.job_id)
									onChange({
										job_id: null,
										job_visit_id: null,
									});
							}}
							onSelect={(opt) => {
								setJobQuery("");
								onChange({
									job_id: opt.id,
									job_visit_id: null,
								});
							}}
						/>
					</div>
				)}
			</div>

			{draft.disposition === "non_stock" &&
				draft.job_id &&
				(visits?.length ?? 0) > 0 && (
					<div>
						<label className={LABEL}>Visit</label>
						<Dropdown
							value={draft.job_visit_id ?? ""}
							onChange={(v) => onChange({
									job_visit_id:
										v ||
										null,
								})}
							entries={
								<>
									<option value="">No specific visit</option>
									{visits!.map((v) => (
										<option key={v.id} value={v.id}>
											{v.name ??
												formatDateTime(
													v.scheduled_start_at
												)}
										</option>
									))}
								</>
							}
						/>
					</div>
				)}
		</div>
	);
}

/** Maps an existing purchase's lines back onto the form's draft shape, resolving
 *  each line's job/visit through the allocation it points at. */
function seedLinesFromPurchase(purchase: Purchase): PurchaseLineDraft[] {
	const allocById = new Map(purchase.allocations.map((a) => [a.id, a]));
	return purchase.lines.map((l) => {
		const alloc = l.allocation_id ? allocById.get(l.allocation_id) : undefined;
		return {
			key: l.id,
			description: l.description,
			quantity: l.quantity,
			unit_price: l.unit_price,
			inventory_item_id: l.inventory_item_id,
			catalogItem: l.inventory_item
				? {
						id: l.inventory_item.id,
						name: l.inventory_item.name,
						sku: l.inventory_item.sku,
						unit: l.inventory_item.unit,
						cost: null,
						provisional: false,
					}
				: null,
			disposition: l.disposition,
			disposition_vehicle_id: l.disposition_vehicle_id,
			job_id: alloc?.job_id ?? null,
			job_visit_id: alloc?.job_visit_id ?? null,
		};
	});
}

const lineErrors = (errors: FieldErrors, i: number): LineErrors => ({
	description: errors[`lines.${i}.description`],
	quantity: errors[`lines.${i}.quantity`],
	unit_price: errors[`lines.${i}.unit_price`],
	disposition: errors[`lines.${i}.disposition`],
	job_id: errors[`lines.${i}.job_id`],
});

interface EditPurchaseProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	purchase: Purchase | null;
}

export default function EditPurchaseModal({
	isModalOpen,
	setIsModalOpen,
	purchase,
}: EditPurchaseProps) {
	const [vendorName, setVendorName] = useState("");
	const [supplier, setSupplier] = useState<SupplierCapture>({});
	const [supplierQuery, setSupplierQuery] = useState("");
	const [purchasedAt, setPurchasedAt] = useState("");
	const [taxGroupId, setTaxGroupId] = useState<string | null>(null);
	const [lines, setLines] = useState<PurchaseLineDraft[]>(() => [blankLine()]);
	const [saveError, setSaveError] = useState<string | null>(null);
	const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);

	const [isLoading, setIsLoading] = useState(false);

	const CREATE = usePermission("manage_inventory");

	useEffect(() => {
		if (!isModalOpen || !purchase) return;
		setVendorName(purchase.vendor_name ?? "");
		setSupplier({ supplier_id: purchase.supplier_id ?? undefined });
		setSupplierQuery(purchase.supplier?.name ?? purchase.vendor_name ?? "");
		setPurchasedAt(purchase.purchased_at ? purchase.purchased_at.slice(0, 10) : "");
		setTaxGroupId(purchase.tax_group_id);
		setLines(seedLinesFromPurchase(purchase));
		resetErrors();
		setSaveError(null);
	}, [isModalOpen, purchase?.id]);

	const { data: vehiclesData } = useVehiclesQuery();
	const vehicles = useMemo(() => vehiclesData ?? [], [vehiclesData]);

	// Suggests known supplier names on the free-text vendor field too — separate
	// from supplier_id below, which is what actually links the record.
	const { data: suppliersData } = useSuppliers();
	const vendorOptions = useMemo<FilterableOption[]>(
		() =>
			(suppliersData ?? []).map((s) => ({
				id: s.id,
				label: s.name,
				sublabel: s.account_number ?? undefined,
			})),
		[suppliersData]
	);

	const supplierExactMatch = useMemo(() => {
		const key = normalizeSupplierName(supplierQuery);
		if (!key) return undefined;
		return suppliersData?.find((s) => normalizeSupplierName(s.name) === key);
	}, [suppliersData, supplierQuery]);
	// "+ Create supplier …" is prepended whenever the typed name has no exact match —
	// picking it opens SupplierFormModal pre-filled, rather than silently claiming
	// (like SupplierPicker does elsewhere) that a name alone will create one on save.
	const supplierOptions = useMemo<FilterableOption[]>(() => {
		const q = supplierQuery.trim().toLowerCase();
		const base = (suppliersData ?? [])
			.filter((s) => !q || s.name.toLowerCase().includes(q))
			.map((s) => ({
				id: s.id,
				label: s.name,
				sublabel: s.account_number ?? undefined,
			}));
		if (supplierQuery.trim() && !supplierExactMatch && CREATE) {
			return [
				{
					id: CREATE_SUPPLIER_OPTION_ID,
					label: `+ Create supplier "${supplierQuery.trim()}"`,
				},
				...base,
			];
		}
		return base;
	}, [suppliersData, supplierQuery, supplierExactMatch]);

	const handleSupplierQueryChange = (text: string) => {
		setSupplierQuery(text);
		const key = normalizeSupplierName(text);
		const exact = key
			? suppliersData?.find((s) => normalizeSupplierName(s.name) === key)
			: undefined;
		setSupplier(exact ? { supplier_id: exact.id } : {});
	};

	const handleSupplierSelect = (opt: FilterableOption) => {
		if (opt.id === CREATE_SUPPLIER_OPTION_ID) {
			setIsSupplierModalOpen(true);
			return;
		}
		setSupplierQuery(opt.label);
		setSupplier({ supplier_id: opt.id });
	};

	const supplierDisplayValue = supplier.supplier_id
		? (suppliersData?.find((s) => s.id === supplier.supplier_id)?.name ?? supplierQuery)
		: supplierQuery;

	const { data: taxGroups = [] } = useTaxGroups();
	const taxGroup = taxGroups.find((g) => g.id === taxGroupId) ?? null;

	const subtotal = useMemo(
		() =>
			lines.reduce(
				(n, l) =>
					n + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0),
				0
			),
		[lines]
	);
	// Rounded to cents
	const taxAmount = Math.round(subtotal * (taxGroup?.combined_rate ?? 0) * 100) / 100;

	const addLine = () => setLines((prev) => [...prev, blankLine()]);
	const removeLine = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));
	const updateLine = (key: string, patch: Partial<PurchaseLineDraft>) =>
		setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

	const updatePurchase = useUpdatePurchaseMutation();
	const replacePurchaseLines = useReplacePurchaseLinesMutation();

	const buildInputs = () => {
		const jobIds = [
			...new Set(
				lines.map((l) => l.job_id).filter((id): id is string => id != null)
			),
		];
		const allocations = jobIds.map((job_id) => ({
			job_id,
			job_visit_id:
				lines.find((l) => l.job_id === job_id && l.job_visit_id)
					?.job_visit_id ?? null,
		}));

		const updateInput: UpdatePurchaseInput = {
			vendor_name: vendorName,
			supplier_id: supplier.supplier_id ?? "",
			purchased_at: purchasedAt || undefined,
			tax_group_id: taxGroupId,
			tax_amount: taxAmount,
			allocations,
		};
		const linesInput: ReplacePurchaseLinesInput = {
			lines: lines.map((l) => ({
				description: l.description,
				quantity: Number(l.quantity),
				unit_price: Number(l.unit_price),
				inventory_item_id: l.inventory_item_id,
				disposition: l.disposition,
				disposition_vehicle_id: l.disposition_vehicle_id,
				job_id: l.job_id,
			})),
		};
		return { updateInput, linesInput };
	};

	const fieldErrors = useMemo((): FieldErrors => {
		const { updateInput, linesInput } = buildInputs();
		const headerParsed = updatePurchaseSchema.safeParse(updateInput);
		const linesParsed = replaceLinesSchema.safeParse(linesInput);
		return {
			...(linesParsed.success ? {} : zodFieldErrors(linesParsed.error)),
			...(headerParsed.success ? {} : zodFieldErrors(headerParsed.error)),
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [vendorName, supplier, purchasedAt, taxGroupId, taxAmount, lines]);
	const { shown: errors, attempt, reset: resetErrors } = useRevealedErrors(fieldErrors);

	const invokeUpdate = async () => {
		if (isLoading || !purchase) return;
		if (!attempt()) return;
		const { updateInput, linesInput } = buildInputs();

		setSaveError(null);
		setIsLoading(true);
		try {
			await updatePurchase.mutateAsync({ id: purchase.id, data: updateInput });
		} catch (error) {
			setSaveError(errorMessage(error, "Failed to save purchase details"));
			setIsLoading(false);
			return;
		}
		try {
			await replacePurchaseLines.mutateAsync({
				id: purchase.id,
				data: linesInput,
			});
		} catch (error) {
			const reason = errorMessage(error, "");
			setSaveError(
				`Header details were saved. Line items failed to save${reason ? `: ${reason}` : ""} — try again.`
			);
			setIsLoading(false);
			return;
		}
		setIsLoading(false);
		setIsModalOpen(false);
	};

	const formContent = useMemo(
		() => (
			<div className="space-y-4">
				<div className="grid grid-cols-2 gap-3">
					<div className="min-w-0">
						<FieldLabel
							error={errors.vendor_name}
							required
							className={LABEL}
						>
							Vendor name
						</FieldLabel>
						<FilterableSelect
							ariaLabel="Vendor name"
							error={!!errors.vendor_name}
							placeholder="Vendor name"
							value={vendorName}
							onChange={setVendorName}
							options={vendorOptions}
							onSelect={(opt) => setVendorName(opt.label)}
						/>
					</div>
					<div className="min-w-0">
						<FieldLabel
							error={errors.supplier_id}
							required
							className={LABEL}
						>
							Supplier
						</FieldLabel>
						<FilterableSelect
							ariaLabel="Supplier"
							error={!!errors.supplier_id}
							placeholder="Supplier"
							value={supplierDisplayValue}
							onChange={handleSupplierQueryChange}
							options={supplierOptions}
							onSelect={handleSupplierSelect}
							preFiltered
						/>
					</div>
				</div>

				<div className="grid grid-cols-2 gap-3">
					<div>
						<label className={LABEL}>Purchased</label>
						<input
							type="date"
							className={INPUT}
							value={purchasedAt}
							onChange={(e) =>
								setPurchasedAt(e.target.value)
							}
						/>
					</div>
					<div>
						<label className={LABEL}>Tax</label>
						<Dropdown
							value={taxGroupId ?? ""}
							onChange={(v) => setTaxGroupId(
									v || null
								)}
							entries={
								<>
									<option value="">No tax</option>
									{taxGroups.map((g) => (
										<option key={g.id} value={g.id}>
											{g.name} (
											{(
												g.combined_rate *
												100
											).toFixed(2)}
											%)
										</option>
									))}
								</>
							}
						/>
					</div>
				</div>

				<div>
					<div className="mb-2 flex items-center justify-between gap-3">
						<div className="flex min-w-0 items-center gap-3">
							<span className="shrink-0 text-sm font-semibold text-text-primary">
								Lines
							</span>
							<FieldError>
								{lines.length === 0
									? errors.lines
									: undefined}
							</FieldError>
						</div>
						<button
							type="button"
							onClick={addLine}
							aria-invalid={
								lines.length === 0 && !!errors.lines
							}
							className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-text-secondary hover:bg-surface"
						>
							<Plus size={13} /> Add line
						</button>
					</div>
					<div className="space-y-2">
						{lines.map((l, i) => (
							<PurchaseLineRow
								key={l.key}
								draft={l}
								errors={lineErrors(errors, i)}
								vehicles={vehicles}
								onChange={(patch) =>
									updateLine(l.key, patch)
								}
								onRemove={() => removeLine(l.key)}
							/>
						))}
						{lines.length === 0 && (
							<p className="text-sm text-text-muted">
								No lines yet — add at least one.
							</p>
						)}
					</div>
				</div>

				<div className="flex justify-end">
					<div className="w-64 space-y-1 text-sm">
						<div className="flex justify-between">
							<span className="text-text-muted">
								Subtotal
							</span>
							<span className="tabular-nums text-text-secondary">
								{formatCurrency(subtotal)}
							</span>
						</div>
						<div className="flex justify-between">
							<span className="text-text-muted">
								Tax
								{taxGroup
									? ` (${taxGroup.name})`
									: ""}
							</span>
							<span className="tabular-nums text-text-secondary">
								{formatCurrency(taxAmount)}
							</span>
						</div>
						<div className="flex justify-between border-t border-border-subtle pt-1 font-semibold text-text-primary">
							<span>Total</span>
							<span className="tabular-nums">
								{formatCurrency(
									subtotal + taxAmount
								)}
							</span>
						</div>
					</div>
				</div>

				<FormErrorBanner message={saveError} />
			</div>
		),
		[
			vendorName,
			vendorOptions,
			supplierDisplayValue,
			supplierOptions,
			handleSupplierQueryChange,
			purchasedAt,
			lines,
			vehicles,
			taxGroupId,
			taxGroups,
			taxGroup,
			taxAmount,
			subtotal,
			errors,
			saveError,
		]
	);

	return (
		<>
			<FormWizardContainer
				title="Edit Purchase Order"
				steps={[]}
				currentStep={1}
				visitedSteps={new Set([1])}
				isLoading={isLoading}
				isOpen={isModalOpen && !isSupplierModalOpen}
				onClose={() => setIsModalOpen(false)}
				onSubmit={invokeUpdate}
				submitLabel="Save Changes"
			>
				{formContent}
			</FormWizardContainer>
			<SupplierFormModal
				isOpen={isSupplierModalOpen}
				onClose={() => setIsSupplierModalOpen(false)}
				editing={null}
				initialName={supplierQuery}
				onSaved={(saved) => {
					setSupplierQuery(saved.name);
					setSupplier({ supplier_id: saved.id });
					setIsSupplierModalOpen(false);
				}}
			/>
		</>
	);
}
