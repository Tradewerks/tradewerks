import { useState, useEffect, useMemo, useCallback, useId } from "react";
import type { ZodError } from "zod";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import {
	zodFieldErrors,
	focusFirstInvalid,
	NO_FIELD_ERRORS,
	type FieldErrors,
} from "../ui/forms/formErrors";
import { lineItemErrors } from "../ui/forms/lineItemErrors";
import { LABEL, TEXTAREA } from "../ui/forms/fieldStyles";
import { useStepValidation } from "../../hooks/forms/useStepValidation";
import {
	UpdateJobSchema,
	type Job,
	type UpdateJobInput,
	type UpdateJobLineItemInput,
} from "../../types/jobs";
import { type EditableLineItem, type Priority } from "../../types/common";
import type { GeocodeResult } from "../../types/location";
import AddressForm from "../ui/AddressForm";
import { useUpdateJobMutation } from "../../hooks/useJobs";
import { useTaxGroups } from "../../hooks/useTaxGroups";
import { rateToPercentInput } from "../../lib/formatTax";
import { formatCurrency, errorMessage } from "../../util/util";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import LineItemsSection from "../ui/forms/LineItemsSection";
import { useAutoTaxMode } from "../../hooks/useAutoTaxMode";
import {
	lineTaxPayload,
	editorAutoTax,
	flatRateHandler,
	docKeptEstimate,
	keptRateOptionLabel,
} from "../../lib/taxEditorMode";
import { useAllInventoryQuery } from "../../hooks/useInventory";
import FinancialSummary from "../ui/forms/FinancialSummary";
import { UndoButton, UndoButtonTop } from "../ui/forms/UndoButton";
import { useStepWizard } from "../../hooks/forms/useStepWizard";
import { useLineItems } from "../../hooks/forms/useLineItems";
import { useLineItemsForCalc } from "../../hooks/forms/useLineItemsForCalc";
import { useFinancialCalculations } from "../../hooks/forms/useFinancialCalculations";
import { jobRounding } from "../../lib/taxRounding";
import { useDirtyTracking } from "../../hooks/forms/useDirtyTracking";
import AddressTaxChoicePanel from "../tax/AddressTaxChoicePanel";
import { useAddressTaxChoice } from "../tax/useAddressTaxChoice";
import { PrioritySelect } from "../ui/forms/PrioritySelect";

type Step = 1 | 2 | 3;

interface EditJobProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	job: Job;
}

const STEPS = [
	{ id: 1 as Step, label: "Basics" },
	{ id: 2 as Step, label: "Line Items" },
	{ id: 3 as Step, label: "Finalize" },
];

// Step 3 (Finalize) has no required inputs of its own.
const VALIDATED_STEPS = [1, 2] as const satisfies readonly Step[];

