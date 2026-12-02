import ClientPicker from "../clients/ClientPicker";
import { useActiveDispatchersQuery } from "../../hooks/useDispatchers";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { errorMessage } from "../../util/util";
import {
	type Project,
	type UpdateProjectInput,
	type ProjectStatus,
	ProjectStatusValues,
	ProjectStatusLabels,
	UpdateProjectSchema,
} from "../../types/project";
import { useState, useMemo, useEffect, useId, useCallback } from "react";
import { type Priority } from "../../types/common";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import {
	zodFieldErrors,
	focusFirstInvalid,
	NO_FIELD_ERRORS,
	type FieldErrors,
} from "../ui/forms/formErrors";
import { PrioritySelect } from "../ui/forms/PrioritySelect";
import { INPUT, LABEL } from "../ui/forms/fieldStyles";
import Dropdown from "../ui/Dropdown";

interface projectProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	project: Project;
	updateProject: (input: UpdateProjectInput) => Promise<string>;
}

const toDateInput = (d: Date | string | null | undefined) =>
	d ? new Date(d).toISOString().split("T")[0] : "";

const toNumberInput = (n: number | null | undefined) =>
	n === null || n === undefined ? "" : String(Number(n));

export default function EditProjectModal({
	isModalOpen,
	setIsModalOpen,
	project,
	updateProject,
}: projectProps) {
	const [projectName, setProjectName] = useState(project.name ?? "");
	const [client, setClient] = useState(project.client_id ?? "");
	const [projectManager, setProjectManager] = useState(project.manager_dispatcher_id ?? "");
	const [status, setStatus] = useState<ProjectStatus>(project.status ?? "Planning");
	const [priority, setPriority] = useState<Priority>(project.priority ?? "Medium");
	const [budget, setBudget] = useState(toNumberInput(project.budget));
	const [startDate, setStartDate] = useState(toDateInput(project.starts_at));
	const [targetEndDate, setTargetEndDate] = useState(toDateInput(project.target_end_at));
	const [address, setAddress] = useState(project.address ?? "");
	const [description, setDescription] = useState(project.description ?? "");
	const [isLoading, setIsLoading] = useState(false);
	const [errors, setErrors] = useState<FieldErrors>(NO_FIELD_ERRORS);
	const [submitError, setSubmitError] = useState("");
	const fid = useId();
	// Errors appear on submit; editing a field clears its own so fixed fields go quiet.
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
	const dispatcherList = useMemo(() => dispatchers ?? [], [dispatchers]);

	const isFormValid = useMemo(
		() => !!(projectName.trim() && client.trim()),
		[projectName, client]
	);

	useEffect(() => {
		if (!isModalOpen) return;
		setProjectName(project.name ?? "");
		setClient(project.client_id ?? "");
		setProjectManager(project.manager_dispatcher_id ?? "");
		setStatus(project.status ?? "Planning");
		setPriority(project.priority ?? "Medium");
		setBudget(toNumberInput(project.budget));
		setStartDate(toDateInput(project.starts_at));
		setTargetEndDate(toDateInput(project.target_end_at));
		setAddress(project.address ?? "");
		setDescription(project.description ?? "");
		setErrors(NO_FIELD_ERRORS);
		setSubmitError("");
	}, [isModalOpen, project]);

	const invokeUpdate = async () => {
		if (isLoading || !isFormValid) return;
		setSubmitError("");
		setErrors(NO_FIELD_ERRORS);

		const input: UpdateProjectInput = {
			name: projectName.trim(),
			client_id: client,
			description: description.trim(),
			status,
			priority,
			address: address.trim(),
			budget: budget.trim() ? Number(budget) : null,
			starts_at: startDate ? new Date(startDate).toISOString() : null,
			target_end_at: targetEndDate ? new Date(targetEndDate).toISOString() : null,
			manager_dispatcher_id: projectManager || null,
		};

		const parseResult = UpdateProjectSchema.safeParse(input);
		if (!parseResult.success) {
			setErrors(zodFieldErrors(parseResult.error));
			focusFirstInvalid();
			return;
		}

		setIsLoading(true);
		try {
			const err = await updateProject(input);
			if (err) {
				setSubmitError(err);
				return;
			}
			setIsModalOpen(false); // reopening re-seeds from the refreshed project
		} catch (e) {
			setSubmitError(errorMessage(e, "Failed to update project"));
		} finally {
			setIsLoading(false);
		}
	};

	const formContent = useMemo(
		() => (
			<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
				{/* Name */}
				<div className="min-w-0">
					<FieldLabel
						htmlFor={`${fid}-name`}
						messageId={`${fid}-name-msg`}
						error={errors.name}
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
							setProjectName(e.target.value);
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
							className={LABEL}
						>
							Client
						</FieldLabel>
						<ClientPicker
							value={client}
							onChange={(v) => {
								setClient(v);
								clearError("client_id");
							}}
							placeholder="Select a client…"
							disabled={isLoading}
							error={!!errors.client_id}
						/>
					</div>
					<div className="min-w-0">
						<label className={LABEL}>Project Manager</label>
						<Dropdown
							value={projectManager}
							onChange={(v) => setProjectManager(v)}
							disabled={isLoading}
							entries={
								<>
									<option value="">Unassigned</option>
									{dispatcherList.map((d) => (
										<option key={d.id} value={d.id}>
											{d.name}
										</option>
									))}
								</>
							}
						/>
					</div>
				</div>

				{/* Status + Priority */}
				<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
					<div className="min-w-0">
						<label className={LABEL}>Status</label>
						<Dropdown
							value={status}
							onChange={(v) => setStatus(
									v as ProjectStatus
								)}
							disabled={isLoading}
							entries={
								<>
									{ProjectStatusValues.map((s) => (
										<option key={s} value={s}>
											{ProjectStatusLabels[s]}
										</option>
									))}
								</>
							}
						/>
					</div>
					<PrioritySelect
						value={priority}
						onChange={setPriority}
						error={errors.priority}
						disabled={isLoading}
					/>
				</div>

				{/* Budget + Start date */}
				<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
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
								setBudget(e.target.value);
								clearError("budget");
							}}
							aria-invalid={!!errors.budget}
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
							htmlFor={`${fid}-start`}
							messageId={`${fid}-start-msg`}
							error={errors.starts_at}
							className={LABEL}
						>
							Start Date
						</FieldLabel>
						<input
							id={`${fid}-start`}
							type="date"
							value={startDate}
							onChange={(e) => {
								setStartDate(e.target.value);
								clearError("starts_at");
								clearError("target_end_at");
							}}
							aria-invalid={!!errors.starts_at}
							aria-describedby={describedBy(
								`${fid}-start-msg`,
								errors.starts_at
							)}
							className={`${INPUT} ${errors.starts_at ? FIELD_INVALID : ""}`}
							disabled={isLoading}
						/>
					</div>
				</div>

				{/* Target end date */}
				<div className="min-w-0">
					<FieldLabel
						htmlFor={`${fid}-end`}
						messageId={`${fid}-end-msg`}
						error={errors.target_end_at}
						className={LABEL}
					>
						Target End Date
					</FieldLabel>
					<input
						id={`${fid}-end`}
						type="date"
						value={targetEndDate}
						onChange={(e) => {
							setTargetEndDate(e.target.value);
							clearError("target_end_at");
						}}
						aria-invalid={!!errors.target_end_at}
						aria-describedby={describedBy(
							`${fid}-end-msg`,
							errors.target_end_at
						)}
						className={`${INPUT} ${errors.target_end_at ? FIELD_INVALID : ""}`}
						disabled={isLoading}
					/>
				</div>

				{/* Address */}
				<div className="min-w-0">
					<FieldLabel
						htmlFor={`${fid}-address`}
						messageId={`${fid}-address-msg`}
						error={errors.address}
						className={LABEL}
					>
						Address
					</FieldLabel>
					<input
						id={`${fid}-address`}
						type="text"
						placeholder="Site address"
						value={address}
						onChange={(e) => {
							setAddress(e.target.value);
							clearError("address");
						}}
						aria-invalid={!!errors.address}
						aria-describedby={describedBy(
							`${fid}-address-msg`,
							errors.address
						)}
						className={`${INPUT} ${errors.address ? FIELD_INVALID : ""}`}
						disabled={isLoading}
					/>
				</div>

				{/* Description */}
				<div className="min-w-0">
					<label className={LABEL}>Description</label>
					<textarea
						placeholder="Scope, phasing, notes..."
						value={description}
						onChange={(e) => setDescription(e.target.value)}
						className="border border-border px-2.5 py-1.5 lg:py-2 w-full h-14 lg:h-20 xl:h-24 rounded bg-base text-primary text-sm lg:text-base resize-none focus:border-primary focus:outline-none transition-colors min-w-0"
						disabled={isLoading}
					/>
				</div>
			</div>
		),
		[
			projectName,
			client,
			projectManager,
			status,
			priority,
			budget,
			startDate,
			targetEndDate,
			address,
			description,
			isLoading,
			errors,
			fid,
			clearError,
			dispatcherList,
		]
	);

	return (
		<FormWizardContainer
			title={`Edit ${project.project_number}`}
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={isLoading}
			isOpen={isModalOpen}
			onClose={() => setIsModalOpen(false)}
			onSubmit={invokeUpdate}
			submitLabel="Save Changes"
			footerError={submitError}
		>
			{formContent}
		</FormWizardContainer>
	);
}
