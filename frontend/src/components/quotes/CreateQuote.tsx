import { useState, useEffect, useMemo, useCallback, useRef, useId } from "react";
import { useNavigate } from "react-router-dom";
import {
	CreateQuoteSchema,
	type CreateQuoteInput,
	type CreateQuoteLineItemInput,
} from "../../types/quotes";
import { useSelectedClient, useClientFilterSearch, useClientNames } from "../../hooks/useClients";
import ClientPicker from "../clients/ClientPicker";
import { useQuoteSearchQuery } from "../../hooks/useQuotes";
import { getQuoteById } from "../../api/quotes";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { useToast } from "../ui/useToast";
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
import DatePicker from "../ui/DatePicker";
import { type BaseLineItem, type Priority } from "../../types/common";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import {
	zodFieldErrors,
	focusFirstInvalid,
	NO_FIELD_ERRORS,
	type FieldErrors,
} from "../ui/forms/formErrors";
import { isBlankLineItem, lineItemErrors } from "../ui/forms/lineItemErrors";
import { INPUT, LABEL, TEXTAREA } from "../ui/forms/fieldStyles";
import { useStepValidation } from "../../hooks/forms/useStepValidation";
import { errorMessage } from "../../util/util";
import { rateToPercentInput } from "../../lib/formatTax";
import LineItemsSection from "../ui/forms/LineItemsSection";
import { useAutoTaxMode } from "../../hooks/useAutoTaxMode";
import { defaultGroupForMode, editorAutoTax, flatRateHandler } from "../../lib/taxEditorMode";
import { useAllInventoryQuery } from "../../hooks/useInventory";
import FinancialSummary from "../ui/forms/FinancialSummary";
import {
	TemplateSearch,
	type TemplateSearchResult,
} from "../ui/forms/TemplateSearch";
import { useStepWizard } from "../../hooks/forms/useStepWizard";
import { useLineItems } from "../../hooks/forms/useLineItems";
import { useLineItemsForCalc } from "../../hooks/forms/useLineItemsForCalc";
import { useFinancialCalculations } from "../../hooks/forms/useFinancialCalculations";
import { useTaxGroups, useDefaultTaxGroup } from "../../hooks/useTaxGroups";
import { QuoteStatusColors, QuoteStatusLabels } from "../../types/quotes";
import { PrioritySelect } from "../ui/forms/PrioritySelect";

type Step = 1 | 2 | 3;

interface CreateQuoteProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	createQuote: (input: CreateQuoteInput) => Promise<string>;
}

const STEPS = [
	{ id: 1 as Step, label: "Basics" },
	{ id: 2 as Step, label: "Line Items" },
	{ id: 3 as Step, label: "Finalize" },
];

// Step 3 (Finalize) has no required inputs of its own.
const VALIDATED_STEPS = [1, 2] as const satisfies readonly Step[];

