import { useState, useEffect, useMemo, useId } from "react";
import {
	CreateTechnicianSchema,
	type Technician,
	type UpdateTechnicianInput,
} from "../../types/technicians";
import { useUpdateTechnicianMutation } from "../../hooks/useTechnicians";
import { useOrgRolesQuery, useAssignOrgRoleMutation } from "../../hooks/useOrgRoles";
import { usePermission } from "../../hooks/usePermission";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { FormErrorBanner } from "../ui/forms/FormErrorBanner";
import { FIELD_INVALID, FieldLabel, describedBy } from "../ui/forms/FormField";
import { useRevealedErrors, zodFieldErrors } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import DatePicker from "../ui/DatePicker";
import Dropdown from "../ui/Dropdown";
import TechnicianPhotoField from "./TechnicianPhotoField";
import { INPUT, LABEL } from "../ui/forms/fieldStyles";

interface EditTechnicianProps {
	isOpen: boolean;
	onClose: () => void;
	technician: Technician;
}

const STATUS_ENTRIES = (
	<>
		<option value="Offline">Offline</option>
		<option value="Available">Available</option>
		<option value="Working">Working</option>
		<option value="EnRoute">En Route</option>
		<option value="OnSite">On Site</option>
		<option value="Paused">Paused</option>
		<option value="WrappingUp">Wrapping Up</option>
		<option value="HeadingBack">Heading Back</option>
		<option value="Break">Break</option>
	</>
);

const EditTechnicianSchema = CreateTechnicianSchema.pick({
	name: true,
	email: true,
	phone: true,
	title: true,
	cost_rate: true,
});

