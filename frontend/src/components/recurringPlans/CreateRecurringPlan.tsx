import { useState, useEffect, useMemo, useCallback, useRef, useId } from "react";
import { useNavigate } from "react-router-dom";
import type { ZodError } from "zod";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import {
	zodFieldErrors,
	focusFirstInvalid,
	NO_FIELD_ERRORS,
	type FieldErrors,
} from "../ui/forms/formErrors";
import { lineItemErrors } from "../ui/forms/lineItemErrors";
import { timeConstraintErrors } from "../ui/forms/timeConstraintErrors";
import { LABEL, TEXTAREA } from "../ui/forms/fieldStyles";
import { useStepValidation } from "../../hooks/forms/useStepValidation";
import { errorMessage } from "../../util/util";
import {
	ruleTimeErrors,
	scheduleErrors,
	stepForRecurringPlanErrors,
} from "./recurringPlanErrorStep";
import {
	CreateRecurringPlanSchema,
	type CreateRecurringPlanInput,
	type InvoiceScheduleBillingBasis,
	type RecurringFrequency,
	type Weekday,
} from "../../types/recurringPlans";
import {
	type LineItemType,
	type BaseLineItem,
	type LineItemDisposition,
	type Priority,
} from "../../types/common";
import { useClientFilterSearch, useClientNames } from "../../hooks/useClients";
import ClientPicker from "../clients/ClientPicker";
import { useActiveTechniciansQuery } from "../../hooks/useTechnicians";
import { useAuthStore } from "../../auth/authStore";
import {
	useCreateRecurringPlanMutation,
	useDebouncedRecurringTaxEstimate,
} from "../../hooks/useRecurringPlans";
import {
	useDraftsByTypeQuery,
	useCreateDraftMutation,
	useUpdateDraftMutation,
	useDeleteDraftMutation,
} from "../../hooks/forms/useDrafts";
import { getDraft } from "../../api/drafts";
import type { DraftSummary } from "../../types/drafts";
import type { GeocodeResult } from "../../types/location";
import AddressForm from "../ui/AddressForm";
import LineItemsSection from "../ui/forms/LineItemsSection";
import RecurringTaxEstimate from "./RecurringTaxEstimate";
import { useAllInventoryQuery } from "../../hooks/useInventory";
import { useVehiclesQuery } from "../../hooks/useVehicles";
import TimeConstraints, { type TimeConstraintsState } from "../ui/forms/TimeConstraints";
import {
	BillingConfiguration,
	type BillingConfigState,
	defaultBillingConfigState,
} from "../ui/forms/BillingConfiguration";
import { ScheduleConfiguration } from "../ui/forms/ScheduleConfiguration";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { useStepWizard } from "../../hooks/forms/useStepWizard";
import { useLineItems } from "../../hooks/forms/useLineItems";
import { useTaxGroups } from "../../hooks/useTaxGroups";
import { useAutoTaxMode } from "../../hooks/useAutoTaxMode";
import {
	TemplateSearch,
	type TemplateSearchResult,
} from "../ui/forms/TemplateSearch";
import { PrioritySelect } from "../ui/forms/PrioritySelect";

type Step = 1 | 2 | 3 | 4 | 5;

const STEPS = [
	{ id: 1 as Step, label: "Basics" },
	{ id: 2 as Step, label: "Schedule" },
	{ id: 3 as Step, label: "Constraints" },
	{ id: 4 as Step, label: "Line Items" },
	{ id: 5 as Step, label: "Finalize" },
];

interface CreateRecurringPlanProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

// Step 5 (Finalize) has no required inputs of its own.
const VALIDATED_STEPS = [1, 2, 3, 4] as const satisfies readonly Step[];

