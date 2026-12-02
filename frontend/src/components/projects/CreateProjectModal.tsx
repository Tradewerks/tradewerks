import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
	CreateProjectSchema,
	type CreateProjectInput,
	type ProjectStatus,
	ProjectStatusValues,
	ProjectStatusLabels,
} from "../../types/project";
import { type Priority } from "../../types/common";
import type { GeocodeResult } from "../../types/location";
import type { Client } from "../../types/clients";
import ClientPicker from "../clients/ClientPicker";
import { useActiveDispatchersQuery } from "../../hooks/useDispatchers";
import Dropdown from "../ui/Dropdown";
import AddressForm from "../ui/AddressForm";
import DatePicker from "../ui/DatePicker";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { useStepWizard } from "../../hooks/forms/useStepWizard";
import { createStepRouter } from "../../hooks/forms/useZodStepRouting";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import {
	zodFieldErrors,
	focusFirstInvalid,
	NO_FIELD_ERRORS,
	type FieldErrors,
} from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import { useStepValidation } from "../../hooks/forms/useStepValidation";
import { PrioritySelect } from "../ui/forms/PrioritySelect";
import { INPUT, LABEL, TEXTAREA as BASE_TEXTAREA } from "../ui/forms/fieldStyles";

type Step = 1 | 2;

// Step 2's fields are optional; the schema checks their format on submit.
const VALIDATED_STEPS = [1] as const satisfies readonly Step[];

interface CreateProjectModalProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	createProject: (input: CreateProjectInput) => Promise<string>;
}

const STEPS = [
	{ id: 1 as Step, label: "Basics" },
	{ id: 2 as Step, label: "Schedule & Budget" },
];

const routeErrorToStep = createStepRouter<Step>({
	1: ["name", "client_id", "manager_dispatcher_id", "status", "priority", "description"],
	2: ["budget", "starts_at", "target_end_at", "address", "coords"],
});

const STATUS_ENTRIES = (
	<>
		{ProjectStatusValues.map((s) => (
			<option key={s} value={s}>
				{ProjectStatusLabels[s]}
			</option>
		))}
	</>
);

const TEXTAREA = `${BASE_TEXTAREA} h-14 lg:h-20 xl:h-24`;

const toUtcMidnightISO = (d: Date | null): string | undefined =>
	d
		? new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString()
		: undefined;

