import { useId, useMemo, useRef, useState } from "react";
import { UpdateClientSchema, type Client, type UpdateClientInput } from "../../types/clients";
import { useUpdateClientMutation } from "../../hooks/useClients";
import AddressForm from "../ui/AddressForm";
import type { GeocodeResult } from "../../types/location";
import type { AddressTaxChoice, AddressTaxChoiceDetails } from "../../types/tax";
import { useTaxGroups } from "../../hooks/useTaxGroups";
import AddressTaxChoicePanel from "../tax/AddressTaxChoicePanel";
import { addressTaxChoiceDetails } from "../tax/addressTaxChoice";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { useToast } from "../ui/useToast";
import ToggleSwitch from "../ui/ToggleSwitch";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import { LABEL } from "../ui/forms/fieldStyles";
import { NO_FIELD_ERRORS, useRevealedErrors, zodFieldErrors } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";

interface EditClientModalProps {
	isOpen: boolean;
	onClose: () => void;
	client: Client;
}

export default function EditClientModal({ isOpen, onClose, client }: EditClientModalProps) {
	const [formData, setFormData] = useState<UpdateClientInput>({
		name: client.name,
		address: client.address,
		is_active: client.is_active,
		is_tax_exempt: client.is_tax_exempt,
	});
	// Set by a 409: the new address would re-tax this client's kept-rate drafts.
	const [taxRefusal, setTaxRefusal] = useState<AddressTaxChoiceDetails | null>(null);
	const [taxChoice, setTaxChoice] = useState<AddressTaxChoice | null>(null);
	const { data: taxGroups = [] } = useTaxGroups();
	const activeGroups = taxGroups.filter((g) => g.is_active);
	const defaultGroup = activeGroups.find((g) => g.is_default) ?? null;
	const toast = useToast();
	const fid = useId();
	const bodyRef = useRef<HTMLDivElement>(null);

	const fieldErrors = useMemo(() => {
		const parsed = UpdateClientSchema.safeParse(formData);
		return parsed.success ? NO_FIELD_ERRORS : zodFieldErrors(parsed.error);
	}, [formData]);
	const getRoot = useMemo(() => () => bodyRef.current, []);
	const { shown: errors, attempt, reset } = useRevealedErrors(fieldErrors, getRoot);

	// The modal stays mounted while hidden, so an unanswered refusal must not outlive it.
	const close = () => {
		setTaxRefusal(null);
		setTaxChoice(null);
		reset();
		onClose();
	};

	const updateClient = useUpdateClientMutation();

	const handleSubmit = async () => {
		if (!attempt()) return;
		try {
			await updateClient.mutateAsync({
				id: client.id,
				data: taxRefusal && taxChoice ? { ...formData, address_tax_choice: taxChoice } : formData,
			});
			toast.success("Client updated");
			close();
		} catch (error) {
			const details = addressTaxChoiceDetails(error);
			if (details) {
				setTaxRefusal(details);
				setTaxChoice(null);
				return;
			}
			console.error("Failed to update client:", error);
			toast.error(errorMessage(error, "Failed to update client"));
		}
	};

	const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
		const { name, value, type } = e.target;
		setFormData((prev) => ({
			...prev,
			[name]:
				type === "checkbox"
					? (e.target as HTMLInputElement).checked
					: value,
		}));
	};

	const handleChangeAddress = (geoData: GeocodeResult) => {
		setFormData((prev) => ({
			...prev,
			address: geoData.address,
			coords: geoData.coords,
		}));
		setTaxRefusal(null);
		setTaxChoice(null);
	};

	return (
		<FormWizardContainer
			title="Edit Client"
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={updateClient.isPending}
			isOpen={isOpen}
			onClose={close}
			onSubmit={handleSubmit}
			canSubmit={!taxRefusal || !!taxChoice}
			submitLabel="Save Changes"
			isEditMode
		>
			<div ref={bodyRef} className="space-y-2 lg:space-y-3 xl:space-y-4">
				<div>
					<FieldLabel
						htmlFor={`${fid}-name`}
						messageId={`${fid}-name-msg`}
						error={errors.name}
						className="block mb-1"
					>
						Client Name
					</FieldLabel>
					<input
						id={`${fid}-name`}
						type="text"
						name="name"
						value={formData.name}
						onChange={handleChange}
						className={`w-full px-3 py-2 bg-surface border border-border rounded-md text-text-primary focus:outline-none focus:ring-2 focus:ring-primary ${errors.name ? FIELD_INVALID : ""}`}
						required
						maxLength={128}
						aria-invalid={!!errors.name}
						aria-describedby={describedBy(`${fid}-name-msg`, errors.name)}
					/>
				</div>

				<div>
					<FieldLabel htmlFor={`${fid}-address`} messageId={`${fid}-address-msg`} className={LABEL}>Address</FieldLabel>
					<AddressForm id={`${fid}-address`} handleChange={handleChangeAddress} />
					<p className="text-text-muted text-sm">Current: {client.address}</p>
				</div>

				<div className="grid rounded-lg border border-border-subtle divide-y divide-border-subtle sm:grid-cols-2 sm:divide-y-0 sm:divide-x">
					<label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-surface-raised">
						<span className="flex-1 min-w-0 text-sm font-semibold text-text-primary">Active</span>
						<ToggleSwitch
							checked={!!formData.is_active}
							onChange={() => setFormData((prev) => ({ ...prev, is_active: !prev.is_active }))}
							ariaLabel="Active"
						/>
					</label>
					<label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-surface-raised">
						<span className="flex-1 min-w-0">
							<span className="block text-sm font-semibold text-text-primary">Tax exempt</span>
							<span id="client-tax-exempt-hint" className="block text-xs text-text-muted">
								No sales tax charged
							</span>
						</span>
						<ToggleSwitch
							checked={!!formData.is_tax_exempt}
							onChange={() => setFormData((prev) => ({ ...prev, is_tax_exempt: !prev.is_tax_exempt }))}
							ariaLabel="Tax exempt"
							ariaDescribedBy="client-tax-exempt-hint"
						/>
					</label>
				</div>

				{taxRefusal && (
					<AddressTaxChoicePanel
						docNoun="client"
						rateLabel={taxRefusal.rate_label}
						rate={taxRefusal.rate}
						newAddress={formData.address ?? ""}
						keepCents={null}
						defaultGroup={
							defaultGroup
								? {
										id: defaultGroup.id,
										name: defaultGroup.name,
										rate: defaultGroup.combined_rate,
									}
								: null
						}
						defaultCents={null}
						taxGroups={activeGroups}
						value={taxChoice}
						onChange={setTaxChoice}
						documents={taxRefusal.documents}
					/>
				)}
			</div>
		</FormWizardContainer>
	);
}
