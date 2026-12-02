import { useRef, useState, useEffect, useId } from "react";
import FullPopup from "../ui/FullPopup";
import { PriorityValues } from "../../types/common";
import { type CreateJobInput } from "../../types/jobs";
import type { Request } from "../../types/requests";
import { normalizeCoords, type Coordinates, type GeocodeResult } from "../../types/location";
import AddressForm from "../ui/AddressForm";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import { FormFooterError } from "../ui/forms/FormFooterError";
import { focusFirstInvalid } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import { PrioritySelect } from "../ui/forms/PrioritySelect";
import { LABEL } from "../ui/forms/fieldStyles";

interface ConvertToJobProps {
	isModalOpen: boolean;
	setIsModalOpen: (open: boolean) => void;
	request: Request;
	onConvert: (jobData: CreateJobInput) => Promise<string>;
}

export default function ConvertToJob({
	isModalOpen,
	setIsModalOpen,
	request,
	onConvert,
}: ConvertToJobProps) {
	const nameRef = useRef<HTMLInputElement>(null);
	const descRef = useRef<HTMLTextAreaElement>(null);
	const priorityRef = useRef<HTMLSelectElement>(null);
	const requestCoords = normalizeCoords(request.coords);
	const [geoData, setGeoData] = useState<{ address: string; coords?: Coordinates } | undefined>(
		request.address || requestCoords
			? { address: request.address || "", coords: requestCoords }
			: undefined
	);
	const [isLoading, setIsLoading] = useState(false);
	const [nameError, setNameError] = useState<string | null>(null);
	const [addressError, setAddressError] = useState<string | null>(null);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const fid = useId();

	useEffect(() => {
		if (isModalOpen && priorityRef.current) {
			const requestPriority = request.priority;
			if (PriorityValues.includes(requestPriority)) {
				priorityRef.current.value = requestPriority;
			} else {
				priorityRef.current.value = "Medium";
			}
		}
	}, [isModalOpen, request.priority]);

	const handleChangeAddress = (result: GeocodeResult) => {
		setGeoData({ address: result.address, coords: result.coords });
		setAddressError(null);
	};

	const handleClearAddress = () => {
		if (request.address || requestCoords) {
			setGeoData({ address: request.address || "", coords: requestCoords });
		} else {
			setGeoData(undefined);
		}
		setAddressError(null);
	};

	const invokeConvert = async () => {
		if (!nameRef.current || !descRef.current || !priorityRef.current || isLoading)
			return;

		const nameValue = nameRef.current.value.trim();
		const descValue = descRef.current.value.trim();
		const priorityValue = priorityRef.current.value.trim() as
			| "Low"
			| "Medium"
			| "High"
			| "Urgent"
			| "Emergency";

		setNameError(null);
		setAddressError(null);
		setSubmitError(null);

		let hasError = false;
		if (!nameValue) {
			setNameError("Required");
			hasError = true;
		}
		if (!geoData?.address) {
			setAddressError("Required");
			hasError = true;
		}
		if (hasError) {
			focusFirstInvalid();
			return;
		}

		setIsLoading(true);
		try {
			const jobData: CreateJobInput = {
				name: nameValue,
				client_id: request.client_id,
				request_id: request.id,
				address: geoData!.address,
				coords: geoData!.coords || { lat: 0, lon: 0 },
				description: descValue,
				priority: priorityValue,
				status: "Unscheduled",
			};

			await onConvert(jobData);

			if (nameRef.current) nameRef.current.value = "";
			if (descRef.current) descRef.current.value = "";
			setGeoData(undefined);
			setNameError(null);
			setAddressError(null);
			setIsModalOpen(false);
		} catch (error) {
			console.error("Failed to convert request to job:", error);
			setSubmitError(
				errorMessage(error, "Failed to convert request to job.")
			);
		} finally {
			setIsLoading(false);
		}
	};

	const content = (
		<div className="flex flex-col min-h-0 flex-1">
			{/* Header */}
			<div className="flex items-center justify-between px-4 lg:px-6 py-3 lg:py-4 border-b border-border-subtle flex-shrink-0">
				<h2 className="text-lg lg:text-xl font-bold text-text-primary">
					Convert to Job
				</h2>
			</div>

			{/* Scrollable body */}
			<div className="flex-1 overflow-y-auto px-4 lg:px-6 py-4 lg:py-5 space-y-3 lg:space-y-4">
				{/* Job Name */}
				<div>
					<FieldLabel
						htmlFor={`${fid}-name`}
						messageId={`${fid}-name-msg`}
						error={nameError}
						required
						className={LABEL}
					>
						Job Name
					</FieldLabel>
					<input
						id={`${fid}-name`}
						type="text"
						placeholder="Job Name"
						aria-invalid={!!nameError}
						aria-describedby={describedBy(`${fid}-name-msg`, nameError)}
						className={`border border-border px-2.5 py-1.5 lg:py-2 w-full rounded bg-base text-text-primary text-sm lg:text-base focus:border-primary focus:outline-none transition-colors ${nameError ? FIELD_INVALID : ""}`}
						disabled={isLoading}
						ref={nameRef}
						defaultValue={request.title}
						onChange={() => setNameError(null)}
					/>
				</div>

				{/* Description */}
				<div>
					<label className="block mb-0.5 lg:mb-1 text-xs font-medium text-text-tertiary uppercase tracking-wider">
						Description
					</label>
					<textarea
						placeholder="Job Description"
						className="border border-border px-2.5 py-1.5 lg:py-2 w-full h-20 lg:h-24 rounded bg-base text-text-primary text-sm lg:text-base resize-none focus:border-primary focus:outline-none transition-colors"
						disabled={isLoading}
						ref={descRef}
						defaultValue={request.description}
					/>
				</div>

				{/* Address */}
				<div className="relative" style={{ zIndex: 50 }}>
					<FieldLabel htmlFor={`${fid}-address`} messageId={`${fid}-address-msg`} error={addressError} required className={LABEL}>
						Job Address
					</FieldLabel>
					<AddressForm
						id={`${fid}-address`}
						error={!!(addressError)}
						aria-describedby={describedBy(`${fid}-address-msg`, addressError)}
						mode={request.address ? "edit" : "create"}
						originalValue={request.address || ""}
						originalCoords={requestCoords}
						dropdownPosition="above"
						handleChange={handleChangeAddress}
						handleClear={handleClearAddress}
					/>
				</div>

				{/* Priority */}
				<PrioritySelect
					refToApply={priorityRef}
				/>

				{/* Note */}
				<div className="p-3 bg-warning-bg border border-warning-border rounded-md">
					<p className="text-xs text-warning-text">
						Note: The job will be created in "Unscheduled"
						status. You can create visits and assign technicians
						after creation.
					</p>
				</div>
			</div>

			{/* Footer */}
			<div className="border-t border-border-subtle flex-shrink-0">
				<div className="flex items-center justify-between gap-3 px-4 lg:px-6 py-3 lg:py-4">
					<FormFooterError message={submitError} />
					<div className="flex items-center gap-2 flex-shrink-0">
						<button
							onClick={() => setIsModalOpen(false)}
							disabled={isLoading}
							className="px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary hover:bg-surface rounded-md border border-border transition-colors disabled:opacity-50"
						>
							Cancel
						</button>
						<button
							onClick={invokeConvert}
							disabled={isLoading}
							className="px-4 py-2 text-sm font-medium bg-primary-hover hover:bg-primary-active text-on-primary rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
						>
							{isLoading ? "Creating..." : "Create Job"}
						</button>
					</div>
				</div>
			</div>
		</div>
	);

	return (
		<FullPopup
			content={content}
			isModalOpen={isModalOpen}
			onClose={() => !isLoading && setIsModalOpen(false)}
		/>
	);
}