const CreateRecurringPlan = ({ isModalOpen, setIsModalOpen }: CreateRecurringPlanProps) => {
	const navigate = useNavigate();

	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [clientId, setClientId] = useState("");
	const [priority, setPriority] = useState<Priority>("Medium");
	const [geoData, setGeoData] = useState<GeocodeResult>();
	const [isLoading, setIsLoading] = useState(false);
	const [errors, setErrors] = useState<ZodError | null>(null);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const fid = useId();
	const [defaultTechnicianId, setDefaultTechnicianId] = useState("");

	const [scheduleState, setScheduleState] = useState<{
		startDate: Date;
		endDate: Date | null;
		generationWindow: number;
		minAdvance: number;
		frequency: RecurringFrequency;
		interval: number;
		selectedWeekdays: Weekday[];
		monthDay: number | "";
		month: number | "";
	}>({
		startDate: new Date(),
		endDate: null,
		generationWindow: 30,
		minAdvance: 1,
		frequency: "daily",
		interval: 1,
		selectedWeekdays: [],
		monthDay: "",
		month: "",
	});

	const [timeConstraintsState, setTimeConstraintsState] =
		useState<TimeConstraintsState | null>(null);
	const [constraintSeed, setConstraintSeed] = useState<
		Partial<TimeConstraintsState> & { key: number }
	>({ key: 1 });
	const constraintResetKeyRef = useRef(1); // always incrementing — never reuse a value
	const [billingConfig, setBillingConfig] = useState<BillingConfigState>(defaultBillingConfigState);

	const [isDraftPanelOpen, setIsDraftPanelOpen] = useState(false);
	const [sourceClientFilter, setSourceClientFilter] = useState("");

	const [currentDraftId, setCurrentDraftId] = useState<string | null>(null);
	const [isDirty, setIsDirty] = useState(false);

	const { data: technicians } = useActiveTechniciansQuery();
	const orgTimezone = useAuthStore((s) => s.user?.orgTimezone);
	const createMutation = useCreateRecurringPlanMutation();
	const { data: drafts = [] } = useDraftsByTypeQuery("recurring_plan");
	const createDraftMutation = useCreateDraftMutation();
	const updateDraftMutation = useUpdateDraftMutation();
	const deleteDraftMutation = useDeleteDraftMutation();

	const markDirty = useCallback(() => setIsDirty(true), []);

	const {
		activeLineItems,
		addLineItem,
		removeLineItem,
		updateLineItem,
		subtotal,
		resetLineItems,
		dirtyLineItemFields,
		undoLineItemField,
		setLineItemInventoryItem,
		setLineItemDisposition,
		setLineItemTaxGroup,
		clearLineItemField,
		seedLineItems,
	} = useLineItems({ minItems: 0, mode: "create" });
	const { data: inventoryItems = [] } = useAllInventoryQuery();
	const { data: taxGroups = [] } = useTaxGroups();
	const autoMode = useAutoTaxMode() === true;
	const { data: taxEstimate } = useDebouncedRecurringTaxEstimate({
		clientId,
		address: geoData?.address,
		coords: geoData?.coords,
		lineItems: activeLineItems,
	});
	const { data: vehicles = [] } = useVehiclesQuery("active");
	// Draft-dirty wrapper, same as the other line-item mutators.
	const dirtySetLineItemDisposition = useCallback(
		(id: string, disposition: LineItemDisposition | null, vehicleId?: string | null) => {
			setLineItemDisposition(id, disposition, vehicleId);
			markDirty();
		},
		[setLineItemDisposition, markDirty]
	);
	const dirtySetLineItemTax = useCallback(
		(id: string, groupId: string | null, taxable: boolean) => {
			setLineItemTaxGroup(id, groupId, taxable);
			markDirty();
		},
		[setLineItemTaxGroup, markDirty]
	);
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

	const {
		currentStep,
		visitedSteps,
		goNext,
		goBack,
		goToStep,
		reset: resetWizard,
	} = useStepWizard<Step>({ totalSteps: 5 as Step, initialStep: 1 as Step });

	const step1Errors = useMemo((): FieldErrors => {
		const out: FieldErrors = {};
		if (!name.trim()) out.name = "Required";
		if (!clientId.trim()) out.client_id = "Required";
		if (!priority) out.priority = "Required";
		if (!description.trim()) out.description = "Required";
		if (!geoData?.address) out.address = "Required";
		return out;
	}, [name, clientId, priority, description, geoData]);
	const step2Errors = useMemo(() => scheduleErrors(scheduleState), [scheduleState]);
	const step3Errors = useMemo(
		() => timeConstraintErrors(timeConstraintsState),
		[timeConstraintsState]
	);
	const step4Errors = useMemo(() => lineItemErrors(activeLineItems), [activeLineItems]);
	const errorsForStep = useCallback(
		(step: Step): FieldErrors => {
			switch (step) {
				case 1:
					return step1Errors;
				case 2:
					return step2Errors;
				case 3:
					return step3Errors;
				case 4:
					return step4Errors;
				default:
					return NO_FIELD_ERRORS;
			}
		},
		[step1Errors, step2Errors, step3Errors, step4Errors]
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
	const timeErrors = useMemo(
		() => ({ ...ruleTimeErrors(zodFieldErrors(errors)), ...shownErrors }),
		[errors, shownErrors]
	);

	const resetForm = useCallback(() => {
		resetWizard();
		resetValidation();
		setName("");
		setDescription("");
		setClientId("");
		setDefaultTechnicianId("");
		setPriority("Medium");
		setGeoData(undefined);
		setScheduleState({
			startDate: new Date(),
			endDate: null,
			generationWindow: 30,
			minAdvance: 1,
			frequency: "daily",
			interval: 1,
			selectedWeekdays: [],
			monthDay: "",
			month: "",
		});
		setTimeConstraintsState(null);
		constraintResetKeyRef.current += 1;
		setConstraintSeed({ key: constraintResetKeyRef.current }); // clear all initial* props → use defaults
		setBillingConfig(defaultBillingConfigState);
		resetLineItems();
		setErrors(null);
		setSubmitError(null);
		setIsDraftPanelOpen(false);
		setSourceClientFilter("");
		setCurrentDraftId(null);
		setIsDirty(false);
	}, [resetWizard, resetLineItems, resetValidation]);

	useEffect(() => {
		if (!isModalOpen) {
			resetForm();
			setIsLoading(false);
		}
	}, [isModalOpen, resetForm]);

	const handleChangeAddress = (result: GeocodeResult) => {
		setGeoData({ address: result.address, coords: result.coords });
		markDirty();
	};
	const handleClearAddress = () => setGeoData(undefined);

	const toggleWeekday = useCallback(
		(weekday: Weekday) => {
			setScheduleState((prev) => ({
				...prev,
				selectedWeekdays: prev.selectedWeekdays.includes(weekday)
					? prev.selectedWeekdays.filter((d) => d !== weekday)
					: [...prev.selectedWeekdays, weekday],
			}));
			markDirty();
		},
		[markDirty]
	);

	const formatTimeString = (date: Date | null): string | null => {
		if (!date) return null;
		return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
	};

	const handleSelectDraft = useCallback(
		async (draftId: string) => {
			try {
				const draft = await getDraft(draftId);
				const p = draft.payload as Partial<CreateRecurringPlanInput> & {
					billing_config?: BillingConfigState;
					schedule?: typeof scheduleState;
					line_items?: Array<{
						name: string;
						description?: string | null;
						quantity: number;
						unit_price: number;
						item_type?: string | null;
						inventory_item_id?: string | null;
						taxable?: boolean;
						tax_group_id?: string | null;
						disposition?: LineItemDisposition | null;
						disposition_vehicle_id?: string | null;
					}>;
					time_constraints?: {
						arrivalConstraint: string;
						finishConstraint: string;
						arrivalTime?: string | null;
						arrivalWindowStart?: string | null;
						arrivalWindowEnd?: string | null;
						finishTime?: string | null;
					};
				};

				setName(p.name || "");
				setDescription(p.description || "");
				setClientId(p.client_id || "");
				setPriority((p.priority as Priority) || "Medium");
				if (p.address)
					setGeoData({
						address: p.address,
						coords: p.coords || { lat: 0, lon: 0 },
					});
				if (p.billing_config) setBillingConfig(p.billing_config as BillingConfigState);

				if (p.schedule) {
					setScheduleState({
						...p.schedule,
						startDate: new Date(p.schedule.startDate),
						endDate: p.schedule.endDate
							? new Date(p.schedule.endDate)
							: null,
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
							inventory_item_id: li.inventory_item_id ?? null,
							taxable: li.taxable ?? true,
							tax_group_id: li.tax_group_id ?? null,
							disposition: li.disposition ?? null,
							disposition_vehicle_id:
								li.disposition_vehicle_id ?? null,
						}))
					);
				}

				if (p.time_constraints) {
					const tc = p.time_constraints;
					constraintResetKeyRef.current += 1;
					setConstraintSeed({
						key: constraintResetKeyRef.current,
						arrivalConstraint:
							tc.arrivalConstraint as TimeConstraintsState["arrivalConstraint"],
						finishConstraint:
							tc.finishConstraint as TimeConstraintsState["finishConstraint"],
						arrivalTime: tc.arrivalTime
							? new Date(tc.arrivalTime)
							: null,
						arrivalWindowStart: tc.arrivalWindowStart
							? new Date(tc.arrivalWindowStart)
							: null,
						arrivalWindowEnd: tc.arrivalWindowEnd
							? new Date(tc.arrivalWindowEnd)
							: null,
						finishTime: tc.finishTime
							? new Date(tc.finishTime)
							: null,
					});
				}

				setCurrentDraftId(draft.id);
				setIsDirty(false);
				setIsDraftPanelOpen(false);
				goToStep(1 as Step);
			} catch (err) {
				console.error("Failed to load draft:", err);
			}
		},
		[seedLineItems, goToStep]
	);

	const handleSaveDraft = useCallback(async () => {
		const payload: Record<string, unknown> = {
			name,
			description,
			client_id: clientId,
			priority,
			address: geoData?.address,
			coords: geoData?.coords,
			billing_config: billingConfig,
			schedule: scheduleState,
			line_items: activeLineItems.map((item) => ({
				name: item.name,
				description: item.description,
				quantity: item.quantity,
				unit_price: item.unit_price,
				item_type: item.item_type,
				total: item.total,
				inventory_item_id: item.inventory_item_id ?? null,
				taxable: item.taxable ?? true,
				tax_group_id: item.tax_group_id ?? null,
				disposition: item.disposition ?? null,
				disposition_vehicle_id: item.disposition_vehicle_id ?? null,
			})),
			time_constraints: timeConstraintsState
				? {
						arrivalConstraint:
							timeConstraintsState.arrivalConstraint,
						finishConstraint:
							timeConstraintsState.finishConstraint,
						arrivalTime:
							timeConstraintsState.arrivalTime?.toISOString() ??
							null,
						arrivalWindowStart:
							timeConstraintsState.arrivalWindowStart?.toISOString() ??
							null,
						arrivalWindowEnd:
							timeConstraintsState.arrivalWindowEnd?.toISOString() ??
							null,
						finishTime:
							timeConstraintsState.finishTime?.toISOString() ??
							null,
					}
				: undefined,
		};
		try {
			if (currentDraftId) {
				await updateDraftMutation.mutateAsync({
					id: currentDraftId,
					input: { payload },
				});
			} else {
				const draft = await createDraftMutation.mutateAsync({
					form_type: "recurring_plan",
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
		billingConfig,
		scheduleState,
		activeLineItems,
		timeConstraintsState,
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

	const { clients: templateClients, onClientQueryChange } =
		useClientFilterSearch(isDraftPanelOpen);
	const draftClientNames = useClientNames(
		drafts.map((d) => d.client_id),
		isDraftPanelOpen,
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
			createdAt: d.created_at,
			isDeletable: true,
			clientId: d.client_id ?? undefined,
			clientName: d.client_id ? draftClientNames[d.client_id] : undefined,
		}));
	}, [drafts, draftClientNames]);

	const invokeCreate = async () => {
		if (isLoading) return;

		const validLineItems = activeLineItems.filter(
			(item) => item.name.trim() !== "" && item.quantity > 0
		);
		const preparedLineItems = validLineItems.map((item, index) => ({
			name: item.name,
			description: item.description || undefined,
			quantity: Number(item.quantity),
			unit_price: Number(item.unit_price),
			item_type: (item.item_type || undefined) as LineItemType | undefined,
			sort_order: index,
			// Plan lines are the template a generated visit is stamped from —
			// dropping the link here would strand the picker's whole purpose.
			inventory_item_id: item.inventory_item_id ?? null,
			taxable: item.taxable ?? true,
			tax_group_id: item.tax_group_id ?? null,
			disposition: item.disposition ?? null,
			disposition_vehicle_id: item.disposition_vehicle_id ?? null,
		}));

		const preparedRule = {
			frequency: scheduleState.frequency,
			interval: Number(scheduleState.interval),
			by_weekday:
				scheduleState.selectedWeekdays.length > 0
					? scheduleState.selectedWeekdays
					: undefined,
			by_month_day:
				scheduleState.monthDay !== ""
					? Number(scheduleState.monthDay)
					: undefined,
			by_month:
				scheduleState.month !== ""
					? Number(scheduleState.month)
					: undefined,
			arrival_constraint: timeConstraintsState?.arrivalConstraint || "anytime",
			finish_constraint: timeConstraintsState?.finishConstraint || "when_done",
			arrival_time:
				timeConstraintsState?.arrivalConstraint === "at"
					? formatTimeString(timeConstraintsState?.arrivalTime)
					: null,
			arrival_window_start:
				timeConstraintsState?.arrivalConstraint === "between"
					? formatTimeString(timeConstraintsState?.arrivalWindowStart)
					: null,
			arrival_window_end:
				timeConstraintsState?.arrivalConstraint === "between" ||
				timeConstraintsState?.arrivalConstraint === "by"
					? formatTimeString(timeConstraintsState?.arrivalWindowEnd)
					: null,
			finish_time:
				timeConstraintsState?.finishConstraint === "at" ||
				timeConstraintsState?.finishConstraint === "by"
					? formatTimeString(timeConstraintsState?.finishTime)
					: null,
		};

		const newRecurringPlan: CreateRecurringPlanInput = {
			name: name.trim(),
			client_id: clientId.trim(),
			address: geoData?.address || "",
			coords: geoData?.coords,
			description: description.trim(),
			priority,
			starts_at: scheduleState.startDate.toISOString(),
			ends_at: scheduleState.endDate
				? scheduleState.endDate.toISOString()
				: undefined,
			default_technician_id: defaultTechnicianId || null,
			generation_window_days: Number(scheduleState.generationWindow),
			min_advance_days: Number(scheduleState.minAdvance),
			billing_mode: billingConfig.billingBasis === "none" ? "none" : billingConfig.billingBasis === "fixed_amount" ? "subscription" : "per_visit",
			invoice_timing: billingConfig.invoiceTrigger === "on_completion" ? "on_completion" : billingConfig.invoiceTrigger === "on_schedule" ? "on_schedule_date" : "manual",
			auto_invoice: billingConfig.invoiceTrigger !== "manual" && billingConfig.billingBasis !== "none",
			invoice_schedule: billingConfig.billingBasis !== "none" ? {
				billing_basis: billingConfig.billingBasis as InvoiceScheduleBillingBasis,
				fixed_amount: billingConfig.billingBasis === "fixed_amount" ? Number(billingConfig.fixedAmount) || 0 : undefined,
				frequency: billingConfig.invoiceTrigger === "on_schedule" ? billingConfig.scheduleFrequency : "on_visit_completion",
				day_of_month: ["monthly", "quarterly"].includes(billingConfig.scheduleFrequency) && billingConfig.invoiceTrigger === "on_schedule" ? billingConfig.dayOfMonth : undefined,
				day_of_week: ["weekly", "biweekly"].includes(billingConfig.scheduleFrequency) && billingConfig.invoiceTrigger === "on_schedule" ? billingConfig.dayOfWeek : undefined,
				generate_days_before: billingConfig.generateDaysBefore,
				payment_terms_days: billingConfig.paymentTermsDays,
				memo_template: billingConfig.memoTemplate || undefined,
			auto_send: false,
			} : undefined,
			rule: preparedRule,
			line_items: preparedLineItems,
		};

		const parseResult = CreateRecurringPlanSchema.safeParse(newRecurringPlan);
		if (!parseResult.success) {
			setErrors(parseResult.error);
			const errorStep = stepForRecurringPlanErrors(parseResult.error);
			if (errorStep) goToStep(errorStep as Step);
			focusFirstInvalid();
			return;
		}

		setErrors(null);
		setSubmitError(null);
		setIsLoading(true);
		try {
			const result = await createMutation.mutateAsync(newRecurringPlan);
			if (currentDraftId) {
				await deleteDraftMutation
					.mutateAsync(currentDraftId)
					.catch(() => {});
			}
			const recurringPlanId = result?.id || result;
			setIsModalOpen(false);
			resetForm();
			navigate(`/dispatch/recurring-plans/${recurringPlanId}`);
		} catch (error) {
			console.error("Failed to create recurring plan:", error);
			setSubmitError(errorMessage(error, "Couldn't create the plan. Try again."));
		} finally {
			setIsLoading(false);
		}
	};

	const stepContent = useMemo(() => {
		if (isDraftPanelOpen) {
			return (
				<TemplateSearch
					heading="Use Draft"
					placeholder="Search drafts by name..."
					results={draftResults}
					clients={templateClients}
					onSelect={handleSelectDraft}
					onClose={() => setIsDraftPanelOpen(false)}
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
								Plan Name
							</FieldLabel>
							<input
								id={`${fid}-name`}
								aria-invalid={!!fe.name}
								aria-describedby={describedBy(`${fid}-name-msg`, fe.name)}
								type="text"
								placeholder="Plan Name"
								value={name}
								onChange={(e) => {
									setName(e.target.value);
									markDirty();
								}}
								className={`border border-border px-2.5 py-1.5 lg:py-2 xl:py-2.5 w-full rounded bg-base text-text-primary placeholder:text-faint text-sm lg:text-base focus:border-primary focus:outline-none transition-colors min-w-0 ${fe.name ? FIELD_INVALID : ""}`}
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
								placeholder="Plan Description"
								value={description}
								onChange={(e) => {
									setDescription(
										e.target.value
									);
									markDirty();
								}}
								className={`${TEXTAREA} h-14 lg:h-20 xl:h-24 placeholder:text-faint ${fe.description ? FIELD_INVALID : ""}`}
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
					<ScheduleConfiguration
						mode="create"
						timezone={orgTimezone}
						technicians={technicians}
						defaultTechnicianId={defaultTechnicianId}
						onDefaultTechnicianChange={(id) => {
							setDefaultTechnicianId(id);
							markDirty();
						}}
						startDate={scheduleState.startDate}
						endDate={scheduleState.endDate}
						generationWindow={scheduleState.generationWindow}
						minAdvance={scheduleState.minAdvance}
						frequency={scheduleState.frequency}
						interval={scheduleState.interval}
						selectedWeekdays={scheduleState.selectedWeekdays}
						monthDay={scheduleState.monthDay}
						month={scheduleState.month}
						onStartDateChange={(date) => {
							setScheduleState((p) => ({
								...p,
								startDate: date || new Date(),
							}));
							markDirty();
						}}
						onEndDateChange={(date) => {
							setScheduleState((p) => ({
								...p,
								endDate: date,
							}));
							markDirty();
						}}
						onGenerationWindowChange={(val) => {
							setScheduleState((p) => ({
								...p,
								generationWindow: val,
							}));
							markDirty();
						}}
						onMinAdvanceChange={(val) => {
							setScheduleState((p) => ({
								...p,
								minAdvance: val,
							}));
							markDirty();
						}}
						onFrequencyChange={(val) => {
							setScheduleState((p) => ({
								...p,
								frequency: val,
							}));
							markDirty();
						}}
						onIntervalChange={(val) => {
							setScheduleState((p) => ({
								...p,
								interval: val,
							}));
							markDirty();
						}}
						onToggleWeekday={toggleWeekday}
						onMonthDayChange={(val) => {
							setScheduleState((p) => ({
								...p,
								monthDay: val,
							}));
							markDirty();
						}}
						onMonthChange={(val) => {
							setScheduleState((p) => ({
								...p,
								month: val,
							}));
							markDirty();
						}}
						isLoading={isLoading}
						errors={errors}
						stepErrors={shownErrors}
					/>
				);

			case 3:
				return null; // Rendered outside useMemo — see hoisted TimeConstraints below

			case 4:
				return (
					<div className="min-w-0 flex flex-col">
						<LineItemsSection
							errors={fe}
							inventoryItems={inventoryItems}
							onLinkInventory={setLineItemInventoryItem}
							showDisposition
							vehicles={vehicles}
							onDispositionChange={dirtySetLineItemDisposition}
							taxGroups={taxGroups}
							onTaxChange={dirtySetLineItemTax}
							autoMode={autoMode}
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
						/>
						<div className="pt-3">
							<RecurringTaxEstimate estimate={taxEstimate} />
						</div>
					</div>
				);

			case 5:
				return (
					<div className="space-y-2 min-w-0">
						<BillingConfiguration
							state={billingConfig}
							onChange={(updates) => {
								setBillingConfig((prev) => ({ ...prev, ...updates }));
								markDirty();
							}}
							isLoading={isLoading}
							errors={errors}
						/>
					</div>
				);

			default:
				return null;
		}
	}, [
		isDraftPanelOpen,
		draftResults,
		templateClients,
		handleSelectDraft,
		handleDeleteDraft,
		sourceClientFilter,
		currentStep,
		name,
		clientId,
		priority,
		description,
		isLoading,
		onClientQueryChange,
		geoData,
		errors,
		fe,
		fid,
		scheduleState,
		toggleWeekday,
		activeLineItems,
		addLineItem,
		removeLineItem,
		updateLineItem,
		subtotal,
		taxGroups,
		autoMode,
		taxEstimate,
		dirtyLineItemFields,
		undoLineItemField,
		clearLineItemField,
		billingConfig,
		markDirty,
		orgTimezone,
		technicians,
		defaultTechnicianId, shownErrors,
	]);

	// ── Hoisted TimeConstraints — must not remount on state change ───────────
	// Rendered outside useMemo with display:none toggling to preserve isMounted ref.
	const handleTimeConstraintsChange = useCallback(
		(s: TimeConstraintsState) => {
			setTimeConstraintsState(s);
			markDirty();
		},
		[markDirty]
	);

	const hoistedTimeConstraints = (
		<div
			className="space-y-2 lg:space-y-3 min-w-0 pt-2"
			style={{
				display:
					!isDraftPanelOpen && currentStep === 3 ? undefined : "none",
			}}
		>
			<TimeConstraints
				mode="create"
				resetKey={constraintSeed.key}
				onStateChange={handleTimeConstraintsChange}
				isLoading={isLoading}
				initialArrivalConstraint={constraintSeed.arrivalConstraint}
				initialFinishConstraint={constraintSeed.finishConstraint}
				initialArrivalTime={constraintSeed.arrivalTime}
				initialArrivalWindowStart={constraintSeed.arrivalWindowStart}
				initialArrivalWindowEnd={constraintSeed.arrivalWindowEnd}
				initialFinishTime={constraintSeed.finishTime}
				errors={timeErrors}
			/>
		</div>
	);

	return (
		<FormWizardContainer<Step>
			footerError={submitError}
			title="Create Recurring Plan"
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
			submitLabel="Create Plan"
			isSourceSearchOpen={isDraftPanelOpen}
			sourceMode="draft"
			onSourceModeChange={() => {}}
			draftsOnly
			draftCount={drafts.length}
			onStartFromExisting={() => setIsDraftPanelOpen(true)}
			startFromExistingLabel="Use Draft"
			hideStartFromExisting={isDraftPanelOpen}
			fullHeightContent={isDraftPanelOpen}
			onCloseSourceSearch={() => setIsDraftPanelOpen(false)}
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
			{hoistedTimeConstraints}
		</FormWizardContainer>
	);
};

export default CreateRecurringPlan;
