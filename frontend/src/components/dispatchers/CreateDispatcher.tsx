import { useState, useEffect, useMemo, useCallback, useId } from "react";
import { Link } from "react-router-dom";
import { isAxiosError } from "axios";
import { CreateDispatcherSchema, type CreateDispatcherInput } from "../../types/dispatchers";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import PasswordSetField from "../ui/forms/PasswordSetField";
import { useOrgRolesQuery } from "../../hooks/useOrgRoles";
import { FormErrorBanner } from "../ui/forms/FormErrorBanner";
import { FIELD_INVALID, FieldLabel, describedBy } from "../ui/forms/FormField";
import { useRevealedErrors, zodFieldErrors } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import { usePermission } from "../../hooks/usePermission";
import { INPUT, LABEL } from "../ui/forms/fieldStyles";
import Dropdown from "../ui/Dropdown";

interface CreateDispatcherProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	createDispatcher: (input: CreateDispatcherInput) => Promise<string>;
}

const CreateDispatcher = ({
	isModalOpen,
	setIsModalOpen,
	createDispatcher,
}: CreateDispatcherProps) => {
	const fid = useId();
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [phone, setPhone] = useState("");
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [organizationRoleId, setOrganizationRoleId] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [password, setPassword] = useState("");
	const [choosePassword, setChoosePassword] = useState(false);

	const { data: roles } = useOrgRolesQuery();
	const dispatcherRoles = useMemo(
		() => (roles ?? []).filter((r) => r.base_tier === "dispatcher"),
		[roles]
	);

	useEffect(() => {
		if (isModalOpen && dispatcherRoles.length > 0 && organizationRoleId === null) {
			const defaultRole = dispatcherRoles.find((r) => r.is_default);
			if (defaultRole) setOrganizationRoleId(defaultRole.id);
		}
	}, [isModalOpen, dispatcherRoles, organizationRoleId]);

	const [submitError, setSubmitError] = useState<string | null>(null);
	const [seatLimit, setSeatLimit] = useState(false);
	const canRequestSeats = usePermission("manage_organization");
	const canManageRoles = usePermission("manage_roles");

	const newDispatcher = useMemo<CreateDispatcherInput>(
		() => ({
			name: name.trim(),
			email: email.trim(),
			phone: phone.trim(),
			password: choosePassword ? password.trim() : undefined,
			title: title.trim(),
			description: description.trim(),
			organization_role_id: organizationRoleId,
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
		]
	);
	const fieldErrors = useMemo(() => {
		const parsed = CreateDispatcherSchema.safeParse(newDispatcher);
		return parsed.success ? {} : zodFieldErrors(parsed.error);
	}, [newDispatcher]);
	const { shown: errors, attempt, reset: resetErrors } = useRevealedErrors(fieldErrors);

	const resetForm = useCallback(() => {
		setName("");
		setEmail("");
		setPhone("");
		setTitle("");
		setDescription("");
		resetErrors();
		setPassword("");
		setChoosePassword(false);
		setOrganizationRoleId(null);
		setSubmitError(null);
		setSeatLimit(false);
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
			await createDispatcher(newDispatcher);
			setIsModalOpen(false);
			resetForm();
		} catch (error) {
			setSubmitError(
				errorMessage(error, "Couldn't add the dispatcher. Try again.")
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
			title="Create Dispatcher"
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={isLoading}
			isOpen={isModalOpen}
			onClose={() => setIsModalOpen(false)}
			onSubmit={invokeCreate}
			submitLabel="Create Dispatcher"
		>
			<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
				<FormErrorBanner message={submitError} className="mb-2" />
				{seatLimit && canRequestSeats && (
					<Link
						to="/dispatch/admin?tab=entitlements&request=dispatchers"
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
						placeholder="e.g. Senior Dispatcher"
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						disabled={isLoading}
						{...inputProps("title")}
					/>
				</div>

				{/* Role */}
				{canManageRoles && (
					<div className="min-w-0">
						<label className={LABEL}>Role</label>
						<Dropdown
							value={organizationRoleId ?? ""}
							onChange={(v) => setOrganizationRoleId(
									v || null
								)}
							disabled={isLoading}
							entries={
								<>
									<option value="">— No Role —</option>
									{dispatcherRoles.map((r) => (
										<option key={r.id} value={r.id}>
											{r.name}
										</option>
									))}
								</>
							}
						/>
					</div>
				)}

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

export default CreateDispatcher;
