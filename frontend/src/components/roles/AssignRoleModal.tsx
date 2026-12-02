import { useState, useEffect } from "react";
import FullPopup from "../ui/FullPopup";
import { useOrgRolesQuery, useAssignOrgRoleMutation } from "../../hooks/useOrgRoles";
import LoadSvg from "../../assets/icons/loading.svg?react";
import { FormFooterError } from "../ui/forms/FormFooterError";
import { errorMessage } from "../../util/util";
import { LABEL } from "../ui/forms/fieldStyles";
import Dropdown from "../ui/Dropdown";

interface AssignRoleModalProps {
	isOpen: boolean;
	onClose: () => void;
	userId: string;
	userType: "dispatcher" | "technician";
	userName: string;
	currentRoleId?: string | null;
}

const AssignRoleModal = ({ isOpen, onClose, userId, userType, userName, currentRoleId }: AssignRoleModalProps) => {
	const { data: roles, isLoading: rolesLoading } = useOrgRolesQuery();
	const assignMutation = useAssignOrgRoleMutation();
	const [selectedRoleId, setSelectedRoleId] = useState<string>("");
	const [saveError, setSaveError] = useState<string | null>(null);

	useEffect(() => {
		if (isOpen) {
			setSelectedRoleId(currentRoleId ?? "");
			setSaveError(null);
		}
	}, [isOpen, currentRoleId]);

	const tierRoles = roles?.filter((r) => r.base_tier === userType) ?? [];

	const handleConfirm = async () => {
		setSaveError(null);
		try {
			await assignMutation.mutateAsync({
				user_id: userId,
				user_type: userType,
				role_id: selectedRoleId || null,
			});
			onClose();
		} catch (err) {
			setSaveError(errorMessage(err, "Failed to assign role."));
		}
	};

	const content = (
		<div className="p-5 w-full flex flex-col gap-4">
			<div>
				<h2 className="text-base font-semibold text-text-primary">Assign Role</h2>
				<p className="text-sm text-text-tertiary mt-0.5">{userName}</p>
			</div>

			{rolesLoading ? (
				<div className="flex justify-center py-4">
					<LoadSvg className="w-8 h-8 animate-spin text-primary" />
				</div>
			) : (
				<div>
					<label className={LABEL}>Role</label>
					<Dropdown
						value={selectedRoleId}
						onChange={(v) => setSelectedRoleId(v)}
						disabled={assignMutation.isPending}
						entries={
							<>
								<option value="">— No Role —</option>
								{tierRoles.map((role) => (
									<option key={role.id} value={role.id}>
										{role.name}
									</option>
								))}
							</>
						}
					/>
					{tierRoles.length === 0 && (
						<p className="mt-1 text-xs text-text-tertiary">
							No {userType} roles exist yet. Create one first.
						</p>
					)}
				</div>
			)}

			<div className="flex items-center justify-between gap-3 pt-1">
				<FormFooterError message={saveError} />
				<div className="flex shrink-0 gap-2">
					<button
						onClick={onClose}
						disabled={assignMutation.isPending}
						className="px-4 h-[34px] rounded border border-border text-sm text-text-secondary hover:bg-surface transition-colors disabled:opacity-40"
					>
						Cancel
					</button>
					<button
						onClick={handleConfirm}
						disabled={assignMutation.isPending || rolesLoading}
						className="px-4 h-[34px] rounded bg-primary text-on-primary text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-40"
					>
						{assignMutation.isPending ? "Saving..." : "Confirm"}
					</button>
				</div>
			</div>
		</div>
	);

	return <FullPopup content={content} isModalOpen={isOpen} onClose={onClose} size="md" />;
};

export default AssignRoleModal;
