import { useState, useEffect, useMemo, useCallback, useRef, useId } from "react";
import type { ZodError } from "zod";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import {
	zodFieldErrors,
	focusFirstInvalid,
	NO_FIELD_ERRORS,
	type FieldErrors,
} from "../ui/forms/formErrors";
import { lineItemErrors } from "../ui/forms/lineItemErrors";
import { INPUT, LABEL, TEXTAREA } from "../ui/forms/fieldStyles";
import { useStepValidation } from "../../hooks/forms/useStepValidation";
import {
	CreateJobSchema,
	type CreateJobInput,
	type CreateJobLineItemInput,
	JobStatusColors,
} from "../../types/jobs";
import {
	type LineItemType,
	type BaseLineItem,
	type Priority,
} from "../../types/common";
import { useSelectedClient, useClientFilterSearch, useClientNames } from "../../hooks/useClients";
import ClientPicker from "../clients/ClientPicker";
import { useTaxGroups } from "../../hooks/useTaxGroups";
import { rateToPercentInput } from "../../lib/formatTax";
import { formatCurrency, errorMessage } from "../../util/util";
import { useJobSearchQuery } from "../../hooks/useJobs";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { getJobById } from "../../api/jobs";
import { useToast } from "../ui/useToast";
import { useAllInventoryQuery } from "../../hooks/useInventory";
import {
	useDraftsByTypeQuery,
	useCreateDraftMutation,
	useUpdateDraftMutation,
	useDeleteDraftMutation,
} from "../../hooks/forms/useDrafts";
import { getDraft } from "../../api/drafts";
import type { DraftSummary, SourceType } from "../../types/drafts";
import type { GeocodeResult } from "../../types/location";
import AddressForm from "../ui/AddressForm";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import LineItemsSection from "../ui/forms/LineItemsSection";
import { useAutoTaxMode } from "../../hooks/useAutoTaxMode";
import { jobRounding } from "../../lib/taxRounding";
import { editorAutoTax, flatRateHandler } from "../../lib/taxEditorMode";
import FinancialSummary from "../ui/forms/FinancialSummary";
import {
	TemplateSearch,
	type TemplateSearchResult,
} from "../ui/forms/TemplateSearch";
import { useStepWizard } from "../../hooks/forms/useStepWizard";
import { useLineItems } from "../../hooks/forms/useLineItems";
import { useLineItemsForCalc } from "../../hooks/forms/useLineItemsForCalc";
import { useFinancialCalculations } from "../../hooks/forms/useFinancialCalculations";
import { PrioritySelect } from "../ui/forms/PrioritySelect";

type Step = 1 | 2 | 3;

interface CreateJobProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	createJob: (input: CreateJobInput) => Promise<string>;
}

const STEPS = [
	{ id: 1 as Step, label: "Basics" },
	{ id: 2 as Step, label: "Line Items" },
	{ id: 3 as Step, label: "Finalize" },
];

// Step 3 (Finalize) has no required inputs of its own.
const VALIDATED_STEPS = [1, 2] as const satisfies readonly Step[];