export default function EditTechnician({ isOpen, onClose, technician }: EditTechnicianProps) {
	const fid = useId();
	const [name, setName] = useState(technician.name);
	const [email, setEmail] = useState(technician.email);
	const [phone, setPhone] = useState(technician.phone);
	const [title, setTitle] = useState(technician.title);
	const [description, setDescription] = useState(technician.description || "");
	const [status, setStatus] = useState<UpdateTechnicianInput["status"]>(technician.status);
	const [hireDate, setHireDate] = useState<Date>(
		technician.hire_date ? new Date(technician.hire_date) : new Date()
	);
	const [organizationRoleId, setOrganizationRoleId] = useState<string>(
		technician.organization_role?.id ?? ""
	);
	const [costRate, setCostRate] = useState<string>(technician.cost_rate ?? "");
	const [submitError, setSubmitError] = useState<string | null>(null);

	const canManage = usePermission("manage_technicians");
	const updateTechnician = useUpdateTechnicianMutation();
	const assignRole = useAssignOrgRoleMutation();
	const { data: orgRoles } = useOrgRolesQuery();
	const technicianRoles = orgRoles?.filter((r) => r.base_tier === "technician") ?? [];

	const isLoading = updateTechnician.isPending || assignRole.isPending;

	const fieldErrors = useMemo(() => {
		const parsed = EditTechnicianSchema.safeParse({
			name: name.trim(),
			email: email.trim(),
			phone: phone.trim(),
			title: title.trim(),
			cost_rate: canManage && costRate.trim() !== "" ? Number(costRate) : null,
		});
		return parsed.success ? {} : zodFieldErrors(parsed.error);
	}, [name, email, phone, title, costRate, canManage]);
	const { shown: errors, attempt, reset: resetErrors } = useRevealedErrors(fieldErrors);

	useEffect(() => {
		if (isOpen) {
			setName(technician.name);
			setEmail(technician.email);
			setPhone(technician.phone);
			setTitle(technician.title);
			setDescription(technician.description || "");
			setStatus(technician.status);
			setHireDate(
				technician.hire_date ? new Date(technician.hire_date) : new Date()
			);
			setOrganizationRoleId(technician.organization_role?.id ?? "");
			setCostRate(technician.cost_rate ?? "");
			setSubmitError(null);
			resetErrors();
		}
	}, [isOpen, technician, resetErrors]);

	const handleSubmit = async () => {
		if (isLoading) return;
		if (!attempt()) return;
		setSubmitError(null);
		try {
			await updateTechnician.mutateAsync({
				id: technician.id,
				data: {
					name,
					email,
					phone,
					title,
					description,
					status,
					hire_date: hireDate,
					// Blank clears it back to "not set" — 0 would mean this tech is free.
					...(canManage
						? {
								cost_rate:
									costRate.trim() === ""
										? null
										: Number(costRate),
							}
						: {}),
				},
			});
			const newRoleId = organizationRoleId || null;
			if (newRoleId !== (technician.organization_role?.id ?? null)) {
				await assignRole.mutateAsync({
					user_id: technician.id,
					user_type: "technician",
					role_id: newRoleId,
				});
			}
			onClose();
		} catch (error) {
			console.error("Failed to update technician:", error);
			setSubmitError(
				errorMessage(error, "Couldn't save the technician. Try again.")
			);
		}
	};

	const inputProps = (key: string) => ({
		id: `${fid}-${key}`,
		"aria-invalid": !!errors[key],
		"aria-describedby": describedBy(`${fid}-${key}-msg`, errors[key]),
		className: `${INPUT} ${errors[key] ? FIELD_INVALID : ""}`,
	});
	const labelProps = (key: string) => ({
		htmlFor: `${fid}-${key}`,
		messageId: `${fid}-${key}-msg`,
		error: errors[key],
		className: LABEL,
	});

	return (
		<FormWizardContainer
			title="Edit Technician"
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={updateTechnician.isPending}
			isOpen={isOpen}
			onClose={onClose}
			onSubmit={handleSubmit}
			submitLabel="Save Changes"
			isEditMode
		>
			<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
				<FormErrorBanner message={submitError} className="mb-2" />
				{/* Photo uploads on its own, outside Save Changes. */}
				<div className="min-w-0">
					<span className={LABEL}>Photo</span>
					<TechnicianPhotoField technicianId={technician.id} />
				</div>

				{/* Name */}
				<div className="min-w-0">
					<FieldLabel {...labelProps("name")} required>
						Full Name
					</FieldLabel>
					<input
						type="text"
						placeholder="Full Name"
						value={name}
						onChange={(e) => setName(e.target.value)}
						disabled={isLoading}
						{...inputProps("name")}
					/>
				</div>

				{/* Email + Phone */}
				<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
					<div className="min-w-0">
						<FieldLabel {...labelProps("email")} required>
							Email
						</FieldLabel>
						<input
							type="email"
							placeholder="email@example.com"
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							disabled={isLoading}
							{...inputProps("email")}
						/>
					</div>
					<div className="min-w-0">
						<FieldLabel {...labelProps("phone")} required>
							Phone
						</FieldLabel>
						<input
							type="tel"
							placeholder="(555) 123-4567"
							value={phone}
							onChange={(e) => setPhone(e.target.value)}
							disabled={isLoading}
							{...inputProps("phone")}
						/>
					</div>
				</div>

				{/* Title */}
				<div className="min-w-0">
					<FieldLabel {...labelProps("title")} required>
						Title
					</FieldLabel>
					<input
						type="text"
						placeholder="e.g. Senior Technician"
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						disabled={isLoading}
						{...inputProps("title")}
					/>
				</div>

				{/* Description */}
				<div className="min-w-0">
					<label className={LABEL}>Description</label>
					<textarea
						placeholder="Brief description or notes..."
						value={description}
						onChange={(e) => setDescription(e.target.value)}
						className="border border-border px-2.5 py-1.5 lg:py-2 w-full h-14 lg:h-20 xl:h-24 rounded bg-base text-primary text-sm lg:text-base resize-none focus:border-primary focus:outline-none transition-colors min-w-0"
						disabled={isLoading}
					/>
				</div>

				{/* Permission Role */}
				<div className="min-w-0">
					<label className={LABEL}>Permission Role</label>
					<Dropdown
						value={organizationRoleId}
						onChange={(v) => setOrganizationRoleId(v)}
						disabled={isLoading}
						entries={
							<>
								<option value="">— No Role —</option>
								{technicianRoles.map((r) => (
									<option key={r.id} value={r.id}>
										{r.name}
									</option>
								))}
							</>
						}
					/>
				</div>

				{/* Cost Rate */}
				{canManage && (
					<div className="min-w-0">
						<FieldLabel {...labelProps("cost_rate")}>
							Hourly Cost
						</FieldLabel>
						<input
							type="number"
							step="any"
							min="0"
							placeholder="Not set"
							value={costRate}
							onChange={(e) =>
								setCostRate(e.target.value)
							}
							disabled={isLoading}
							{...inputProps("cost_rate")}
						/>
						<p className="mt-0.5 text-xs text-text-tertiary">
							Fully-burdened hourly cost (wage + tax +
							benefits). Not the billing rate.
						</p>
					</div>
				)}

				{/* Status + Hire Date */}
				<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
					<div className="min-w-0">
						<label className={LABEL}>Status</label>
						<Dropdown
							entries={STATUS_ENTRIES}
							value={status}
							onChange={(v) =>
								setStatus(
									v as UpdateTechnicianInput["status"]
								)
							}
							disabled={isLoading}
						/>
					</div>
					<div className="min-w-0">
						<label className={LABEL}>Hire Date</label>
						<DatePicker
							portal
							value={hireDate}
							onChange={(d) =>
								setHireDate(d ?? new Date())
							}
							disabled={isLoading}
							required
						/>
					</div>
				</div>
			</div>
		</FormWizardContainer>
	);
}
