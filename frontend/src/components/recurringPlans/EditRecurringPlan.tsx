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
	UpdateRecurringPlanSchema,
	type UpdateRecurringPlanInput,
	type RecurringFrequency,
	type Weekday,
	type RecurringPlan,
	type ArrivalConstraint,
	type FinishConstraint,
} from "../../types/recurringPlans";
import {
	type LineItemType,
	type EditableLineItem,
	type Priority,
} from "../../types/common";
import { useClientByIdQuery } from "../../hooks/useClients";
import { useActiveTechniciansQuery, useAllTechniciansQuery } from "../../hooks/useTechnicians";
import { useToast } from "../ui/useToast";
import {
	useUpdateRecurringPlanMutation,
	useDebouncedRecurringTaxEstimate,
} from "../../hooks/useRecurringPlans";
import { normalizeCoords, type GeocodeResult } from "../../types/location";
import AddressForm from "../ui/AddressForm";

import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import LineItemsSection from "../ui/forms/LineItemsSection";
import RecurringTaxEstimate from "./RecurringTaxEstimate";
import { useAllInventoryQuery } from "../../hooks/useInventory";
import { useTaxGroups } from "../../hooks/useTaxGroups";
import { useAutoTaxMode } from "../../hooks/useAutoTaxMode";
import { lineTaxPayload } from "../../lib/taxEditorMode";
import { useVehiclesQuery } from "../../hooks/useVehicles";
import TimeConstraints, { type TimeConstraintsState } from "../ui/forms/TimeConstraints";
import {
	BillingConfiguration,
	type BillingConfigState,
	defaultBillingConfigState,
} from "../ui/forms/BillingConfiguration";
import { ScheduleConfiguration } from "../ui/forms/ScheduleConfiguration";
import { UndoButton, UndoButtonTop } from "../ui/forms/UndoButton";
import { ruleChanged } from "./ruleChanged";

import { useStepWizard } from "../../hooks/forms/useStepWizard";
import { useLineItems } from "../../hooks/forms/useLineItems";
import { useDirtyTracking } from "../../hooks/forms/useDirtyTracking";
import { PrioritySelect } from "../ui/forms/PrioritySelect";

type Step = 1 | 2 | 3 | 4 | 5;

const STEPS = [
	{ id: 1 as Step, label: "Basics" },
	{ id: 2 as Step, label: "Schedule" },
	{ id: 3 as Step, label: "Constraints" },
	{ id: 4 as Step, label: "Line Items" },
	{ id: 5 as Step, label: "Finalize" },
];

interface EditRecurringPlanProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	plan: RecurringPlan;
}

const parseHHMMToDate = (hhmm: string | null | undefined): Date | null => {
	if (!hhmm) return null;
	const [h, m] = hhmm.split(":").map(Number);
	if (Number.isNaN(h) || Number.isNaN(m)) return null;
	const d = new Date();
	d.setHours(h, m, 0, 0);
	return d;
};

const toNumberOrEmpty = (val: number | null | undefined): number | "" => {
	if (val === null || val === undefined) return "";
	return val;
};

// Step 5 (Finalize) has no required inputs of its own.
const VALIDATED_STEPS = [1, 2, 3, 4] as const satisfies readonly Step[];