const CreateJob = ({ isModalOpen, setIsModalOpen, createJob }: CreateJobProps) => {
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [clientId, setClientId] = useState("");
	const [priority, setPriority] = useState<Priority>("Medium");
	const [geoData, setGeoData] = useState<GeocodeResult>();
	const [isLoading, setIsLoading] = useState(false);
	const [errors, setErrors] = useState<ZodError | null>(null);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const fid = useId();

	const [sourceMode, setSourceMode] = useState<SourceType | null>(null);
	const [sourceClientFilter, setSourceClientFilter] = useState("");

	const [currentDraftId, setCurrentDraftId] = useState<string | null>(null);
	const [isDirty, setIsDirty] = useState(false);

	const toast = useToast();
	const copyLoadingRef = useRef(false);
	const [sourceSearch, setSourceSearch] = useState("");
	const debouncedSourceSearch = useDebouncedValue(sourceSearch);
	// Start-from-existing is a server search (first 20), not every job in the org.
	const { data: sourceJobs } = useJobSearchQuery(debouncedSourceSearch, {
		enabled: sourceMode === "existing",
		clientId: sourceClientFilter || undefined,
	});
	const { data: inventoryItems = [] } = useAllInventoryQuery();
	const { data: drafts = [] } = useDraftsByTypeQuery("job");
	const createDraftMutation = useCreateDraftMutation();
	const updateDraftMutation = useUpdateDraftMutation();
	const deleteDraftMutation = useDeleteDraftMutation();

	const isSourceSearchOpen = sourceMode !== null;

	const {
		activeLineItems,
		addLineItem,
		removeLineItem,
		updateLineItem,
		seedLineItems,
		subtotal,
		resetLineItems,
		dirtyLineItemFields,
		undoLineItemField,
		clearLineItemField,
		setLineItemInventoryItem,
		setLineItemTaxGroup,
		setAllLineItemsTaxGroup,
	} = useLineItems({ minItems: 0, mode: "create" });

	const { data: taxGroups = [] } = useTaxGroups();
	const autoModeLoaded = useAutoTaxMode();
	const autoMode = autoModeLoaded === true;

	const selectedClient = useSelectedClient(clientId, isModalOpen);
	const clientExempt = selectedClient?.is_tax_exempt ?? false;
	const clientTaxGroupId = selectedClient?.tax_group_id ?? null;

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
		total,
		reset: resetFinancials,
		setOriginals: setFinancialOriginals,
		isTaxDirty,
		isDiscountDirty,
		undoTax,
		undoDiscount,
		groupsSummary,
		totalTax,
		resolvedTaxRate,
		resolvedTaxAmount,
		resolvedTotal,
	} = useFinancialCalculations(subtotal, {
		taxGroups,
		lineItemsForCalc,
		clientExempt,
		initialDiscountType: "amount",
		initialDiscountValue: 0,
		rounding: jobRounding(autoModeLoaded, null, true),
	});

	const {
		currentStep,
		visitedSteps,
		goNext,
		goBack,
		goToStep,
		reset: resetWizard,
	} = useStepWizard<Step>({ totalSteps: 3 as Step, initialStep: 1 as Step });

	const step1Errors = useMemo((): FieldErrors => {
		const out: FieldErrors = {};
		if (!name.trim()) out.name = "Required";
		if (!clientId.trim()) out.client_id = "Required";
		if (!priority) out.priority = "Required";
		if (!description.trim()) out.description = "Required";
		if (!geoData?.address) out.address = "Required";
		return out;
	}, [name, clientId, priority, description, geoData]);

	const step2Errors = useMemo(() => lineItemErrors(activeLineItems), [activeLineItems]);

	const errorsForStep = useCallback(
		(step: Step): FieldErrors =>
			step === 1 ? step1Errors : step === 2 ? step2Errors : NO_FIELD_ERRORS,
		[step1Errors, step2Errors]
	);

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
	});
	const fe = useMemo(() => ({ ...zodFieldErrors(errors), ...shownErrors }), [errors, shownErrors]);

	const resetForm = useCallback(() => {
		resetWizard();
		setName("");
		setDescription("");
		setClientId("");
		setPriority("Medium");
		setGeoData(undefined);
		resetLineItems();
		resetFinancials();
		setErrors(null);
		resetValidation();
		setSubmitError(null);
		setSourceMode(null);
		setSourceClientFilter("");
		setCurrentDraftId(null);
		setIsDirty(false);
	}, [resetWizard, resetLineItems, resetFinancials, resetValidation]);

	useEffect(() => {
		if (!isModalOpen) {
			resetForm();
			setIsLoading(false);
		}
	}, [isModalOpen, resetForm]);

	const markDirty = useCallback(() => setIsDirty(true), []);
	const dirtyAddLineItem = useCallback(() => {
		addLineItem();
		markDirty();
	}, [addLineItem, markDirty]);
	const dirtyRemoveLineItem = useCallback(
		(id: string) => {
			removeLineItem(id);
			markDirty();
		},
		[removeLineItem, markDirty]
	);
	const dirtyUpdateLineItem = useCallback(
		(id: string, field: keyof BaseLineItem, value: string | number) => {
			updateLineItem(id, field, value);
			markDirty();
		},
		[updateLineItem, markDirty]
	);

	const handleChangeAddress = (result: GeocodeResult) => {
		setGeoData({ address: result.address, coords: result.coords });
		markDirty();
	};
	const handleClearAddress = () => setGeoData(undefined);

	const handleSelectTemplate = useCallback(
		async (jobId: string) => {
			if (copyLoadingRef.current) return;
			copyLoadingRef.current = true;
			// The list rows are slim; description, coordinates and line items come from the job.
			let source;
			try {
				source = await getJobById(jobId);
			} catch (err) {
				toast.error(err instanceof Error ? err.message : "Failed to load that job");
				return;
			} finally {
				copyLoadingRef.current = false;
			}

			setName(source.name);
			setDescription(source.description);
			setClientId(source.client_id ?? "");
			setPriority(source.priority as Priority);
			const lat = source.coords?.lat;
			const lon = source.coords?.lon;
			if (
				source.address &&
				Number.isFinite(lat) &&
				Number.isFinite(lon) &&
				(lat !== 0 || lon !== 0)
			) {
				setGeoData({ address: source.address, coords: { lat, lon } });
			}

			if (source.line_items?.length) {
				seedLineItems(
					source.line_items.map((li) => ({
						name: li.name,
						description: li.description ?? "",
						quantity: Number(li.quantity),
						unit_price: Number(li.unit_price),
						item_type: (li.item_type ?? "") as
							| LineItemType
							| "",
						taxable: li.taxable ?? true,
						tax_group_id: li.tax_group_id ?? null,
						inventory_item_id: li.inventory_item_id ?? null,
					}))
				);
			} else {
				resetLineItems();
			}

			setFinancialOriginals(
				rateToPercentInput(source.tax_rate),
				source.discount_type ?? "amount",
				source.discount_value ?? 0
			);

			setCurrentDraftId(null);
			setIsDirty(true); // pre-filled — allow saving as draft
			setSourceMode(null);
			goToStep(1 as Step);
		},
		[toast, seedLineItems, resetLineItems, setFinancialOriginals, goToStep]
	);

	const handleSelectDraft = useCallback(
		async (draftId: string) => {
			try {
				const draft = await getDraft(draftId);
				const p = draft.payload as Partial<CreateJobInput>;

				setName(p.name || "");
				setDescription(p.description || "");
				setClientId(p.client_id || "");
				setPriority((p.priority as Priority) || "Medium");
				if (p.address) {
					setGeoData({
						address: p.address,
						coords: p.coords || { lat: 0, lon: 0 },
					});
				}
				if (p.line_items?.length) {
					seedLineItems(
						p.line_items.map((li) => ({
							name: li.name,
							description: li.description ?? "",
							quantity: Number(li.quantity),
							unit_price: Number(li.unit_price),
							item_type: (li.item_type ?? "") as
								| LineItemType
								| "",
							taxable: li.taxable ?? true,
							tax_group_id: li.tax_group_id ?? null,
							inventory_item_id: li.inventory_item_id ?? null,
						}))
					);
				}
				if (p.tax_rate != null) {
					setFinancialOriginals(
						rateToPercentInput(p.tax_rate),
						p.discount_type ?? "amount",
						p.discount_value ?? 0
					);
				}

				setCurrentDraftId(draft.id);
				setIsDirty(false);
				setSourceMode(null);
				goToStep(1 as Step);
			} catch (err) {
				console.error("Failed to load draft:", err);
			}
		},
		[seedLineItems, setFinancialOriginals, goToStep]
	);

	const handleSaveDraft = useCallback(async () => {
		const payload: Record<string, unknown> = {
			name,
			description,
			client_id: clientId,
			priority,
			address: geoData?.address,
			coords: geoData?.coords,
			line_items: activeLineItems.map((item) => ({
				name: item.name,
				description: item.description,
				quantity: item.quantity,
				unit_price: item.unit_price,
				item_type: item.item_type,
				total: item.total,
				taxable: item.taxable ?? true,
				tax_group_id: item.tax_group_id ?? null,
				inventory_item_id: item.inventory_item_id ?? null,
			})),
			tax_rate: resolvedTaxRate / 100,
			tax_amount: resolvedTaxAmount,
			discount_type: discountType,
			discount_value: discountValue,
			discount_amount: discountAmount,
			estimated_total: resolvedTotal,
		};
		try {
			if (currentDraftId) {
				await updateDraftMutation.mutateAsync({
					id: currentDraftId,
					input: { payload },
				});
			} else {
				const draft = await createDraftMutation.mutateAsync({
					form_type: "job",
					payload,
					entity_context_id: null,
				});
				setCurrentDraftId(draft.id);
			}
			setIsDirty(false);
		} catch (err) {
			console.error("Failed to save draft:", err);
		}
	}, [
		name,
		description,
		clientId,
		priority,
		geoData,
		activeLineItems,
		discountType,
		discountValue,
		discountAmount,
		resolvedTaxRate,
		resolvedTaxAmount,
		resolvedTotal,
		currentDraftId,
		createDraftMutation,
		updateDraftMutation,
	]);

	const handleDeleteDraft = useCallback(
		async (draftId: string) => {
			try {
				await deleteDraftMutation.mutateAsync(draftId);
				if (draftId === currentDraftId) {
					setCurrentDraftId(null);
					setIsDirty(false);
				}
			} catch (err) {
				console.error("Failed to delete draft:", err);
			}
		},
		[currentDraftId, deleteDraftMutation]
	);

	const templateResults = useMemo((): TemplateSearchResult[] => {
		return (sourceJobs?.rows ?? [])
			.filter((j) => j.status !== "Cancelled")
			.map((j) => ({
				id: j.id,
				title: j.name,
				subtitle: j.job_number,
				detail: j.address || undefined,
				badge: j.status,
				badgeColor: JobStatusColors[
					j.status as keyof typeof JobStatusColors
				],
				value:
					j.estimated_total != null
						? formatCurrency(Number(j.estimated_total))
						: undefined,
				createdAt: new Date(j.created_at).toISOString(),
				clientId: j.client_id,
				clientName: j.client?.name,
			}));
	}, [sourceJobs]);

	const { clients: templateClients, onClientQueryChange } = useClientFilterSearch(
		sourceMode !== null,
	);
	const draftClientNames = useClientNames(
		drafts.map((d) => d.client_id),
		sourceMode === "draft",
	);

	const draftResults = useMemo((): TemplateSearchResult[] => {
		return drafts.map((d: DraftSummary) => ({
			id: d.id,
			title: d.label || "Untitled Draft",
			subtitle: (() => {
				const diff = Date.now() - new Date(d.updated_at).getTime();
				const mins = Math.floor(diff / 60000);
				const hrs = Math.floor(diff / 3600000);
				const days = Math.floor(diff / 86400000);
				if (mins < 1) return "Updated just now";
				if (mins < 60) return `Updated ${mins}m ago`;
				if (hrs < 24) return `Updated ${hrs}h ago`;
				if (days < 7) return `Updated ${days}d ago`;
				return `Updated ${new Date(d.updated_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
			})(),
			value:
				d.total != null && d.total !== 0
					? formatCurrency(Number(d.total))
					: undefined,
			createdAt: d.created_at,
			isDeletable: true,
			clientId: d.client_id ?? undefined,
			clientName: d.client_id ? draftClientNames[d.client_id] : undefined,
		}));
	}, [drafts, draftClientNames]);

	const invokeCreate = async () => {
		if (isLoading) return;

		const preparedLineItems: CreateJobLineItemInput[] = activeLineItems
			.filter((li) => li.name.trim() !== "" && li.quantity > 0)
			.map((item) => ({
				name: item.name,
				description: item.description || undefined,
				quantity: Number(item.quantity),
				unit_price: Number(item.unit_price),
				total: item.total,
				item_type: (item.item_type || undefined) as
					| LineItemType
					| undefined,
				taxable: item.taxable ?? true,
				tax_group_id: item.tax_group_id ?? null,
				inventory_item_id: item.inventory_item_id ?? null,
			}));

		const newJob: CreateJobInput = {
			name: name.trim(),
			client_id: clientId.trim(),
			address: geoData?.address || "",
			coords: geoData?.coords,
			description: description.trim(),
			priority: priority as Priority,
			subtotal,
			tax_rate: resolvedTaxRate / 100,
			tax_amount: resolvedTaxAmount,
			discount_type: discountType,
			discount_value: discountValue,
			discount_amount: discountAmount,
			estimated_total: resolvedTotal,
			line_items: preparedLineItems.length ? preparedLineItems : undefined,
		};

		const parseResult = CreateJobSchema.safeParse(newJob);
		if (!parseResult.success) {
			setErrors(parseResult.error);
			const errorPaths = parseResult.error.issues.map((i) => i.path[0]);
			if (
				errorPaths.some((p) =>
					[
						"name",
						"client_id",
						"description",
						"address",
						"coords",
						"priority",
					].includes(String(p))
				)
			) {
				goToStep(1 as Step);
			} else if (errorPaths.includes("line_items")) {
				goToStep(2 as Step);
			}
			focusFirstInvalid();
			return;
		}

		setErrors(null);
		setSubmitError(null);
		setIsLoading(true);
		try {
			await createJob(newJob);
			if (currentDraftId) {
				await deleteDraftMutation
					.mutateAsync(currentDraftId)
					.catch(() => {});
			}
			setIsModalOpen(false);
			resetForm();
		} catch (error) {
			console.error("Failed to create job:", error);
			setSubmitError(errorMessage(error, "Couldn't create the job. Try again."));
		} finally {
			setIsLoading(false);
		}
	};

	const stepContent = useMemo(() => {
		if (isSourceSearchOpen) {
			if (sourceMode === "draft") {
				return (
					<TemplateSearch
						heading="Use Draft"
						placeholder="Search drafts by name..."
						results={draftResults}
						clients={templateClients}
						onSelect={handleSelectDraft}
						onClose={() => setSourceMode(null)}
						onDelete={handleDeleteDraft}
						isDeletingId={
							deleteDraftMutation.isPending
								? (deleteDraftMutation.variables as string)
								: null
						}
						clientFilter={sourceClientFilter}
						onClientFilterChange={setSourceClientFilter}
						onClientQueryChange={onClientQueryChange}
					/>
				);
			}
			return (
				<TemplateSearch
					results={templateResults}
					clients={templateClients}
					onSelect={handleSelectTemplate}
					onClose={() => setSourceMode(null)}
					onQueryChange={setSourceSearch}
					clientFilter={sourceClientFilter}
					onClientFilterChange={setSourceClientFilter}
					onClientQueryChange={onClientQueryChange}
				/>
			);
		}

		switch (currentStep) {
			case 1:
				return (
					<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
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
							<input
								id={`${fid}-name`}
								type="text"
								placeholder="Job Name"
								value={name}
								onChange={(e) => {
									setName(e.target.value);
									markDirty();
								}}
								aria-invalid={!!fe.name}
								aria-describedby={describedBy(`${fid}-name-msg`, fe.name)}
								className={`${INPUT} ${fe.name ? FIELD_INVALID : ""}`}
								disabled={isLoading}
							/>
						</div>

						<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
							<div className="min-w-0">
								<FieldLabel error={fe.client_id} required className={LABEL}>
									Client
								</FieldLabel>
								<ClientPicker
									value={clientId}
									onChange={(v) => {
										setClientId(v);
										markDirty();
									}}
									onPick={(client) => {
										if (client.address && Number.isFinite(client.coords?.lat) && Number.isFinite(client.coords?.lon)) {
											setGeoData({ address: client.address, coords: { lat: client.coords.lat, lon: client.coords.lon } });
										}
									}}
									disabled={isLoading}
									error={!!fe.client_id}
								/>
							</div>
							<PrioritySelect
								value={priority}
								onChange={(v) => {
									setPriority(v);
									markDirty();
								}}
								error={fe.priority}
								disabled={isLoading}
							/>
						</div>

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
							<textarea
								id={`${fid}-description`}
								aria-invalid={!!fe.description}
								aria-describedby={describedBy(
									`${fid}-description-msg`,
									fe.description
								)}
								placeholder="Job Description"
								value={description}
								onChange={(e) => {
									setDescription(
										e.target.value
									);
									markDirty();
								}}
								className={`${TEXTAREA} h-14 lg:h-20 xl:h-24 ${fe.description ? FIELD_INVALID : ""}`}
								disabled={isLoading}
							/>
						</div>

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
							<AddressForm
								id={`${fid}-address`}
								error={!!(fe.address ?? fe.coords)}
								aria-describedby={describedBy(`${fid}-address-msg`, fe.address ?? fe.coords)}
								mode={geoData ? "edit" : "create"}
								originalValue={
									geoData?.address || ""
								}
								originalCoords={geoData?.coords}
								dropdownPosition="above"
								handleChange={handleChangeAddress}
								handleClear={handleClearAddress}
							/>
						</div>
					</div>
				);

			case 2:
				return (
					<div className="min-w-0 flex flex-col">
						<LineItemsSection
							errors={fe}
							onLinkInventory={setLineItemInventoryItem}
							lineItems={activeLineItems}
							isLoading={isLoading}
							onAdd={dirtyAddLineItem}
							onRemove={dirtyRemoveLineItem}
							onUpdate={dirtyUpdateLineItem}
							subtotal={subtotal}
							required={false}
							minItems={0}
							dirtyFields={dirtyLineItemFields}
							onUndo={undoLineItemField}
							onClear={clearLineItemField}
							inventoryItems={inventoryItems}
							taxGroups={taxGroups}
							clientExempt={clientExempt}
							onTaxChange={(id, groupId, taxable) => {
								setLineItemTaxGroup(id, groupId, taxable);
								markDirty();
							}}
							autoMode={autoMode}
							onTaxGroupBulkSet={(groupId, taxable) => {
								setAllLineItemsTaxGroup(groupId, taxable);
								markDirty();
							}}
						/>
				</div>
			);

			case 3:
				return (
					<div className="space-y-3 lg:space-y-5 xl:space-y-6 min-w-0">
						<FinancialSummary
							subtotal={subtotal}
							taxRate={taxRate}
							taxAmount={taxAmount}
							discountType={discountType}
							discountValue={discountValue}
							discountAmount={discountAmount}
							total={total}
							isLoading={isLoading}
							mode="create"
							onTaxRateChange={flatRateHandler(autoMode, groupsSummary.length, (v) => {
								setTaxRate(v);
								markDirty();
							})}
							onDiscountTypeChange={(v) => {
								setDiscountType(v);
								markDirty();
							}}
							onDiscountValueChange={(v) => {
								setDiscountValue(v);
								markDirty();
							}}
							totalLabel="Job Total"
							isTaxDirty={isTaxDirty}
							isDiscountDirty={isDiscountDirty}
							onTaxUndo={undoTax}
							onDiscountUndo={undoDiscount}
							groupsSummary={groupsSummary}
							totalTax={totalTax}
							autoTax={editorAutoTax(autoMode, lineItemsForCalc, discountAmount)}
						/>
					</div>
				);

			default:
				return null;
		}
	}, [
		isSourceSearchOpen,
		autoMode,
		sourceMode,
		draftResults,
		templateClients,
		handleSelectDraft,
		handleDeleteDraft,
		sourceClientFilter,
		templateResults,
		handleSelectTemplate,
		currentStep,
		name,
		clientId,
		priority,
		description,
		isLoading,
		onClientQueryChange,
		geoData,
		fe,
		fid,
		activeLineItems,
		lineItemsForCalc,
		subtotal,
		dirtyLineItemFields,
		undoLineItemField,
		clearLineItemField,
		taxRate,
		taxAmount,
		discountType,
		discountValue,
		discountAmount,
		total,
		isTaxDirty,
		isDiscountDirty,
		undoTax,
		undoDiscount,
		inventoryItems,
		taxGroups,
		clientExempt,
		groupsSummary,
		totalTax,
		setLineItemTaxGroup,
		setAllLineItemsTaxGroup,
	]);

	return (
		<FormWizardContainer<Step>
			footerError={submitError}
			title="Create Job"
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
			onSubmit={guardSubmit(invokeCreate)}
			submitLabel="Create Job"
			isSourceSearchOpen={isSourceSearchOpen}
			sourceMode={sourceMode || "existing"}
			onSourceModeChange={(mode) => setSourceMode(mode)}
			draftCount={drafts.length}
			onStartFromExisting={() => setSourceMode("existing")}
			hideStartFromExisting={isSourceSearchOpen}
			fullHeightContent={isSourceSearchOpen}
			onCloseSourceSearch={() => setSourceMode(null)}
			onSaveDraft={handleSaveDraft}
			canSaveDraft={
				isDirty &&
				!!(
					name.trim() ||
					description.trim() ||
					clientId ||
					geoData?.address ||
					activeLineItems.some(
						(i) =>
							i.name.trim() ||
							i.quantity > 0 ||
							i.unit_price > 0
					)
				)
			}
			isSavingDraft={
				createDraftMutation.isPending || updateDraftMutation.isPending
			}
		>
			<div ref={stepBodyRef} className="contents">
				{stepContent}
			</div>
		</FormWizardContainer>
	);
};

export default CreateJob;