const CreateQuote = ({ isModalOpen, setIsModalOpen, createQuote }: CreateQuoteProps) => {
	const navigate = useNavigate();

	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [clientId, setClientId] = useState("");
	const [priority, setPriority] = useState<Priority>("Medium");
	const [geoData, setGeoData] = useState<GeocodeResult>();
	const [validUntilDate, setValidUntilDate] = useState<Date | null>(null);
	const [expiresAtDate, setExpiresAtDate] = useState<Date | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	// Schema/server backstop errors from the last submit. They can't be re-checked
	// live, so editing a field clears its own. Step rules re-validate live instead.
	const [schemaErrors, setErrors] = useState<FieldErrors>(NO_FIELD_ERRORS);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const fid = useId();
	const clearError = useCallback(
		(key: string) =>
			setErrors((prev) => {
				if (!(key in prev)) return prev;
				const next = { ...prev };
				delete next[key];
				return next;
			}),
		[]
	);

	const [sourceMode, setSourceMode] = useState<SourceType | null>(null);
	const [sourceClientFilter, setSourceClientFilter] = useState("");

	const [currentDraftId, setCurrentDraftId] = useState<string | null>(null);
	const [isDirty, setIsDirty] = useState(false);

	const toast = useToast();
	const copyLoadingRef = useRef(false);
	const [sourceSearch, setSourceSearch] = useState("");
	const debouncedSourceSearch = useDebouncedValue(sourceSearch);
	// Start-from-a-quote is a server search (first 20), not every quote in the org.
	const { data: sourceQuotes } = useQuoteSearchQuery(debouncedSourceSearch, {
		enabled: sourceMode === "existing",
		clientId: sourceClientFilter || undefined,
	});
	const { data: drafts = [] } = useDraftsByTypeQuery("quote");
	const createDraftMutation = useCreateDraftMutation();
	const updateDraftMutation = useUpdateDraftMutation();
	const deleteDraftMutation = useDeleteDraftMutation();

	const isSourceSearchOpen = sourceMode !== null;

	const { data: taxGroups = [] } = useTaxGroups();
	const { data: defaultTaxGroup } = useDefaultTaxGroup();
	const autoModeState = useAutoTaxMode();
	const autoMode = autoModeState === true;
	const selectedClient = useSelectedClient(clientId, isModalOpen);
	const clientExempt = selectedClient?.is_tax_exempt ?? false;
	const clientTaxGroupId = selectedClient?.tax_group_id ?? null;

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
	} = useLineItems({ minItems: 1, mode: "create", defaultTaxGroupId: defaultGroupForMode(autoModeState, defaultTaxGroup?.id) });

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
		total,
		groupsSummary,
		totalTax,
		resolvedTaxRate,
		resolvedTaxAmount,
		resolvedTotal,
		reset: resetFinancials,
		setOriginals: setFinancialOriginals,
	} = useFinancialCalculations(subtotal, {
		taxGroups,
		lineItemsForCalc,
		clientExempt,
		rounding: "jurisdiction_half_up",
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
		if (!title.trim()) out.title = "Required";
		if (!clientId.trim()) out.client_id = "Required";
		if (!description.trim()) out.description = "Required";
		if (!geoData?.address) out.address = "Required";
		return out;
	}, [title, clientId, description, geoData]);

	// Same rule as invoices: at least one real line; untouched rows are dropped on save.
	const step2Errors = useMemo(
		() => lineItemErrors(activeLineItems, { requireOne: true }),
		[activeLineItems]
	);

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
	const errors = useMemo(
		() => ({ ...schemaErrors, ...shownErrors }),
		[schemaErrors, shownErrors]
	);

	const resetForm = useCallback(() => {
		resetWizard();
		resetValidation();
		setTitle("");
		setDescription("");
		setClientId("");
		setPriority("Medium");
		setGeoData(undefined);
		setValidUntilDate(null);
		setExpiresAtDate(null);
		resetLineItems();
		resetFinancials();
		setErrors(NO_FIELD_ERRORS);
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

	// Mark dirty on any field change so Save Draft enables after edits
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
		(id: string, field: keyof BaseLineItem, value: string | number | boolean) => {
			updateLineItem(id, field, value);
			markDirty();
		},
		[updateLineItem, markDirty]
	);

	const handleChangeAddress = (result: GeocodeResult) => {
		setGeoData({ address: result.address, coords: result.coords });
		clearError("address");
		markDirty();
	};
	const handleClearAddress = () => setGeoData(undefined);

	const handleSelectTemplate = useCallback(
		async (quoteId: string) => {
			if (copyLoadingRef.current) return;
			copyLoadingRef.current = true;
			// The list rows are slim; description, coordinates and line items come from the quote.
			let source;
			try {
				source = await getQuoteById(quoteId);
			} catch (err) {
				toast.error(errorMessage(err, "Failed to load that quote"));
				return;
			} finally {
				copyLoadingRef.current = false;
			}

			setTitle(source.title);
			setDescription(source.description);
			setPriority(source.priority as Priority);
			if (source.address && source.coords) {
				setGeoData({ address: source.address, coords: source.coords });
			} else if (source.address) {
				setGeoData({ address: source.address, coords: { lat: 0, lon: 0 } });
			}

			if (source.line_items?.length) {
				seedLineItems(
					source.line_items.map((li) => ({
						name: li.name,
						description: li.description ?? "",
						quantity: Number(li.quantity),
						unit_price: Number(li.unit_price),
						item_type: li.item_type ?? "",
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
			setIsDirty(true); // pre-filled from template — allow saving as new draft
			setSourceMode(null);
			goToStep(1 as Step);
		},
		[toast, seedLineItems, resetLineItems, setFinancialOriginals, goToStep]
	);

	const templateResults = useMemo((): TemplateSearchResult[] => {
		return (sourceQuotes?.rows ?? [])
			.map((q) => ({
				id: q.id,
				title: q.title,
				subtitle: q.quote_number,
				badge: QuoteStatusLabels[q.status] ?? q.status,
				badgeColor: QuoteStatusColors[
					q.status as keyof typeof QuoteStatusColors
				],
				value:
					q.total != null
						? `$${Number(q.total).toFixed(2)}`
						: undefined,
				createdAt: new Date(q.created_at).toISOString(),
				clientId: q.client_id,
				clientName: q.client?.name,
			}));
	}, [sourceQuotes]);

	const handleSelectDraft = useCallback(
		async (draftId: string) => {
			try {
				const draft = await getDraft(draftId);
				const payload = draft.payload as Partial<CreateQuoteInput>;

				setTitle(payload.title || "");
				setDescription(payload.description || "");
				setClientId(payload.client_id || "");
				setPriority((payload.priority as Priority) || "Medium");
				if (payload.address) {
					setGeoData({
						address: payload.address,
						coords: payload.coords || { lat: 0, lon: 0 },
					});
				}
				if (payload.line_items?.length) {
					seedLineItems(
						payload.line_items.map((li) => ({
							name: li.name,
							description: li.description ?? "",
							quantity: Number(li.quantity),
							unit_price: Number(li.unit_price),
							item_type: li.item_type ?? "",
							taxable: li.taxable ?? true,
							tax_group_id: li.tax_group_id ?? null,
							inventory_item_id: li.inventory_item_id ?? null,
						}))
					);
				}
				if (payload.tax_rate !== undefined) {
					setFinancialOriginals(
						rateToPercentInput(payload.tax_rate),
						payload.discount_type || "amount",
						payload.discount_value || 0
					);
				}
				setCurrentDraftId(draft.id);
				setIsDirty(false);
				setSourceMode(null);
				goToStep(1 as Step);
			} catch (err) {
				console.error("Failed to load draft:", err);
				toast.error(errorMessage(err, "Failed to load draft"));
			}
		},
		[toast, seedLineItems, setFinancialOriginals, goToStep]
	);

	const handleSaveDraft = useCallback(async () => {
		const payload: Record<string, unknown> = {
			title,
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
				// Draft restore above reads this back — without it here a
				// saved-and-reopened quote silently loses every catalog link.
				inventory_item_id: item.inventory_item_id ?? null,
				// Restore reads these; without them a non-taxable line reopens taxable.
				taxable: item.taxable ?? true,
				tax_group_id: item.tax_group_id ?? null,
			})),
			tax_rate: taxRate / 100,
			tax_amount: taxAmount,
			discount_type: discountType,
			discount_value: discountValue,
			discount_amount: discountAmount,
			total,
			valid_until: validUntilDate?.toISOString(),
			expires_at: expiresAtDate?.toISOString(),
		};
		try {
			if (currentDraftId) {
				await updateDraftMutation.mutateAsync({
					id: currentDraftId,
					input: { payload },
				});
			} else {
				const draft = await createDraftMutation.mutateAsync({
					form_type: "quote",
					payload,
					entity_context_id: null,
				});
				setCurrentDraftId(draft.id);
			}
			setIsDirty(false);
		} catch (err) {
			console.error("Failed to save draft:", err);
			toast.error(errorMessage(err, "Failed to save draft"));
		}
	}, [
		toast,
		title,
		description,
		clientId,
		priority,
		geoData,
		activeLineItems,
		taxRate,
		taxAmount,
		discountType,
		discountValue,
		discountAmount,
		total,
		validUntilDate,
		expiresAtDate,
		currentDraftId,
		createDraftMutation,
		updateDraftMutation,
	]);

	const handleDeleteDraft = useCallback(
		async (draftId: string) => {
			try {
				await deleteDraftMutation.mutateAsync(draftId);
				// If the user deletes the draft they currently have loaded, clear tracking
				if (draftId === currentDraftId) {
					setCurrentDraftId(null);
					setIsDirty(false);
				}
				// If deleting the only draft while on drafts tab, stay on tab (list will show empty)
			} catch (err) {
				console.error("Failed to delete draft:", err);
				toast.error(errorMessage(err, "Failed to delete draft"));
			}
		},
		[toast, currentDraftId, deleteDraftMutation]
	);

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
					? `$${Number(d.total).toFixed(2)}`
					: undefined,
			createdAt: d.created_at,
			isDeletable: true,
			clientId: d.client_id ?? undefined,
			clientName: d.client_id ? draftClientNames[d.client_id] : undefined,
		}));
	}, [drafts, draftClientNames]);

	const invokeCreate = async () => {
		if (isLoading) return;

		const preparedLineItems: CreateQuoteLineItemInput[] = activeLineItems
			.filter((item) => !isBlankLineItem(item))
			.map(
			(item, index) => ({
				name: item.name,
				description: item.description || undefined,
				quantity: Number(item.quantity),
				unit_price: Number(item.unit_price),
				total: item.total,
				item_type: item.item_type || undefined,
				taxable: item.taxable,
				tax_group_id: item.tax_group_id ?? undefined,
				inventory_item_id: item.inventory_item_id ?? undefined,
				sort_order: index,
			})
		);

		const newQuote: CreateQuoteInput = {
			title: title.trim(),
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
			total: resolvedTotal,
			valid_until: validUntilDate ? validUntilDate.toISOString() : undefined,
			expires_at: expiresAtDate ? expiresAtDate.toISOString() : undefined,
			line_items: preparedLineItems,
		};

		const parseResult = CreateQuoteSchema.safeParse(newQuote);
		if (!parseResult.success) {
			setErrors(zodFieldErrors(parseResult.error));
			const errorPaths = parseResult.error.issues.map((i) => i.path[0]);
			if (
				errorPaths.some((p) =>
					[
						"title",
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

		setErrors(NO_FIELD_ERRORS);
		setIsLoading(true);
		try {
			const quoteId = await createQuote(newQuote);
			// Auto-delete draft on successful submission
			if (currentDraftId) {
				await deleteDraftMutation
					.mutateAsync(currentDraftId)
					.catch(() => {});
			}
			setIsModalOpen(false);
			resetForm();
			navigate(`/dispatch/quotes/${quoteId}`);
		} catch (error) {
			console.error("Failed to create quote:", error);
			setSubmitError(errorMessage(error, "Failed to create quote. Please try again."));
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
						onSelect={(id) => handleSelectDraft(id)}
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
								htmlFor={`${fid}-title`}
								messageId={`${fid}-title-msg`}
								error={errors.title}
								required
								className={LABEL}
							>
								Title
							</FieldLabel>
							<input
								id={`${fid}-title`}
								type="text"
								placeholder="Quote Title"
								value={title}
								onChange={(e) => {
									setTitle(e.target.value);
									clearError("title");
									markDirty();
								}}
								aria-invalid={!!errors.title}
								aria-describedby={describedBy(
									`${fid}-title-msg`,
									errors.title
								)}
								className={`${INPUT} ${errors.title ? FIELD_INVALID : ""}`}
								disabled={isLoading}
							/>
						</div>

						<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
							<div className="min-w-0">
								<FieldLabel
									error={errors.client_id}
									required
									className={LABEL}
								>
									Client
								</FieldLabel>
								<ClientPicker
									value={clientId}
									onChange={(v) => {
										setClientId(v);
										clearError("client_id");
										markDirty();
									}}
									disabled={isLoading}
									error={!!errors.client_id}
								/>
							</div>
							<PrioritySelect
								value={priority}
								onChange={(v) => {
									setPriority(v);
									clearError("priority");
									markDirty();
								}}
								error={errors.priority}
								disabled={isLoading}
							/>
						</div>

						<div className="min-w-0">
							<FieldLabel
								htmlFor={`${fid}-description`}
								messageId={`${fid}-description-msg`}
								error={errors.description}
								required
								className={LABEL}
							>
								Description
							</FieldLabel>
							<textarea
								id={`${fid}-description`}
								placeholder="Quote Description"
								value={description}
								onChange={(e) => {
									setDescription(
										e.target.value
									);
									clearError("description");
									markDirty();
								}}
								aria-invalid={!!errors.description}
								aria-describedby={describedBy(
									`${fid}-description-msg`,
									errors.description
								)}
								className={`${TEXTAREA} h-14 lg:h-20 xl:h-24 ${errors.description ? FIELD_INVALID : ""}`}
								disabled={isLoading}
							/>
						</div>

						<div
							className="relative min-w-0"
							style={{ zIndex: 50 }}
						>
							<FieldLabel htmlFor={`${fid}-address`} messageId={`${fid}-address-msg`}
								error={errors.address}
								required
								className={LABEL}
							>
								Address
							</FieldLabel>
							<AddressForm
								id={`${fid}-address`}
								error={!!(errors.address)}
								aria-describedby={describedBy(`${fid}-address-msg`, errors.address)}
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
					<div className="space-y-2 min-w-0 pt-2">
						<LineItemsSection
							errors={errors}
							inventoryItems={inventoryItems}
							onLinkInventory={setLineItemInventoryItem}
							lineItems={activeLineItems}
							isLoading={isLoading}
							onAdd={dirtyAddLineItem}
							onRemove={dirtyRemoveLineItem}
							onUpdate={dirtyUpdateLineItem}
							subtotal={subtotal}
							required
							minItems={1}
							dirtyFields={dirtyLineItemFields}
							onUndo={undoLineItemField}
							onClear={clearLineItemField}
							taxGroups={taxGroups}
							clientExempt={clientExempt}
							onTaxChange={setLineItemTaxGroup}
							onTaxGroupBulkSet={setAllLineItemsTaxGroup}
							autoMode={autoMode}
						/>
					</div>
				);

			case 3:
				return (
					<div className="space-y-3 min-w-0 pt-2">
						<FinancialSummary
							subtotal={subtotal}
							taxRate={taxRate}
							taxAmount={taxAmount}
							discountType={discountType}
							discountValue={discountValue}
							discountAmount={discountAmount}
							total={resolvedTotal}
							groupsSummary={groupsSummary}
							totalTax={totalTax}
							clientExempt={clientExempt}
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
							totalLabel="Total"
							autoTax={editorAutoTax(autoMode, lineItemsForCalc, discountAmount)}
						/>
						<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
							<div className="min-w-0">
								<label className={LABEL}>
									Valid Until
								</label>
								<DatePicker
									portal
									mode="create"
									value={validUntilDate}
									onChange={(v) => {
										setValidUntilDate(
											v
										);
										markDirty();
									}}
									align="right"
									position="above"
								/>
							</div>
							<div className="min-w-0">
								<label className={LABEL}>
									Expires At
								</label>
								<DatePicker
									portal
									mode="create"
									value={expiresAtDate}
									onChange={(v) => {
										setExpiresAtDate(v);
										markDirty();
									}}
									align="right"
									position="above"
								/>
							</div>
						</div>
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
		handleSelectDraft,
		handleDeleteDraft,
		templateResults,
		templateClients,
		handleSelectTemplate,
		sourceClientFilter,
		currentStep,
		title,
		clientId,
		priority,
		description,
		isLoading,
		onClientQueryChange,
		geoData,
		errors,
		fid,
		clearError,
		activeLineItems,
		lineItemsForCalc,
		addLineItem,
		removeLineItem,
		updateLineItem,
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
		validUntilDate,
		expiresAtDate,
	]);

	return (
		<FormWizardContainer<Step>
			title="Create Quote"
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
			submitLabel="Create Quote"
			footerError={submitError}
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
				// Requires both: user has made at least one edit (isDirty)
				// AND the form has actual content worth saving
				isDirty &&
				!!(
					title.trim() ||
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

export default CreateQuote;