export default function CreateProjectModal({
	isModalOpen,
	setIsModalOpen,
	createProject,
}: CreateProjectModalProps) {
	const [projectName, setProjectName] = useState("");
	const [clientId, setClientId] = useState("");
	const [projectManager, setProjectManager] = useState("");
	const [status, setStatus] = useState<ProjectStatus>("Planning");
	const [priority, setPriority] = useState<Priority>("Medium");
	const [description, setDescription] = useState("");
	const [budget, setBudget] = useState("");
	const [startDate, setStartDate] = useState<Date | null>(null);
	const [targetEndDate, setTargetEndDate] = useState<Date | null>(null);
	const [geoData, setGeoData] = useState<GeocodeResult>();
	const [isLoading, setIsLoading] = useState(false);
	// Schema/server backstop errors from the last submit. They can't be re-checked
	// live, so editing a field clears its own. Step rules re-validate live instead.
	const [schemaErrors, setErrors] = useState<FieldErrors>(NO_FIELD_ERRORS);
	const [submitError, setSubmitError] = useState("");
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

	const { data: dispatchers } = useActiveDispatchersQuery();

	const {
		currentStep,
		visitedSteps,
		goNext,
		goBack,
		goToStep,
		reset: resetWizard,
	} = useStepWizard<Step>({ totalSteps: 2 as Step, initialStep: 1 as Step });

	const managerDropdownEntries = useMemo(() => {
		const entries = [
			<option value="" key="__unassigned">
				Unassigned
			</option>,
		];
		if (dispatchers?.length) {
			entries.push(
				...dispatchers.map((d) => (
					<option value={d.id} key={d.id}>
						{d.name}
					</option>
				))
			);
		}
		return entries;
	}, [dispatchers]);

	const step1Errors = useMemo((): FieldErrors => {
		const out: FieldErrors = {};
		if (!projectName.trim()) out.name = "Required";
		if (!clientId.trim()) out.client_id = "Required";
		if (!status) out.status = "Required";
		if (!priority) out.priority = "Required";
		return out;
	}, [projectName, clientId, status, priority]);
	const errorsForStep = useCallback(
		(step: Step): FieldErrors => (step === 1 ? step1Errors : NO_FIELD_ERRORS),
		[step1Errors]
	);

	const { shownErrors, handleNext, canGoToStep, guardSubmit, resetValidation, stepBodyRef } =
		useStepValidation<Step>({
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
		setProjectName("");
		setClientId("");
		setProjectManager("");
		setStatus("Planning");
		setPriority("Medium");
		setDescription("");
		setBudget("");
		setStartDate(null);
		setTargetEndDate(null);
		setGeoData(undefined);
		setErrors(NO_FIELD_ERRORS);
		setSubmitError("");
	}, [resetWizard, resetValidation]);

	useEffect(() => {
		if (!isModalOpen) {
			resetForm();
			setIsLoading(false);
		}
	}, [isModalOpen, resetForm]);

	const handleChangeAddress = useCallback(
		(result: GeocodeResult) => {
			setGeoData({ address: result.address, coords: result.coords });
			clearError("address");
			clearError("coords");
		},
		[clearError]
	);
	const handleClearAddress = useCallback(() => setGeoData(undefined), []);

	const handleClientPick = useCallback((client: Client) => {
		if (
			client.address &&
			Number.isFinite(client.coords?.lat) &&
			Number.isFinite(client.coords?.lon) &&
			(client.coords.lat !== 0 || client.coords.lon !== 0)
		) {
			setGeoData({
				address: client.address,
				coords: { lat: client.coords.lat, lon: client.coords.lon },
			});
		}
	}, []);

	const invokeCreate = async () => {
		if (isLoading) return;
		setSubmitError("");

		const budgetRaw = budget.trim();
		const newProject: CreateProjectInput = {
			name: projectName.trim(),
			client_id: clientId.trim(),
			description: description.trim(),
			status,
			priority,
			address: geoData?.address || undefined,
			coords: geoData?.coords,
			budget: budgetRaw === "" ? undefined : Number(budgetRaw),
			starts_at: toUtcMidnightISO(startDate),
			target_end_at: toUtcMidnightISO(targetEndDate),
			manager_dispatcher_id: projectManager || null,
		};

		const parseResult = CreateProjectSchema.safeParse(newProject);
		if (!parseResult.success) {
			setErrors(zodFieldErrors(parseResult.error));
			const errorStep = routeErrorToStep(parseResult.error);
			if (errorStep) goToStep(errorStep);
			focusFirstInvalid();
			return;
		}

		setErrors(NO_FIELD_ERRORS);
		setIsLoading(true);
		try {
			await createProject(newProject);
			setIsModalOpen(false);
			resetForm();
		} catch (error) {
			console.error("Failed to create project:", error);
			setSubmitError(
				errorMessage(error, "Failed to create project. Please try again.")
			);
		} finally {
			setIsLoading(false);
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
								error={errors.name}
								required
								className={LABEL}
							>
								Project Name
							</FieldLabel>
							<input
								id={`${fid}-name`}
								type="text"
								placeholder="e.g. Riverside Plaza — Rooftop HVAC Replacement"
								value={projectName}
								onChange={(e) => {
									setProjectName(
										e.target.value
									);
									clearError("name");
								}}
								aria-invalid={!!errors.name}
								aria-describedby={describedBy(
									`${fid}-name-msg`,
									errors.name
								)}
								className={`${INPUT} ${errors.name ? FIELD_INVALID : ""}`}
								disabled={isLoading}
							/>
						</div>

						{/* Client + Manager */}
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
										clearError(
											"client_id"
										);
									}}
									onPick={handleClientPick}
									disabled={isLoading}
									error={!!errors.client_id}
								/>
							</div>
							<div className="min-w-0">
								<FieldLabel
									htmlFor={`${fid}-manager`}
									messageId={`${fid}-manager-msg`}
									error={
										errors.manager_dispatcher_id
									}
									className={LABEL}
								>
									Project Manager
								</FieldLabel>
								<Dropdown
									id={`${fid}-manager`}
									aria-describedby={describedBy(
										`${fid}-manager-msg`,
										errors.manager_dispatcher_id
									)}
									entries={
										managerDropdownEntries
									}
									value={projectManager}
									onChange={(v) => {
										setProjectManager(
											v
										);
										clearError(
											"manager_dispatcher_id"
										);
									}}
									disabled={isLoading}
									error={
										!!errors.manager_dispatcher_id
									}
								/>
							</div>
						</div>

						{/* Status + Priority */}
						<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
							<div className="min-w-0">
								<FieldLabel
									htmlFor={`${fid}-status`}
									messageId={`${fid}-status-msg`}
									error={errors.status}
									className={LABEL}
								>
									Status
								</FieldLabel>
								<Dropdown
									id={`${fid}-status`}
									aria-describedby={describedBy(
										`${fid}-status-msg`,
										errors.status
									)}
									entries={STATUS_ENTRIES}
									value={status}
									onChange={(v) => {
										setStatus(
											v as ProjectStatus
										);
										clearError(
											"status"
										);
									}}
									disabled={isLoading}
									error={!!errors.status}
								/>
							</div>
							<PrioritySelect
								value={priority}
								onChange={(v) => {
									setPriority(v);
									clearError("priority");
								}}
								error={errors.priority}
								disabled={isLoading}
							/>
						</div>

						{/* Description */}
						<div className="min-w-0">
							<FieldLabel
								htmlFor={`${fid}-description`}
								messageId={`${fid}-description-msg`}
								error={errors.description}
								className={LABEL}
							>
								Description
							</FieldLabel>
							<textarea
								id={`${fid}-description`}
								placeholder="Scope, phasing, notes..."
								value={description}
								onChange={(e) => {
									setDescription(
										e.target.value
									);
									clearError("description");
								}}
								aria-invalid={!!errors.description}
								aria-describedby={describedBy(
									`${fid}-description-msg`,
									errors.description
								)}
								className={`${TEXTAREA} ${errors.description ? FIELD_INVALID : ""}`}
								disabled={isLoading}
							/>
						</div>
					</div>
				);
			case 2:
				return (
					<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
						{/* Address */}
						<div
							className="relative min-w-0"
							style={{ zIndex: 60 }}
						>
							<FieldLabel
								htmlFor={`${fid}-address`}
								messageId={`${fid}-address-msg`}
								error={
									errors.address ||
									errors.coords
								}
								className={LABEL}
							>
								Address
							</FieldLabel>
							<AddressForm
								id={`${fid}-address`}
								error={
									!!(
										errors.address ||
										errors.coords
									)
								}
								aria-describedby={describedBy(
									`${fid}-address-msg`,
									errors.address ||
										errors.coords
								)}
								mode={geoData ? "edit" : "create"}
								originalValue={
									geoData?.address || ""
								}
								originalCoords={geoData?.coords}
								dropdownPosition="below"
								handleChange={handleChangeAddress}
								handleClear={handleClearAddress}
							/>
						</div>

						{/* Budget + Start date */}
						<div
							className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0 relative"
							style={{ zIndex: 50 }}
						>
							<div className="min-w-0">
								<FieldLabel
									htmlFor={`${fid}-budget`}
									messageId={`${fid}-budget-msg`}
									error={errors.budget}
									className={LABEL}
								>
									Budget
								</FieldLabel>
								<input
									id={`${fid}-budget`}
									type="number"
									min="0"
									step="0.01"
									placeholder="0.00"
									value={budget}
									onChange={(e) => {
										setBudget(
											e.target
												.value
										);
										clearError(
											"budget"
										);
									}}
									aria-invalid={
										!!errors.budget
									}
									aria-describedby={describedBy(
										`${fid}-budget-msg`,
										errors.budget
									)}
									className={`${INPUT} ${errors.budget ? FIELD_INVALID : ""}`}
									disabled={isLoading}
								/>
							</div>
							<div className="min-w-0">
								<FieldLabel
									error={errors.starts_at}
									className={LABEL}
								>
									Start Date
								</FieldLabel>
								<DatePicker
									mode="create"
									value={startDate}
									onChange={(d) => {
										setStartDate(d);
										clearError(
											"starts_at"
										);
										clearError(
											"target_end_at"
										);
									}}
									align="left"
									position="below"
									portal
									disabled={isLoading}
								/>
							</div>
						</div>

						{/* Target end date */}
						<div
							className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0 relative"
							style={{ zIndex: 40 }}
						>
							<div className="min-w-0">
								<FieldLabel
									error={errors.target_end_at}
									className={LABEL}
								>
									Target End Date
								</FieldLabel>
								<DatePicker
									mode="create"
									value={targetEndDate}
									onChange={(d) => {
										setTargetEndDate(d);
										clearError(
											"target_end_at"
										);
									}}
									align="left"
									position="below"
									portal
									disabled={isLoading}
								/>
							</div>
						</div>
					</div>
				);
			default:
				return null;
		}
	}, [
		currentStep,
		projectName,
		clientId,
		projectManager,
		status,
		priority,
		description,
		budget,
		startDate,
		targetEndDate,
		geoData,
		isLoading,
		errors,
		fid,
		clearError,
		managerDropdownEntries,
		handleClientPick,
		handleChangeAddress,
		handleClearAddress,
	]);

	return (
		<FormWizardContainer<Step>
			title="Create Project"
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
			submitLabel="Create Project"
			footerError={submitError}
		>
			<div ref={stepBodyRef} className="contents">
				{stepContent}
			</div>
		</FormWizardContainer>
	);
}
