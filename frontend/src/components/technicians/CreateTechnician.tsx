import { useState, useEffect, useMemo, useCallback, useId } from "react";
import { Link } from "react-router-dom";
import { isAxiosError } from "axios";
import { CreateTechnicianSchema, type CreateTechnicianInput } from "../../types/technicians";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import PasswordSetField from "../ui/forms/PasswordSetField";
import DatePicker from "../ui/DatePicker";
import { useOrgRolesQuery } from "../../hooks/useOrgRoles";
import { FormErrorBanner } from "../ui/forms/FormErrorBanner";
import { FIELD_INVALID, FieldLabel, describedBy } from "../ui/forms/FormField";
import { useRevealedErrors, zodFieldErrors } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import { usePermission } from "../../hooks/usePermission";
import { INPUT, LABEL } from "../ui/forms/fieldStyles";
import Dropdown from "../ui/Dropdown";

interface CreateTechnicianProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	createTechnician: (input: CreateTechnicianInput) => Promise<string>;
}

const CreateTechnician = ({
	isModalOpen,
	setIsModalOpen,
	createTechnician,
}: CreateTechnicianProps) => {
	const fid = useId();
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [phone, setPhone] = useState("");
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [status] = useState<CreateTechnicianInput["status"]>("Available");
	const [hireDate, setHireDate] = useState<Date>(new Date());
	const [password, setPassword] = useState("");
	const [choosePassword, setChoosePassword] = useState(false);
	const [organizationRoleId, setOrganizationRoleId] = useState<string | null>(null);
	const [costRate, setCostRate] = useState("");
	const [isLoading, setIsLoading] = useState(false);

	const { data: roles } = useOrgRolesQuery();
	const technicianRoles = useMemo(
		() => (roles ?? []).filter((r) => r.base_tier === "technician"),
		[roles]
	);

	useEffect(() => {
		if (isModalOpen && technicianRoles.length > 0 && organizationRoleId === null) {
			const defaultRole = technicianRoles.find((r) => r.is_default);
			if (defaultRole) setOrganizationRoleId(defaultRole.id);
		}
	}, [isModalOpen, technicianRoles]);

	const [submitError, setSubmitError] = useState<string | null>(null);
	const [seatLimit, setSeatLimit] = useState(false);
	const canRequestSeats = usePermission("manage_organization");
	const canManageRoles = usePermission("manage_roles");

	const newTechnician = useMemo<CreateTechnicianInput>(
		() => ({
			name: name.trim(),
			email: email.trim(),
			phone: phone.trim(),
			password: choosePassword ? password.trim() : undefined,
			title: title.trim(),
			description: description.trim(),
			organization_role_id: organizationRoleId,
			cost_rate: costRate.trim() === "" ? null : Number(costRate),
			status,
			hire_date: hireDate,
		}),
		[
			name,
			email,
			phone,
			choosePassword,
			password,
			title,
			description,
			organizationRoleId,
			costRate,
			status,
			hireDate,
		]
	);
	const fieldErrors = useMemo(() => {
		const parsed = CreateTechnicianSchema.safeParse(newTechnician);
		return parsed.success ? {} : zodFieldErrors(parsed.error);
	}, [newTechnician]);
	const { shown: errors, attempt, reset: resetErrors } = useRevealedErrors(fieldErrors);

	const resetForm = useCallback(() => {
		setName("");
		setEmail("");
		setPhone("");
		setTitle("");
		setDescription("");
		setHireDate(new Date());
		resetErrors();
		setPassword("");
		setChoosePassword(false);
		setOrganizationRoleId(null);
		setSubmitError(null);
		setSeatLimit(false);
		setCostRate("");
	}, [resetErrors]);

	useEffect(() => {
		if (!isModalOpen) {
			resetForm();
			setIsLoading(false);
		}
	}, [isModalOpen, resetForm]);

	const invokeCreate = async () => {
		if (isLoading) return;
		if (!attempt()) return;

		setSubmitError(null);
		setSeatLimit(false);
		setIsLoading(true);
		try {
			await createTechnician(newTechnician);
			setIsModalOpen(false);
			resetForm();
		} catch (error) {
			setSubmitError(
				errorMessage(error, "Couldn't add the technician. Try again.")
			);
			setSeatLimit(
				isAxiosError(error) &&
					error.response?.data?.error?.code === "SEAT_LIMIT_REACHED"
			);
		} finally {
			setIsLoading(false);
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
			title="Create Technician"
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={isLoading}
			isOpen={isModalOpen}
			onClose={() => setIsModalOpen(false)}
			onSubmit={invokeCreate}
			submitLabel="Create Technician"
		>
			<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
				<FormErrorBanner message={submitError} className="mb-2" />
				{seatLimit && canRequestSeats && (
					<Link
						to="/dispatch/admin?tab=entitlements&request=technicians"
						className="mb-2 inline-block text-sm text-primary hover:underline"
					>
						Request more seats
					</Link>
				)}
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

				{/* Role + Hire Date */}
				<div className="grid grid-cols-2 gap-2 lg:gap-3 min-w-0">
					{canManageRoles && (
						<div className="min-w-0">
							<label className={LABEL}>Role</label>
							<Dropdown
								value={organizationRoleId ?? ""}
								onChange={(v) => setOrganizationRoleId(
										v ||
											null
									)}
								disabled={isLoading}
								entries={
									<>
										<option value="">
											— No Role —
										</option>
										{technicianRoles.map((r) => (
											<option
												key={r.id}
												value={r.id}
											>
												{r.name}
											</option>
										))}
									</>
								}
							/>
						</div>
					)}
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

				{/* Password */}
				<PasswordSetField
					enabled={choosePassword}
					onEnabledChange={setChoosePassword}
					password={password}
					onPasswordChange={setPassword}
					disabled={isLoading}
					description="Otherwise the user sets one from their invite email"
					error={errors.password}
				/>
			</div>
		</FormWizardContainer>
	);
};

export default CreateTechnician;
