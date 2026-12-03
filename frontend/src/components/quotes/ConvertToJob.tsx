import { useRef, useState, useEffect, useId } from "react";
import { FieldLabel } from "../ui/forms/FormField";
import { LABEL } from "../ui/forms/fieldStyles";
import FullPopup from "../ui/FullPopup";
import { type CreateJobInput } from "../../types/jobs";
import { PriorityValues, type Priority } from "../../types/common";
import type { Quote } from "../../types/quotes";
import type { Coordinates, GeocodeResult } from "../../types/location";
import AddressForm from "../ui/AddressForm";
import { RotateCcw } from "lucide-react";
import { PrioritySelect } from "../ui/forms/PrioritySelect";

interface ConvertToJobProps {
	isModalOpen: boolean;
	setIsModalOpen: (open: boolean) => void;
	quote: Quote;
	onConvert: (jobData: CreateJobInput) => Promise<string>;
}

export default function ConvertToJob({
	isModalOpen,
	setIsModalOpen,
	quote,
	onConvert,
}: ConvertToJobProps) {
	const nameRef = useRef<HTMLInputElement>(null);
	const descRef = useRef<HTMLTextAreaElement>(null);
	const priorityRef = useRef<HTMLSelectElement>(null);

	const [geoData, setGeoData] = useState<GeocodeResult | undefined>(undefined);
	const [isLoading, setIsLoading] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	const originalsRef = useRef({
		name: "",
		description: "",
		priority: "Medium" as (typeof PriorityValues)[number],
		address: "",
		coords: undefined as Coordinates | undefined,
	});

	const [dirty, setDirty] = useState<Record<string, boolean>>({});
	const addressId = useId();
	const setFieldDirty = (key: string, isDirty: boolean) => {
		setDirty((prev) => {
			if (prev[key] === isDirty) return prev;
			return { ...prev, [key]: isDirty };
		});
	};

	const revertIfBlank = (
		el: HTMLInputElement | HTMLTextAreaElement | null,
		original: string,
		key: string
	) => {
		if (!el) return;
		if (el.value.trim() === "") {
			el.value = original;
			setFieldDirty(key, false);
		}
	};

	const undoToOriginal = (
		el: HTMLInputElement | HTMLTextAreaElement | null,
		original: string,
		key: string
	) => {
		if (!el) return;
		el.value = original;
		setFieldDirty(key, false);
	};

	useEffect(() => {
		if (!isModalOpen) return;

		const initialName = quote.title ?? "";
		const initialDesc = quote.description ?? "";
		const initialPriority = (
			PriorityValues.includes(quote.priority)
				? quote.priority
				: "Medium"
		) as (typeof PriorityValues)[number];
		const initialAddress = quote.address ?? "";
		const initialCoords = quote.coords ?? undefined;

		originalsRef.current = {
			name: initialName,
			description: initialDesc,
			priority: initialPriority,
			address: initialAddress,
			coords: initialCoords,
		};

		if (nameRef.current) nameRef.current.value = initialName;
		if (descRef.current) descRef.current.value = initialDesc;
		if (priorityRef.current) priorityRef.current.value = initialPriority;

		setGeoData(
			initialAddress
				? ({
						address: initialAddress,
						coords: initialCoords,
					} as GeocodeResult)
				: undefined
		);
		setDirty({});
		setErrorMessage(null);
	}, [isModalOpen, quote]);

	const handleChangeAddress = (result: GeocodeResult) => {
		setGeoData({ address: result.address, coords: result.coords });
		setFieldDirty(
			"address",
			(result.address || "") !== (originalsRef.current.address || "") ||
				JSON.stringify(result.coords || null) !==
					JSON.stringify(originalsRef.current.coords || null)
		);
	};

	const undoAddressToOriginal = () => {
		const originalAddress = originalsRef.current.address || "";
		const originalCoords = originalsRef.current.coords;
		setGeoData(
			originalAddress
				? ({
						address: originalAddress,
						coords: originalCoords,
					} as GeocodeResult)
				: undefined
		);
		setFieldDirty("address", false);
	};

	const invokeConvert = async () => {
		if (!nameRef.current || !descRef.current || !priorityRef.current || isLoading)
			return;

		revertIfBlank(nameRef.current, originalsRef.current.name, "name");
		revertIfBlank(descRef.current, originalsRef.current.description, "description");

		const nameValue = nameRef.current.value.trim();
		const descValue = descRef.current.value.trim();
		const priorityValue = priorityRef.current.value.trim() as
			| "Low"
			| "Medium"
			| "High"
			| "Urgent"
			| "Emergency";

		if (!nameValue) {
			setErrorMessage("Job name is required");
			return;
		}
		if (!geoData?.address) {
			setErrorMessage("Job address is required");
			return;
		}

		setErrorMessage(null);
		setIsLoading(true);

		try {
			const jobData: CreateJobInput = {
				name: nameValue,
				client_id: quote.client_id,
				quote_id: quote.id,
				request_id: quote.request_id || undefined,
				address: geoData.address,
				coords: geoData.coords || { lat: 0, lon: 0 },
				description: descValue,
				priority: priorityValue,
				status: "Unscheduled",
				subtotal: quote.subtotal ? Number(quote.subtotal) : undefined,
				tax_rate: quote.tax_rate ? Number(quote.tax_rate) : undefined,
				tax_amount: quote.tax_amount ? Number(quote.tax_amount) : undefined,
				discount_type: quote.discount_type || undefined,
				discount_value: quote.discount_value
					? Number(quote.discount_value)
					: undefined,
				discount_amount: quote.discount_amount
					? Number(quote.discount_amount)
					: undefined,
				estimated_total: quote.total ? Number(quote.total) : undefined,
			};

			await onConvert(jobData);

			if (nameRef.current) nameRef.current.value = "";
			if (descRef.current) descRef.current.value = "";
			setGeoData(undefined);
			setIsModalOpen(false);
		} catch (error) {
			console.error("Failed to convert quote to job:", error);
			setErrorMessage(
				error instanceof Error
					? error.message
					: "Failed to convert quote to job"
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
				{/* Error banner */}
				{errorMessage && (
					<div className="p-3 bg-error-bg border border-error-border rounded-md text-error-text text-sm">
						{errorMessage}
					</div>
				)}

				{/* Job Name */}
				<div>
					<label className="block mb-0.5 lg:mb-1 text-xs font-medium text-text-tertiary uppercase tracking-wider">
						Job Name *
					</label>
					<div className="relative">
						<input
							type="text"
							placeholder="Job Name"
							className="border border-border px-2.5 py-1.5 lg:py-2 w-full rounded bg-base text-text-primary text-sm lg:text-base focus:border-primary focus:outline-none transition-colors pr-9"
							disabled={isLoading}
							ref={nameRef}
							defaultValue={quote.title}
							onChange={(e) =>
								setFieldDirty(
									"name",
									e.target.value.trim() !==
										originalsRef.current
											.name
								)
							}
							onBlur={() =>
								revertIfBlank(
									nameRef.current,
									originalsRef.current.name,
									"name"
								)
							}
						/>
						{dirty.name && (
							<button
								type="button"
								title="Undo"
								onClick={() =>
									undoToOriginal(
										nameRef.current,
										originalsRef.current
											.name,
										"name"
									)
								}
								className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary transition-colors"
							>
								<RotateCcw size={14} />
							</button>
						)}
					</div>
				</div>

				{/* Description */}
				<div>
					<label className="block mb-0.5 lg:mb-1 text-xs font-medium text-text-tertiary uppercase tracking-wider">
						Description
					</label>
					<div className="relative">
						<textarea
							placeholder="Job Description"
							className="border border-border px-2.5 py-1.5 lg:py-2 w-full h-20 lg:h-24 rounded bg-base text-text-primary text-sm lg:text-base resize-none focus:border-primary focus:outline-none transition-colors pr-9"
							disabled={isLoading}
							ref={descRef}
							defaultValue={quote.description}
							onChange={(e) =>
								setFieldDirty(
									"description",
									e.target.value.trim() !==
										originalsRef.current
											.description
								)
							}
							onBlur={() =>
								revertIfBlank(
									descRef.current,
									originalsRef.current
										.description,
									"description"
								)
							}
						/>
						{dirty.description && (
							<button
								type="button"
								title="Undo"
								onClick={() =>
									undoToOriginal(
										descRef.current,
										originalsRef.current
											.description,
										"description"
									)
								}
								className="absolute right-2.5 top-2 text-text-tertiary hover:text-text-primary transition-colors"
							>
								<RotateCcw size={14} />
							</button>
						)}
					</div>
				</div>

				{/* Address */}
				<div className="relative" style={{ zIndex: 50 }}>
					<FieldLabel htmlFor={addressId} required className={LABEL}>
						Job Address
					</FieldLabel>
					<div className="relative">
						<AddressForm
							id={addressId}
							mode="edit"
							originalValue={originalsRef.current.address}
							originalCoords={originalsRef.current.coords}
							dropdownPosition="above"
							handleChange={handleChangeAddress}
						/>
						{dirty.address && (
							<button
								type="button"
								title="Undo"
								onClick={undoAddressToOriginal}
								className="absolute right-2.5 top-2 text-text-tertiary hover:text-text-primary transition-colors"
							>
								<RotateCcw size={14} />
							</button>
						)}
					</div>
				</div>

				{/* Priority */}
				<PrioritySelect
					refToApply={priorityRef}
					defaultValue={originalsRef.current.priority as Priority}
					onChange={(val) =>
						setFieldDirty("priority", val !== originalsRef.current.priority)
					}
					trailing={
						dirty.priority && (
							<button
								type="button"
								title="Undo"
								onClick={() => {
									if (priorityRef.current)
										priorityRef.current.value = originalsRef.current.priority;
									setFieldDirty("priority", false);
								}}
								className="absolute right-9 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary transition-colors"
							>
								<RotateCcw size={14} />
							</button>
						)
					}
				/>

				{/* Note */}
				<div className="p-3 bg-warning-bg border border-warning-border rounded-md">
					<p className="text-xs text-warning-text">
						Note: The job will be created in "Unscheduled"
						status and line items will be copied from the quote.
						You can create visits and assign technicians after
						creation.
					</p>
				</div>
			</div>

			{/* Footer */}
			<div className="flex items-center justify-end gap-2 px-4 lg:px-6 py-3 lg:py-4 border-t border-border-subtle flex-shrink-0">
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
	);

	return (
		<FullPopup
			content={content}
			isModalOpen={isModalOpen}
			onClose={() => !isLoading && setIsModalOpen(false)}
		/>
	);
}