const EditJob = ({ isModalOpen, setIsModalOpen, job }: EditJobProps) => {
	const updateJob = useUpdateJobMutation();
	const { data: taxGroups = [] } = useTaxGroups();
	const autoModeLoaded = useAutoTaxMode();
	const autoMode = autoModeLoaded === true;
	const keptEstimate = docKeptEstimate(
		job.tax_snapshot,
		job.quote?.tax_snapshot,
		autoModeLoaded
	);
	const kept = keptEstimate != null;
	const keptSnapshot = kept ? (job.tax_snapshot ?? job.quote?.tax_snapshot) : job.tax_snapshot;
	const keptRateLabel = keptEstimate ? keptRateOptionLabel(keptEstimate) : null;
	const clientExempt = job.client?.is_tax_exempt ?? false;
	const clientTaxGroupId = job.client?.tax_group_id ?? null;
	const [geoData, setGeoData] = useState<GeocodeResult>();
	const [isLoading, setIsLoading] = useState(false);
	const [errors, setErrors] = useState<ZodError | null>(null);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const fid = useId();

	type FormFields = {
		name: string;
		description: string;
		priority: Priority;
	};

	const { updateField, undoField, setOriginals, isDirty, getValue } =
		useDirtyTracking<FormFields>({
			name: "",
			description: "",
			priority: "Medium",
		});

	const {
		activeLineItems,
		addLineItem: addLineItemToState,
		removeLineItem: removeLineItemFromState,
		updateLineItem: updateLineItemInState,
		subtotal,
		setLineItems,
		dirtyLineItemFields,
		undoLineItemField,
		clearLineItemField,
		setLineItemInventoryItem,
		setLineItemTaxGroup,
		setAllLineItemsTaxGroup,
		resetLineItems,
	} = useLineItems({
		minItems: 1,
		mode: "edit",
	});

	const { data: inventoryItems = [] } = useAllInventoryQuery();
	const lineItemsForCalc = useLineItemsForCalc(activeLineItems, clientTaxGroupId);

	const {
		taxRate,
		setTaxRate,
		taxAmount,
		discountType,
		setDiscountType,
		discountValue,
		setDiscountValue,
		discountAmount,
		total: estimatedTotal,
		isTaxDirty,
		isDiscountDirty,
		undoTax,
		undoDiscount,
		setOriginals: setFinancialOriginals,
		groupsSummary,
		totalTax,
		resolvedTaxRate,
		resolvedTaxAmount,
		resolvedTotal,
	} = useFinancialCalculations(subtotal, {
		initialTaxRate: rateToPercentInput(job.tax_rate),
		initialDiscountType: job.discount_type || "amount",
		initialDiscountValue: job.discount_value ? Number(job.discount_value) : 0,
		taxGroups,
		lineItemsForCalc,
		clientExempt,
		rounding: jobRounding(autoModeLoaded, job.tax_snapshot, false, kept),
	});

	const addressTax = useAddressTaxChoice({
		docNoun: "job",
		snapshot: keptSnapshot,
		keptEstimate,
		geo: geoData,
		doc: job,
		lines: lineItemsForCalc,
		discountAmount,
		discountType,
		discountValue,
		taxGroups,
		rounding: jobRounding(autoModeLoaded, job.tax_snapshot, false, kept),
	});
	const resetAddressTax = addressTax.reset;

	const step1Errors = useMemo((): FieldErrors => {
		const out: FieldErrors = {};
		if (!getValue("name").trim()) out.name = "Required";
		if (!getValue("description").trim()) out.description = "Required";
		if (!geoData?.address) out.address = "Required";
		return out;
	}, [getValue, geoData]);

	const step2Errors = useMemo(() => lineItemErrors(activeLineItems), [activeLineItems]);

	const errorsForStep = useCallback(
		(step: Step): FieldErrors =>
			step === 1 ? step1Errors : step === 2 ? step2Errors : NO_FIELD_ERRORS,
		[step1Errors, step2Errors]
	);

	const {
		currentStep,
		visitedSteps,
		goNext,
		goBack,
		goToStep,
		reset: resetWizard,
	} = useStepWizard<Step>({
		totalSteps: 3 as Step,
		initialStep: 1 as Step,
	});

	const {
		shownErrors,
		handleNext,
		canGoToStep,
		guardSubmit,
		resetValidation,
		stepBodyRef,
	} = useStepValidation<Step>({
		currentStep,
		visitedSteps,
		steps: VALIDATED_STEPS,
		errorsForStep,
		goNext,
		goToStep,
		freeJumps: true,
	});
	const fe = useMemo(() => ({ ...zodFieldErrors(errors), ...shownErrors }), [errors, shownErrors]);

	useEffect(() => {
		if (isModalOpen && job) {
			resetWizard();
			resetValidation();

			const initialOriginals: FormFields = {
				name: job.name ?? "",
				description: job.description ?? "",
				priority: job.priority as Priority,
			};
			setOriginals(initialOriginals);

			const initialLineItems: EditableLineItem[] =
				job.line_items?.map((item) => ({
					// Server id, so the tax snapshot's per-line reasons key straight onto the line.
					id: item.id ?? crypto.randomUUID(),
					entity_line_item_id: item.id,
					name: item.name,
					description: item.description || "",
					quantity: Number(item.quantity),
					unit_price: Number(item.unit_price),
					item_type: item.item_type || "",
					total: Number(item.total),
					taxable: item.taxable ?? true,
					tax_group_id: item.tax_group_id ?? null,
					inventory_item_id: item.inventory_item_id ?? null,
					isNew: false,
					isDeleted: false,
				})) || [];

			if (initialLineItems.length === 0) {
				initialLineItems.push({
					id: crypto.randomUUID(),
					entity_line_item_id: undefined,
					name: "",
					description: "",
					quantity: 1,
					unit_price: 0,
					item_type: "",
					total: 0,
					isNew: true,
					isDeleted: false,
				});
			}

			// Ids are stable server ids, so clear the previous load's dirty flags first;
			// setLineItems below rebuilds the originals the reset empties.
			resetLineItems();
			setLineItems(initialLineItems);

			if (job.address) {
				setGeoData({
					address: job.address,
					coords: job.coords || undefined,
				} as GeocodeResult);
			} else {
				setGeoData(undefined);
			}

			setErrors(null);
			setSubmitError(null);
			resetAddressTax();

			setFinancialOriginals(
				rateToPercentInput(job.tax_rate),
				job.discount_type ?? "amount",
				job.discount_value ? Number(job.discount_value) : 0
			);
		}
	}, [
		isModalOpen,
		job,
		resetWizard,
		resetLineItems,
		setLineItems,
		setOriginals,
		setFinancialOriginals,
		resetAddressTax, resetValidation,
	]);

	const handleChangeAddress = (result: GeocodeResult) => {
		setGeoData({ address: result.address, coords: result.coords });
		addressTax.onAddressChange();
	};

	const handleClearAddress = () => {
		setGeoData(undefined);
		addressTax.onAddressChange();
	};

	const invokeUpdate = async () => {
		if (isLoading) return;

		const nonEmptyLineItems = activeLineItems.filter((item) => {
			return (
				item.name.trim() ||
				item.description?.trim() ||
				item.quantity !== 1 ||
				item.unit_price !== 0 ||
				item.item_type
			);
		});

		const lineItemUpdates: UpdateJobLineItemInput[] = nonEmptyLineItems.map((item) => {
			const li = item as EditableLineItem;
			const tax = lineTaxPayload(item);
			return {
				id: li.entity_line_item_id,
				name: item.name.trim(),
				description: item.description?.trim() || undefined,
				quantity: Number(item.quantity),
				unit_price: Number(item.unit_price),
				total: Number(item.total),
				item_type: item.item_type || undefined,
				inventory_item_id: item.inventory_item_id ?? undefined,
				...tax,
				tax_group_id: addressTax.lineGroup(tax),
			};
		});

		const updates: UpdateJobInput = {
			name: getValue("name") !== job.name ? getValue("name") : undefined,
			description:
				getValue("description") !== job.description
					? getValue("description")
					: undefined,
			address: geoData?.address !== job.address ? geoData?.address : undefined,
			coords: geoData?.coords !== job.coords ? geoData?.coords : undefined,
			priority: getValue("priority") as Priority,
			subtotal,
			tax_rate: resolvedTaxRate / 100,
			tax_amount: resolvedTaxAmount,
			discount_type: discountType,
			discount_value: discountValue,
			discount_amount: discountAmount,
			estimated_total: resolvedTotal,
			line_items: lineItemUpdates.length > 0 ? lineItemUpdates : undefined,
			address_tax_choice: addressTax.payloadChoice,
		};

		const parseResult = UpdateJobSchema.safeParse(updates);
		if (!parseResult.success) {
			setErrors(parseResult.error);
			const paths = parseResult.error.issues.map((i) => String(i.path[0]));
			if (
				paths.some((p) =>
					["name", "description", "address", "coords", "priority"].includes(p)
				)
			) {
				goToStep(1 as Step);
			} else if (paths.includes("line_items")) {
				goToStep(2 as Step);
			}
			focusFirstInvalid();
			return;
		}

		setErrors(null);
		setSubmitError(null);
		setIsLoading(true);

		try {
			await updateJob.mutateAsync({ id: job.id, updates });
			setIsLoading(false);
			setIsModalOpen(false);
		} catch (error) {
			setIsLoading(false);
			if (addressTax.handleError(error)) return;
			console.error("Failed to update job:", error);
			setSubmitError(errorMessage(error, "Couldn't save the job. Try again."));
		}
	};

	const stepContent = useMemo(() => {
		switch (currentStep) {
			case 1:
				return (
					<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
						{/* Name */}
						<div className="min-w-0">
							<FieldLabel
								htmlFor={`${fid}-name`}
								messageId={`${fid}-name-msg`}
								error={fe.name}
								required
								className={LABEL}
							>
								Job Name
							</FieldLabel>
							<div className="relative">
								<input
									id={`${fid}-name`}
									aria-invalid={!!fe.name}
									aria-describedby={describedBy(
										`${fid}-name-msg`,
										fe.name
									)}
									type="text"
									placeholder="Job Name"
									value={getValue("name")}
									onChange={(e) =>
										updateField(
											"name",
											e.target
												.value
										)
									}
									className={`border border-border px-2.5 py-1.5 lg:py-2 xl:py-2.5 w-full rounded bg-base text-text-primary text-sm lg:text-base focus:border-primary focus:outline-none transition-colors pr-10 min-w-0 ${fe.name ? FIELD_INVALID : ""}`}
									disabled={isLoading}
								/>
								<UndoButton
									show={isDirty("name")}
									onUndo={() =>
										undoField("name")
									}
									disabled={isLoading}
								/>
							</div>
						</div>

						{/* Client and Priority Row */}
						<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
							<div className="min-w-0">
								<label className="block mb-0.5 lg:mb-1 text-xs font-medium text-text-tertiary uppercase tracking-wider">
									Client
								</label>
								<div className="border border-border px-2.5 pt-1.5 pb-1 w-full rounded bg-surface/50 text-text-tertiary text-sm">
									{job.client?.name ||
										"Unknown Client"}
								</div>
								<p className="text-[10px] text-text-muted mt-0.5 leading-tight">
									Client cannot be changed
								</p>
							</div>

							<PrioritySelect
								value={getValue("priority")}
								onChange={(v) => updateField("priority", v)}
								error={fe.priority}
								disabled={isLoading}
								trailing={
									<UndoButton
										show={isDirty("priority")}
										onUndo={() => undoField("priority")}
										position="right-9"
										disabled={isLoading}
									/>
								}
							/>
						</div>

						{/* Description */}
						<div className="min-w-0">
							<FieldLabel
								htmlFor={`${fid}-description`}
								messageId={`${fid}-description-msg`}
								error={fe.description}
								required
								className={LABEL}
							>
								Description
							</FieldLabel>
							<div className="relative">
								<textarea
									id={`${fid}-description`}
									aria-invalid={!!fe.description}
									aria-describedby={describedBy(
										`${fid}-description-msg`,
										fe.description
									)}
									placeholder="Job Description"
									value={getValue(
										"description"
									)}
									onChange={(e) =>
										updateField(
											"description",
											e.target
												.value
										)
									}
									className={`${TEXTAREA} h-14 lg:h-20 xl:h-24 pr-10 ${fe.description ? FIELD_INVALID : ""}`}
									disabled={isLoading}
								/>
								<UndoButtonTop
									show={isDirty(
										"description"
									)}
									onUndo={() =>
										undoField(
											"description"
										)
									}
									disabled={isLoading}
								/>
							</div>
						</div>

						{/* Address */}
						<div
							className="relative min-w-0"
							style={{ zIndex: 50 }}
						>
							<FieldLabel htmlFor={`${fid}-address`} messageId={`${fid}-address-msg`}
								error={fe.address ?? fe.coords}
								required
								className={LABEL}
							>
								Address
							</FieldLabel>
							<div className="relative">
								<AddressForm
									id={`${fid}-address`}
									error={!!(fe.address ?? fe.coords)}
									aria-describedby={describedBy(`${fid}-address-msg`, fe.address ?? fe.coords)}
									mode="edit"
									originalValue={
										job.address || ""
									}
									originalCoords={
										job.coords ||
										geoData?.coords
									}
									dropdownPosition="above"
									handleChange={
										handleChangeAddress
									}
									handleClear={
										handleClearAddress
									}
								/>
							</div>
						</div>
					</div>
				);

			case 2:
				return (
					<div className="min-w-0 flex flex-col">
						<LineItemsSection
							errors={fe}
							inventoryItems={inventoryItems}
							onLinkInventory={setLineItemInventoryItem}
							lineItems={activeLineItems}
							isLoading={isLoading}
							onAdd={addLineItemToState}
							onRemove={removeLineItemFromState}
							onUpdate={updateLineItemInState}
							subtotal={subtotal}
							required={false}
							minItems={1}
							dirtyFields={dirtyLineItemFields}
							onUndo={undoLineItemField}
							onClear={clearLineItemField}
							taxGroups={taxGroups}
							clientExempt={clientExempt}
							onTaxChange={setLineItemTaxGroup}
							autoMode={autoMode}
							keptRateLabel={keptRateLabel}
							onTaxGroupBulkSet={setAllLineItemsTaxGroup}
						/>
					</div>
				);

			case 3:
				return (
					<div className="space-y-3 lg:space-y-5 xl:space-y-6 min-w-0">
						{addressTax.ask && <AddressTaxChoicePanel {...addressTax.panelProps} />}
						<FinancialSummary
							subtotal={subtotal}
							taxRate={taxRate}
							taxAmount={taxAmount}
							discountType={discountType}
							discountValue={discountValue}
							discountAmount={discountAmount}
							total={estimatedTotal}
							isLoading={isLoading}
							onTaxRateChange={flatRateHandler(autoMode, groupsSummary.length, setTaxRate)}
							onDiscountTypeChange={setDiscountType}
							onDiscountValueChange={setDiscountValue}
							totalLabel="Job Total"
							isTaxDirty={isTaxDirty}
							isDiscountDirty={isDiscountDirty}
							onTaxUndo={undoTax}
							onDiscountUndo={undoDiscount}
							groupsSummary={groupsSummary}
							totalTax={totalTax}
							autoTax={editorAutoTax(
								autoMode,
								lineItemsForCalc,
								discountAmount,
								keptSnapshot,
								addressTax.addressChangedForSummary,
								kept,
								keptEstimate?.rounding,
							)}
							keptRate={kept}
							chosenTax={addressTax.summaryChoice}
						/>

						{job.actual_total !== null &&
							job.actual_total !== undefined && (
								<div className="p-3 lg:p-4 bg-surface rounded-lg border border-border">
									<div className="flex items-center justify-between text-sm lg:text-base">
										<span className="text-text-tertiary">
											Actual
											Total:
										</span>
										<span className="text-primary-text font-semibold tabular-nums">
											{formatCurrency(Number(job.actual_total))}
										</span>
									</div>
									<div className="flex items-center justify-between text-sm lg:text-base mt-2 pt-2 border-t border-border">
										<span className="text-text-tertiary">
											Variance:
										</span>
										<span
											className={`font-semibold tabular-nums ${
												Number(
													job.actual_total
												) >
												estimatedTotal
													? "text-error-text"
													: "text-success-text"
											}`}
										>
											{Number(
												job.actual_total
											) >
											estimatedTotal
												? "+"
												: ""}
											{formatCurrency(
												Number(job.actual_total) - estimatedTotal
											)}
										</span>
									</div>
								</div>
							)}
					</div>
				);

			default:
				return null;
		}
	}, [
		currentStep,
		autoMode,
		getValue,
		updateField,
		undoField,
		isDirty,
		isLoading,
		fe,
		fid,
		job,
		geoData,
		activeLineItems,
		addLineItemToState,
		removeLineItemFromState,
		updateLineItemInState,
		subtotal,
		dirtyLineItemFields,
		undoLineItemField,
		clearLineItemField,
		setLineItemTaxGroup,
		setAllLineItemsTaxGroup,
		taxGroups,
		clientExempt,
		lineItemsForCalc,
		taxRate,
		taxAmount,
		discountType,
		discountValue,
		discountAmount,
		estimatedTotal,
		isTaxDirty,
		isDiscountDirty,
		undoTax,
		undoDiscount,
		groupsSummary,
		totalTax,
		addressTax.ask,
		addressTax.panelProps,
		addressTax.addressChangedForSummary,
		addressTax.summaryChoice,
	]);

	return (
		<FormWizardContainer<Step>
			footerError={submitError}
			title="Edit Job"
			steps={STEPS}
			currentStep={currentStep}
			visitedSteps={visitedSteps}
			isLoading={isLoading}
			isOpen={isModalOpen}
			onClose={() => setIsModalOpen(false)}
			canGoToStep={canGoToStep}
			onStepClick={goToStep}
			onNext={handleNext}
			onBack={goBack}
			onSubmit={guardSubmit(invokeUpdate)}
			canSubmit={addressTax.canSubmit}
			submitLabel="Save Changes"
			isEditMode={true}
		>
			<div ref={stepBodyRef} className="contents">
				{stepContent}
			</div>
		</FormWizardContainer>
	);
};

export default EditJob;
