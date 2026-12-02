import { useState, useEffect, useMemo, useId } from "react";
import { CreateDispatcherSchema, type Dispatcher } from "../../types/dispatchers";
import { useUpdateDispatcherMutation } from "../../hooks/useDispatchers";
import { useOrgRolesQuery, useAssignOrgRoleMutation } from "../../hooks/useOrgRoles";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { FormErrorBanner } from "../ui/forms/FormErrorBanner";
import { FIELD_INVALID, FieldLabel, describedBy } from "../ui/forms/FormField";
import { useRevealedErrors, zodFieldErrors } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import { INPUT, LABEL } from "../ui/forms/fieldStyles";
import Dropdown from "../ui/Dropdown";

interface EditDispatcherProps {
	isOpen: boolean;
	onClose: () => void;
	dispatcher: Dispatcher;
}

const EditDispatcherSchema = CreateDispatcherSchema.pick({
	name: true,
	email: true,
	phone: true,
	title: true,
});

export default function EditDispatcher({ isOpen, onClose, dispatcher }: EditDispatcherProps) {
	const fid = useId();
	const [name, setName] = useState(dispatcher.name);
	const [email, setEmail] = useState(dispatcher.email);
	const [phone, setPhone] = useState(dispatcher.phone);
	const [title, setTitle] = useState(dispatcher.title);
	const [description, setDescription] = useState(dispatcher.description || "");
	const [organizationRoleId, setOrganizationRoleId] = useState<string>(
		dispatcher.organization_role?.id ?? ""
	);
	const [submitError, setSubmitError] = useState<string | null>(null);

	const updateDispatcher = useUpdateDispatcherMutation();
	const assignRole = useAssignOrgRoleMutation();
	const { data: orgRoles } = useOrgRolesQuery();
	const dispatcherRoles = orgRoles?.filter((r) => r.base_tier === "dispatcher") ?? [];

	const isLoading = updateDispatcher.isPending || assignRole.isPending;

	const fieldErrors = useMemo(() => {
		const parsed = EditDispatcherSchema.safeParse({
			name: name.trim(),
			email: email.trim(),
			phone: (phone ?? "").trim(),
			title: title.trim(),
		});
		return parsed.success ? {} : zodFieldErrors(parsed.error);
	}, [name, email, phone, title]);
	const { shown: errors, attempt, reset: resetErrors } = useRevealedErrors(fieldErrors);

	useEffect(() => {
		if (isOpen) {
			setName(dispatcher.name);
			setEmail(dispatcher.email);
			setPhone(dispatcher.phone);
			setTitle(dispatcher.title);
			setDescription(dispatcher.description || "");
			setOrganizationRoleId(dispatcher.organization_role?.id ?? "");
			setSubmitError(null);
			resetErrors();
		}
	}, [isOpen, dispatcher, resetErrors]);

	const handleSubmit = async () => {
		if (isLoading) return;
		if (!attempt()) return;
		setSubmitError(null);
		try {
			await updateDispatcher.mutateAsync({
				id: dispatcher.id,
				data: { name, email, phone, title, description },
			});
			const newRoleId = organizationRoleId || null;
			if (newRoleId !== (dispatcher.organization_role?.id ?? null)) {
				await assignRole.mutateAsync({
					user_id: dispatcher.id,
					user_type: "dispatcher",
					role_id: newRoleId,
				});
			}
			onClose();
		} catch (error) {
			console.error("Failed to update dispatcher:", error);
			setSubmitError(
				errorMessage(error, "Couldn't save the dispatcher. Try again.")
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
			title="Edit Dispatcher"
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={updateDispatcher.isPending}
			isOpen={isOpen}
			onClose={onClose}
			onSubmit={handleSubmit}
			submitLabel="Save Changes"
			isEditMode
		>
			<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
				<FormErrorBanner message={submitError} className="mb-2" />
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
							value={phone?.trim() ? phone : ""}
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
				{dispatcher.role !== "admin" && (
					<div className="min-w-0">
						<label className={LABEL}>Permission Role</label>
						<Dropdown
							value={organizationRoleId}
							onChange={(v) => setOrganizationRoleId(
									v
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
			</div>
		</FormWizardContainer>
	);
}
