import { useState, useEffect, useMemo, useCallback, useId } from "react";
import { X, ChevronRight } from "lucide-react";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import type { OrganizationRole } from "../../types/organizations";
import { PERMISSION_CATALOGS } from "../../lib/permissionCatalogs";
import { isPermissionOffered } from "../../lib/permissionAccess";
import { useEntitlements } from "../../hooks/useEntitlements";
import HiddenModulePermissionsNote from "./HiddenModulePermissionsNote";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import { FormErrorBanner } from "../ui/forms/FormErrorBanner";
import { useRevealedErrors, type FieldErrors } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import { INPUT, LABEL } from "../ui/forms/fieldStyles";
import Dropdown from "../ui/Dropdown";

interface EditRoleProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	role: OrganizationRole;
	updateRole: (id: string, input: Omit<OrganizationRole, "id">) => Promise<void>;
}

const PANEL_LABEL = "text-[10px] font-medium text-text-tertiary uppercase tracking-wider";
const CATEGORY_HEADER =
	"px-2.5 py-1 flex items-center justify-between bg-surface sticky top-0 border-b border-border";
const CATEGORY_TITLE =
	"text-[10px] font-semibold uppercase tracking-widest text-text-tertiary";

const EditRole = ({ isModalOpen, setIsModalOpen, role, updateRole }: EditRoleProps) => {
	const [name, setName] = useState(role.name);
	const [baseTier, setBaseTier] = useState<"dispatcher" | "technician">(role.base_tier);
	const [permissions, setPermissions] = useState<string[]>([...role.permissions]);
	const [isDefault, setIsDefault] = useState(role.is_default);
	const [isLoading, setIsLoading] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);
	const fid = useId();
	const fieldErrors = useMemo((): FieldErrors => (name.trim() ? {} : { name: "Required" }), [name]);
	const { shown: errors, attempt, reset: resetErrors } = useRevealedErrors(fieldErrors);

	const resetForm = useCallback(() => {
		setName(role.name);
		setBaseTier(role.base_tier);
		setPermissions([...role.permissions]);
		setIsDefault(role.is_default);
		setSaveError(null);
		resetErrors();
	}, [role, resetErrors]);

	useEffect(() => {
		if (isModalOpen) {
			resetForm();
		} else {
			setIsLoading(false);
		}
	}, [isModalOpen, resetForm]);

	// Display only: `permissions` keeps what the role already holds from a module that
	// is off, so switching the module back on restores it.
	const { data: entitlements } = useEntitlements();
	const activeCatalog = useMemo(
		() =>
			PERMISSION_CATALOGS[baseTier]
				.map((group) => ({
					...group,
					permissions: group.permissions.filter((p) =>
						isPermissionOffered(p.id, entitlements),
					),
				}))
				.filter((group) => group.permissions.length > 0),
		[baseTier, entitlements],
	);

	const handleTierChange = (tier: "dispatcher" | "technician") => {
		setBaseTier(tier);
		setPermissions([]);
	};

	const togglePermission = (id: string) => {
		setPermissions((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
	};

	const toggleCategory = (permIds: readonly string[]) => {
		const allSelected = permIds.every((id) => permissions.includes(id));
		if (allSelected) {
			setPermissions((prev) => prev.filter((p) => !permIds.includes(p)));
		} else {
			setPermissions((prev) => [...prev, ...permIds.filter((id) => !prev.includes(id))]);
		}
	};

	const invokeUpdate = async () => {
		if (isLoading) return;
		if (!attempt()) return;
		const trimmedName = name.trim();
		setSaveError(null);
		setIsLoading(true);
		try {
			await updateRole(role.id, { name: trimmedName, base_tier: baseTier, permissions, is_default: isDefault });
			setIsModalOpen(false);
		} catch (error) {
			console.error("Failed to update role:", error);
			setSaveError(errorMessage(error, "Failed to update role."));
		} finally {
			setIsLoading(false);
		}
	};


	const formContent = useMemo(() => {
		const availableCategories = activeCatalog
			.map(({ category, permissions: perms }) => ({
				category,
				available: perms.filter((p) => !permissions.includes(p.id)),
				allIds: perms.map((p) => p.id) as string[],
			}))
			.filter((c) => c.available.length > 0);

		const selectedCategories = activeCatalog
			.map(({ category, permissions: perms }) => ({
				category,
				selected: perms.filter((p) => permissions.includes(p.id)),
			}))
			.filter((c) => c.selected.length > 0);

		const availableCount = availableCategories.reduce((n, c) => n + c.available.length, 0);

		return (
			<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
				<FormErrorBanner message={saveError} />

				{/* Name */}
				<div className="min-w-0">
					<FieldLabel
						htmlFor={`${fid}-name`}
						messageId={`${fid}-name-msg`}
						error={errors.name}
						required
						className={LABEL}
					>
						Role Name
					</FieldLabel>
					<input
						id={`${fid}-name`}
						type="text"
						placeholder="e.g. Senior Technician"
						value={name}
						onChange={(e) => setName(e.target.value)}
						aria-invalid={!!errors.name}
						aria-describedby={describedBy(`${fid}-name-msg`, errors.name)}
						className={`${INPUT} ${errors.name ? FIELD_INVALID : ""}`}
						disabled={isLoading}
					/>
				</div>

				{/* Base Tier */}
				<div className="min-w-0">
					<label className={LABEL}>Base Tier</label>
					<Dropdown
						value={baseTier}
						onChange={(v) => handleTierChange(v as "dispatcher" | "technician")}
						disabled={isLoading}
						entries={
							<>
								<option value="dispatcher">Dispatcher</option>
								<option value="technician">Technician</option>
							</>
						}
					/>
				</div>

				{/* Default role toggle */}
				<div className="min-w-0 flex items-center gap-2.5">
					<input
						type="checkbox"
						id="is_default"
						checked={isDefault}
						onChange={(e) => setIsDefault(e.target.checked)}
						disabled={isLoading}
						className="h-4 w-4 rounded border-border bg-base text-primary focus:ring-primary"
					/>
					<label htmlFor="is_default" className="text-sm text-text-secondary cursor-pointer select-none">
						Set as default role for {baseTier}s
					</label>
				</div>

				{/* Disclaimer */}
				<p className="text-xs text-text-muted border border-border-subtle bg-surface rounded px-3 py-2">
					Permission changes can take up to 15 minutes to apply to users.
				</p>
				<HiddenModulePermissionsNote baseTier={baseTier} entitlements={entitlements} keeps />

				{/* Permissions — transfer list */}
				<div className="min-w-0">
					<label className={LABEL}>Permissions</label>
					<div className="grid grid-cols-2 gap-2">
						{/* Available */}
						<div className="flex flex-col min-w-0">
							<div className="flex items-center justify-between mb-1">
								<span className={PANEL_LABEL}>Available</span>
								<span className="text-[10px] text-text-tertiary">{availableCount}</span>
							</div>
							<div className="border border-border rounded overflow-y-auto h-52 divide-y divide-border">
								{availableCategories.length === 0 ? (
									<p className="text-xs text-text-tertiary text-center py-8">
										All permissions added
									</p>
								) : (
									availableCategories.map(({ category, available, allIds }) => (
										<div key={category}>
											<div className={CATEGORY_HEADER}>
												<span className={CATEGORY_TITLE}>{category}</span>
												<button
													type="button"
													disabled={isLoading}
													onClick={() => toggleCategory(allIds)}
													className="text-[10px] text-primary hover:text-primary/70 transition-colors disabled:opacity-40"
												>
													Add all
												</button>
											</div>
											{available.map(({ id, label }) => (
												<button
													key={id}
													type="button"
													disabled={isLoading}
													onClick={() => togglePermission(id)}
													className="w-full text-left px-2.5 py-1.5 text-xs text-text-secondary hover:bg-primary/10 hover:text-text-primary transition-colors flex items-center justify-between group disabled:opacity-40"
												>
													{label}
													<ChevronRight className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-60 text-primary transition-opacity" />
												</button>
											))}
										</div>
									))
								)}
							</div>
						</div>

						{/* Selected */}
						<div className="flex flex-col min-w-0">
							<div className="flex items-center justify-between mb-1">
								<span className={PANEL_LABEL}>Selected</span>
								<span className="text-[10px] text-text-tertiary">{permissions.length}</span>
							</div>
							<div className="border border-border rounded overflow-y-auto h-52 divide-y divide-border">
								{selectedCategories.length === 0 ? (
									<p className="text-xs text-text-tertiary text-center py-8">
										No permissions selected
									</p>
								) : (
									selectedCategories.map(({ category, selected }) => {
										const selectedIds = selected.map((p) => p.id);
										return (
											<div key={category}>
												<div className={CATEGORY_HEADER}>
													<span className={CATEGORY_TITLE}>{category}</span>
													<button
														type="button"
														disabled={isLoading}
														onClick={() => toggleCategory(selectedIds)}
														className="text-[10px] text-error-text hover:text-error-text/70 transition-colors disabled:opacity-40"
													>
														Remove all
													</button>
												</div>
												{selected.map(({ id, label }) => (
													<button
														key={id}
														type="button"
														disabled={isLoading}
														onClick={() => togglePermission(id)}
														className="w-full text-left px-2.5 py-1.5 text-xs text-text-secondary hover:bg-error-text/10 hover:text-error-text transition-colors flex items-center justify-between group disabled:opacity-40"
													>
														{label}
														<X className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-60 transition-opacity" />
													</button>
												))}
											</div>
										);
									})
								)}
							</div>
						</div>
					</div>
				</div>
			</div>
		);
	}, [name, baseTier, activeCatalog, entitlements, permissions, isDefault, isLoading, errors.name, fid, saveError]);

	return (
		<FormWizardContainer
			title="Edit Role"
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={isLoading}
			isOpen={isModalOpen}
			onClose={() => setIsModalOpen(false)}
			onSubmit={invokeUpdate}
			submitLabel="Save Changes"
		>
			{formContent}
		</FormWizardContainer>
	);
};

export default EditRole;