const EditRecurringPlan = ({ isModalOpen, setIsModalOpen, plan }: EditRecurringPlanProps) => {
	const updateMutation = useUpdateRecurringPlanMutation();
	// Only for a plan whose own payload carries no client name.
	const { data: fallbackClient } = useClientByIdQuery(plan.client_id || null, {
		enabled: !!plan.client_id && !plan.client?.name,
	});
	const { data: activeTechnicians } = useActiveTechniciansQuery();
	const { data: allTechnicians } = useAllTechniciansQuery();
	const toast = useToast();

	const isLoading = updateMutation.isPending;

	type FormFields = {
		name: string;
		description: string;
		priority: Priority;
		startDate: Date;
		endDate: Date | null;
		generationWindow: number;
		minAdvance: number;
		frequency: RecurringFrequency;
		interval: number;
		selectedWeekdays: Weekday[];
		monthDay: number | "";
		month: number | "";
		billingConfig: BillingConfigState;
	};

	const { fields, updateField, undoField, setOriginals, isDirty, getValue } =
		useDirtyTracking<FormFields>({
			name: "",
			description: "",
			priority: "Medium",
			startDate: new Date(),
			endDate: null,
			generationWindow: 30,
			minAdvance: 1,
			frequency: "daily",
			interval: 1,
			selectedWeekdays: [],
			monthDay: "",
			month: "",
			billingConfig: defaultBillingConfigState,
		});

	const [clientId, setClientId] = useState("");
	const [geoData, setGeoData] = useState<GeocodeResult>();
	const [errors, setErrors] = useState<ZodError | null>(null);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const fid = useId();
	const [defaultTechnicianId, setDefaultTechnicianId] = useState("");
	const [applyToScheduledVisits, setApplyToScheduledVisits] = useState(true);
	// A deactivated default stays on the plan until changed; show it rather than "Unassigned".
	const technicians = useMemo(() => {
		const list = activeTechnicians ?? [];
		if (!defaultTechnicianId || list.some((t) => t.id === defaultTechnicianId)) return list;
		const name = allTechnicians?.find((t) => t.id === defaultTechnicianId)?.name;
		return [...list, { id: defaultTechnicianId, name: `${name ?? "Technician"} (inactive)` }];
	}, [activeTechnicians, allTechnicians, defaultTechnicianId]);
	const [timeConstraintsState, setTimeConstraintsState] =
		useState<TimeConstraintsState | null>(null);

	const {
		activeLineItems,
		addLineItem,
		removeLineItem,
		updateLineItem,
		subtotal,
		setLineItems,
		dirtyLineItemFields,
		undoLineItemField,
		setLineItemInventoryItem,
		setLineItemDisposition,
		setLineItemTaxGroup,
		clearLineItemField,
	} = useLineItems({ minItems: 0, mode: "edit" });

	const { data: inventoryItems = [] } = useAllInventoryQuery();
	const { data: taxGroups = [] } = useTaxGroups();
	const autoMode = useAutoTaxMode() === true;
	const { data: taxEstimate } = useDebouncedRecurringTaxEstimate({
		clientId,
		address: geoData?.address,
		coords: geoData?.coords,
		lineItems: activeLineItems,
		planId: plan.id,
	});
	const { data: vehicles = [] } = useVehiclesQuery("active");
	const step1Errors = useMemo((): FieldErrors => {
		const out: FieldErrors = {};
		if (!getValue("name").trim()) out.name = "Required";
		if (!clientId.trim()) out.client_id = "Required";
		if (!getValue("priority")) out.priority = "Required";
		if (!getValue("description").trim()) out.description = "Required";
		if (!geoData?.address) out.address = "Required";
		return out;
	}, [getValue, clientId, geoData]);
	const step2Errors = useMemo(
		() =>
			scheduleErrors({
				frequency: getValue("frequency"),
				selectedWeekdays: getValue("selectedWeekdays"),
				monthDay: getValue("monthDay"),
				month: getValue("month"),
				generationWindow: getValue("generationWindow"),
				minAdvance: getValue("minAdvance"),
			}),
		[getValue]
	);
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
		currentStep,
		visitedSteps,
		goNext,
		goBack,
		goToStep,
		reset: resetWizard,
	} = useStepWizard<Step>({ totalSteps: 5 as Step, initialStep: 1 as Step });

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
	const timeErrors = useMemo(
		() => ({ ...ruleTimeErrors(zodFieldErrors(errors)), ...shownErrors }),
		[errors, shownErrors]
	);

	const isDirtyString = useCallback(
		(field: string): boolean => isDirty(field as keyof FormFields),
		[isDirty]
	);

	const undoFieldString = useCallback(
		(field: string): void => undoField(field as keyof FormFields),
		[undoField]
	);

	useEffect(() => {
		if (isModalOpen && plan) {
			resetWizard();
			resetValidation();

			const ruleData = plan.rules?.length
				? plan.rules[0]
				: {
						frequency: "daily" as RecurringFrequency,
						interval: 1,
						by_weekday: [],
						by_month_day: null,
						by_month: null,
					};

			setOriginals({
				name: plan.name ?? "",
				description: plan.description ?? "",
				priority: plan.priority as Priority,
				startDate: new Date(plan.starts_at),
				endDate: plan.ends_at ? new Date(plan.ends_at) : null,
				generationWindow: plan.generation_window_days || 30,
				minAdvance: plan.min_advance_days || 1,
				frequency: (ruleData.frequency as RecurringFrequency) || "daily",
				interval: ruleData.interval || 1,
				selectedWeekdays:
					(ruleData.by_weekday?.map(
						(wd) => wd.weekday
					) as Weekday[]) || [],
				monthDay: toNumberOrEmpty(ruleData.by_month_day),
				month: toNumberOrEmpty(ruleData.by_month),
				billingConfig: (() => {
					const sched = plan.invoice_schedule;
					return {
						...defaultBillingConfigState,
						billingBasis: plan.billing_mode === "none" ? "none" : ((sched?.billing_basis ?? "visit_actuals") as BillingConfigState["billingBasis"]),
						fixedAmount: sched?.fixed_amount != null ? String(sched.fixed_amount) : "",
						invoiceTrigger: plan.invoice_timing === "manual" ? "manual" : plan.invoice_timing === "on_schedule_date" ? "on_schedule" : "on_completion",
						scheduleFrequency: (sched?.frequency && sched.frequency !== "on_visit_completion" ? sched.frequency : "monthly") as BillingConfigState["scheduleFrequency"],
						dayOfMonth: sched?.day_of_month ?? 1,
						dayOfWeek: (sched?.day_of_week ?? "MO") as BillingConfigState["dayOfWeek"],
						generateDaysBefore: sched?.generate_days_before ?? 0,
						paymentTermsDays: sched?.payment_terms_days ?? 30,
						memoTemplate: sched?.memo_template ?? "",
					};
				})(),
			});

			setClientId(plan.client_id);
			setDefaultTechnicianId(plan.default_technician_id ?? "");
			setApplyToScheduledVisits(true);
			const normalizedCoords = normalizeCoords(plan.coords);
			setGeoData(
				plan.address
					? ({ address: plan.address, coords: normalizedCoords } as GeocodeResult)
					: undefined
			);

			setLineItems(
				plan.line_items?.map((item) => ({
					id: crypto.randomUUID(),
					entity_line_item_id: item.id,
					name: item.name,
					description: item.description || "",
					quantity: Number(item.quantity),
					unit_price: Number(item.unit_price),
					item_type: (item.item_type || "") as LineItemType | "",
					total: Number(item.quantity) * Number(item.unit_price),
					inventory_item_id: item.inventory_item_id ?? null,
					taxable: item.taxable ?? true,
					tax_group_id: item.tax_group_id ?? null,
					disposition: item.disposition ?? null,
					disposition_vehicle_id: item.disposition_vehicle_id ?? null,
					isNew: false,
					isDeleted: false,
				})) || []
			);

			const rule = plan.rules?.[0];
			setTimeConstraintsState({
				arrivalConstraint: (rule?.arrival_constraint ||
					"anytime") as ArrivalConstraint,
				finishConstraint: (rule?.finish_constraint ||
					"when_done") as FinishConstraint,
				arrivalTime: parseHHMMToDate(rule?.arrival_time),
				arrivalWindowStart: parseHHMMToDate(rule?.arrival_window_start),
				arrivalWindowEnd: parseHHMMToDate(rule?.arrival_window_end),
				finishTime: parseHHMMToDate(rule?.finish_time),
			});

			setErrors(null);
			setSubmitError(null);
		}
	}, [isModalOpen, plan, resetWizard, setLineItems, setOriginals, resetValidation]);

	const handleChangeAddress = (result: GeocodeResult) =>
		setGeoData({ address: result.address, coords: result.coords });

	const handleClearAddress = () => setGeoData(undefined);

	const toggleWeekday = useCallback(
		(weekday: Weekday) => {
			const current = getValue("selectedWeekdays");
			updateField(
				"selectedWeekdays",
				current.includes(weekday)
					? current.filter((d) => d !== weekday)
					: [...current, weekday]
			);
		},
		[getValue, updateField]
	);

	const formatTimeString = (date: Date | null): string | null => {
		if (!date) return null;
		return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
	};

	const linesChanged = useMemo(() => {
		const sig = (l: {
			id?: string;
			name: string;
			description?: string | null;
			quantity: number | string;
			unit_price: number | string;
			item_type?: string | null;
			taxable?: boolean | null;
			tax_group_id?: string | null;
			inventory_item_id?: string | null;
			disposition?: string | null;
			disposition_vehicle_id?: string | null;
		}) =>
			JSON.stringify([
				l.id ?? null,
				l.name,
				l.description || "",
				Number(l.quantity),
				Number(l.unit_price),
				l.item_type || "",
				l.taxable ?? true,
				l.tax_group_id ?? null,
				l.inventory_item_id ?? null,
				l.disposition ?? null,
				l.disposition_vehicle_id ?? null,
			]);
		const now = activeLineItems
			.filter((item) => item.name.trim() !== "" && item.quantity > 0)
			.map((item) => sig({ ...item, id: (item as EditableLineItem).entity_line_item_id }));
		const before = (plan.line_items ?? []).map((item) => sig(item));
		return JSON.stringify(now) !== JSON.stringify(before);
	}, [activeLineItems, plan.line_items]);

	const invokeUpdate = async () => {
		if (isLoading) return;

		const preparedLineItems = activeLineItems
			.filter((item) => item.name.trim() !== "" && item.quantity > 0)
			.map((item, index) => ({
				// Without the id the server deletes and recreates every line instead of
				// updating in place.
				id: (item as EditableLineItem).entity_line_item_id,
				name: item.name,
				description: item.description || undefined,
				quantity: Number(item.quantity),
				unit_price: Number(item.unit_price),
				item_type: (item.item_type || undefined) as
					| LineItemType
					| undefined,
				sort_order: index,
				// Lines carry their id, so the backend updates in place and keeps
				// omitted keys; an explicit null clears. New lines need these on create.
				inventory_item_id: item.inventory_item_id ?? null,
				...lineTaxPayload(item),
				disposition: item.disposition ?? null,
				disposition_vehicle_id: item.disposition_vehicle_id ?? null,
			}));

		const preparedRule = {
			frequency: getValue("frequency"),
			interval: Number(getValue("interval")),
			by_weekday:
				getValue("selectedWeekdays").length > 0
					? getValue("selectedWeekdays")
					: undefined,
			by_month_day:
				getValue("monthDay") !== ""
					? Number(getValue("monthDay"))
					: undefined,
			by_month: getValue("month") !== "" ? Number(getValue("month")) : undefined,
			arrival_constraint: timeConstraintsState?.arrivalConstraint || "anytime",
			finish_constraint: timeConstraintsState?.finishConstraint || "when_done",
			arrival_time:
				timeConstraintsState?.arrivalConstraint === "at"
					? formatTimeString(timeConstraintsState.arrivalTime)
					: null,
			arrival_window_start:
				timeConstraintsState?.arrivalConstraint === "between"
					? formatTimeString(timeConstraintsState.arrivalWindowStart)
					: null,
			arrival_window_end:
				timeConstraintsState?.arrivalConstraint === "between" ||
				timeConstraintsState?.arrivalConstraint === "by"
					? formatTimeString(timeConstraintsState.arrivalWindowEnd)
					: null,
			finish_time:
				timeConstraintsState?.finishConstraint === "at" ||
				timeConstraintsState?.finishConstraint === "by"
					? formatTimeString(timeConstraintsState.finishTime)
					: null,
		};

		// The start and end dates shape the slots too, so moving either resends the
		// rule; otherwise an unchanged rule would regenerate every planned date.
		const endDate = getValue("endDate");
		const scheduleChanged =
			ruleChanged(preparedRule, plan.rules?.[0]) ||
			getValue("startDate").getTime() !== new Date(plan.starts_at).getTime() ||
			(endDate?.getTime() ?? null) !==
				(plan.ends_at ? new Date(plan.ends_at).getTime() : null);

		const updatedPlan: UpdateRecurringPlanInput = {
			name: getValue("name").trim(),
			address: geoData?.address || "",
			coords: geoData?.coords,
			description: getValue("description").trim(),
			priority: getValue("priority"),
			starts_at: getValue("startDate").toISOString(),
			ends_at: getValue("endDate")
				? getValue("endDate")!.toISOString()
				: undefined,
			default_technician_id: defaultTechnicianId || null,
			...(linesChanged && { apply_to_scheduled_visits: applyToScheduledVisits }),
			generation_window_days: Number(getValue("generationWindow")),
			min_advance_days: Number(getValue("minAdvance")),
			billing_mode: getValue("billingConfig").billingBasis === "none" ? "none" : getValue("billingConfig").billingBasis === "fixed_amount" ? "subscription" : "per_visit",
			invoice_timing: getValue("billingConfig").invoiceTrigger === "on_completion" ? "on_completion" : getValue("billingConfig").invoiceTrigger === "on_schedule" ? "on_schedule_date" : "manual",
			auto_invoice: getValue("billingConfig").invoiceTrigger !== "manual" && getValue("billingConfig").billingBasis !== "none",
			invoice_schedule: getValue("billingConfig").billingBasis !== "none" ? {
				billing_basis: getValue("billingConfig").billingBasis as "visit_actuals" | "fixed_amount",
				fixed_amount: getValue("billingConfig").billingBasis === "fixed_amount" ? Number(getValue("billingConfig").fixedAmount) || 0 : undefined,
				frequency: getValue("billingConfig").invoiceTrigger === "on_schedule" ? getValue("billingConfig").scheduleFrequency : "on_visit_completion",
				day_of_month: ["monthly", "quarterly"].includes(getValue("billingConfig").scheduleFrequency) && getValue("billingConfig").invoiceTrigger === "on_schedule" ? getValue("billingConfig").dayOfMonth : undefined,
				day_of_week: ["weekly", "biweekly"].includes(getValue("billingConfig").scheduleFrequency) && getValue("billingConfig").invoiceTrigger === "on_schedule" ? getValue("billingConfig").dayOfWeek : undefined,
				generate_days_before: getValue("billingConfig").generateDaysBefore,
				payment_terms_days: getValue("billingConfig").paymentTermsDays,
				auto_send: plan.invoice_schedule?.auto_send ?? false,
				memo_template: getValue("billingConfig").memoTemplate || undefined,
			} : undefined,
			...(scheduleChanged && { rule: preparedRule }),
			// Sending lines re-stamps them onto scheduled visits, wiping per-visit edits.
			...(linesChanged && { line_items: preparedLineItems }),
		};

		const parseResult = UpdateRecurringPlanSchema.safeParse(updatedPlan);
		if (!parseResult.success) {
			setErrors(parseResult.error);
			console.error("Validation errors:", parseResult.error);
			const errorStep = stepForRecurringPlanErrors(parseResult.error);
			if (errorStep) goToStep(errorStep as Step);
			focusFirstInvalid();
			return;
		}

		setErrors(null);
		setSubmitError(null);
		try {
			const saved = await updateMutation.mutateAsync({
				jobId: plan.job_container?.id || plan.id,
				updates: updatedPlan,
			});
			if (linesChanged && applyToScheduledVisits) {
				if (saved?.updated_visits)
					toast.success(
						`Updated ${saved.updated_visits} scheduled ${saved.updated_visits === 1 ? "visit" : "visits"}`
					);
				if (saved?.skipped_visits)
					toast.warning(
						`${saved.skipped_visits} ${saved.skipped_visits === 1 ? "visit kept its" : "visits kept their"} old price because parts were already used or ordered`
					);
			}
			setIsModalOpen(false);
		} catch (error) {
			console.error("Failed to update recurring plan:", error);
			setSubmitError(errorMessage(error, "Couldn't save the plan. Try again."));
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
								Plan Name
							</FieldLabel>
							<div className="relative min-w-0">
								<input
									id={`${fid}-name`}
									aria-invalid={!!fe.name}
									aria-describedby={describedBy(
										`${fid}-name-msg`,
										fe.name
									)}
									type="text"
									placeholder="Plan Name"
									value={getValue("name")}
									onChange={(e) =>
										updateField(
											"name",
											e.target
												.value
										)
									}
									className={`border border-border px-2.5 h-[34px] w-full rounded bg-base text-text-primary placeholder:text-faint text-sm lg:text-base focus:border-primary focus:outline-none transition-colors pr-8 min-w-0 ${fe.name ? FIELD_INVALID : ""}`}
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

						{/* Client + Priority */}
						<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
							<div className="min-w-0">
								<label className="block mb-0.5 lg:mb-1 text-xs font-medium text-text-tertiary uppercase tracking-wider">
									Client
								</label>
								<div className="border border-border px-2.5 h-[34px] w-full rounded bg-surface/50 text-text-tertiary text-sm flex items-center min-w-0 truncate">
									{plan.client?.name ||
										fallbackClient?.name ||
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
							<div className="relative min-w-0">
								<textarea
									id={`${fid}-description`}
									aria-invalid={!!fe.description}
									aria-describedby={describedBy(
										`${fid}-description-msg`,
										fe.description
									)}
									placeholder="Plan Description"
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
									className={`${TEXTAREA} h-14 lg:h-20 xl:h-24 pr-8 placeholder:text-faint ${fe.description ? FIELD_INVALID : ""}`}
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
						mode="edit"
						timezone={plan.timezone}
						technicians={technicians}
						defaultTechnicianId={defaultTechnicianId}
						onDefaultTechnicianChange={setDefaultTechnicianId}
						startDate={getValue("startDate")}
						endDate={getValue("endDate")}
						generationWindow={getValue("generationWindow")}
						minAdvance={getValue("minAdvance")}
						frequency={getValue("frequency")}
						interval={getValue("interval")}
						selectedWeekdays={getValue("selectedWeekdays")}
						monthDay={getValue("monthDay")}
						month={getValue("month")}
						originalStartDate={fields.startDate.originalValue}
						originalEndDate={fields.endDate.originalValue}
						onStartDateChange={(date) =>
							updateField("startDate", date || new Date())
						}
						onEndDateChange={(date) =>
							updateField("endDate", date)
						}
						onGenerationWindowChange={(val) =>
							updateField("generationWindow", val)
						}
						onMinAdvanceChange={(val) =>
							updateField("minAdvance", val)
						}
						onFrequencyChange={(val) =>
							updateField("frequency", val)
						}
						onIntervalChange={(val) =>
							updateField("interval", val)
						}
						onToggleWeekday={toggleWeekday}
						onMonthDayChange={(val) =>
							updateField("monthDay", val)
						}
						onMonthChange={(val) => updateField("month", val)}
						isDirty={isDirtyString}
						onUndo={undoFieldString}
						isLoading={isLoading}
						errors={errors}
						stepErrors={shownErrors}
					/>
				);

			case 3:
				return (
					<div className="space-y-2 lg:space-y-3 min-w-0 pt-2">
						<TimeConstraints
							mode="edit"
							initialArrivalConstraint={
								timeConstraintsState?.arrivalConstraint
							}
							initialFinishConstraint={
								timeConstraintsState?.finishConstraint
							}
							initialArrivalTime={
								timeConstraintsState?.arrivalTime ||
								null
							}
							initialArrivalWindowStart={
								timeConstraintsState?.arrivalWindowStart ||
								null
							}
							initialArrivalWindowEnd={
								timeConstraintsState?.arrivalWindowEnd ||
								null
							}
							initialFinishTime={
								timeConstraintsState?.finishTime ||
								null
							}
							onStateChange={setTimeConstraintsState}
							isLoading={isLoading}
							errors={timeErrors}
						/>
					</div>
				);

			case 4:
				return (
					<div className="min-w-0 flex flex-col">
						<LineItemsSection
							errors={fe}
							inventoryItems={inventoryItems}
							onLinkInventory={setLineItemInventoryItem}
							showDisposition
							vehicles={vehicles}
							onDispositionChange={setLineItemDisposition}
							taxGroups={taxGroups}
							onTaxChange={setLineItemTaxGroup}
							autoMode={autoMode}
							lineItems={activeLineItems}
							isLoading={isLoading}
							onAdd={addLineItem}
							onRemove={removeLineItem}
							onUpdate={updateLineItem}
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
						{linesChanged && (
						<label className="mt-3 flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
							<input
								type="checkbox"
								checked={applyToScheduledVisits}
								onChange={(e) => setApplyToScheduledVisits(e.target.checked)}
								disabled={isLoading}
								className="w-3.5 h-3.5 rounded bg-surface-inset border-border-strong accent-primary flex-shrink-0"
							/>
							Also update scheduled visits that haven't started
						</label>
						)}
					</div>
				);

			case 5:
				return (
					<div className="space-y-2 min-w-0">
						<BillingConfiguration
							state={getValue("billingConfig")}
							onChange={(updates) =>
								updateField("billingConfig", { ...getValue("billingConfig"), ...updates })
							}
							isLoading={isLoading}
							errors={errors}
						/>
					</div>
				);

			default:
				return null;
		}
	}, [
		currentStep,
		getValue,
		updateField,
		undoField,
		isDirty,
		isDirtyString,
		undoFieldString,
		isLoading,
		errors,
		plan,
		fallbackClient,
		geoData,
		fields,
		toggleWeekday,
		timeConstraintsState,
		activeLineItems,
		addLineItem,
		removeLineItem,
		updateLineItem,
		subtotal,
		dirtyLineItemFields,
		undoLineItemField,
		clearLineItemField,
		inventoryItems,
		setLineItemInventoryItem,
		vehicles,
		setLineItemDisposition,
		setLineItemTaxGroup,
		taxGroups,
		autoMode,
		taxEstimate,
		fe,
		fid,
		timeErrors,
		technicians,
		defaultTechnicianId,
		applyToScheduledVisits,
		linesChanged, shownErrors,
	]);

	return (
		<FormWizardContainer<Step>
			footerError={submitError}
			title="Edit Recurring Plan"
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
			submitLabel="Save Changes"
			isEditMode={true}
		>
			<div ref={stepBodyRef} className="contents">
				{stepContent}
			</div>
		</FormWizardContainer>
	);
};

export default EditRecurringPlan;
