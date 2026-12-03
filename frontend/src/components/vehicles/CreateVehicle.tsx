import { useState, useEffect, useMemo, useCallback, useId } from "react";
import { CreateVehicleSchema, type CreateVehicleInput } from "../../types/vehicles";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { FormErrorBanner } from "../ui/forms/FormErrorBanner";
import { FIELD_INVALID, FieldLabel, describedBy } from "../ui/forms/FormField";
import { useRevealedErrors, zodFieldErrors } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import AddressForm from "../ui/AddressForm";
import type { GeocodeResult } from "../../types/location";
import { INPUT, LABEL, TEXTAREA as BASE_TEXTAREA } from "../ui/forms/fieldStyles";
import Dropdown from "../ui/Dropdown";

interface CreateVehicleProps {
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
	createVehicle: (input: CreateVehicleInput) => Promise<string>;
}

const TEXTAREA = `${BASE_TEXTAREA} h-16`;
const DIVIDER_LABEL = "flex items-center gap-2 my-1";

export default function CreateVehicle({
	isModalOpen,
	setIsModalOpen,
	createVehicle,
}: CreateVehicleProps) {
	const fid = useId();
	const [name, setName] = useState("");
	const [type, setType] = useState("");
	const [licensePlate, setLicensePlate] = useState("");
	const [year, setYear] = useState("");
	const [make, setMake] = useState("");
	const [model, setModel] = useState("");
	const [color, setColor] = useState("");
	const [status, setStatus] = useState<"active" | "inactive">("active");
	const [notes, setNotes] = useState("");
	const [odometer, setOdometer] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [geoData, setGeoData] = useState<GeocodeResult>();
	const [submitError, setSubmitError] = useState<string | null>(null);

	const input = useMemo<CreateVehicleInput>(
		() => ({
			name: name.trim(),
			type: type.trim(),
			license_plate: licensePlate.trim(),
			year: year ? parseInt(year, 10) : null,
			make: make.trim() || null,
			model: model.trim() || null,
			color: color.trim() || null,
			status,
			notes: notes.trim() || null,
			current_odometer_mi: odometer ? parseInt(odometer, 10) : null,
			stored_at: geoData?.address,
			stored_at_coords: geoData?.coords,
		}),
		[
			name,
			type,
			licensePlate,
			year,
			make,
			model,
			color,
			status,
			notes,
			odometer,
			geoData,
		]
	);
	const fieldErrors = useMemo(() => {
		const parsed = CreateVehicleSchema.safeParse(input);
		return parsed.success ? {} : zodFieldErrors(parsed.error);
	}, [input]);
	const { shown: errors, attempt, reset: resetErrors } = useRevealedErrors(fieldErrors);

	const resetForm = useCallback(() => {
		setName("");
		setType("");
		setLicensePlate("");
		setYear("");
		setMake("");
		setModel("");
		setColor("");
		setStatus("active");
		setNotes("");
		setOdometer("");
		resetErrors();
		setSubmitError(null);
		setGeoData(undefined);
	}, [resetErrors]);

	useEffect(() => {
		if (!isModalOpen) {
			resetForm();
			setIsLoading(false);
		}
	}, [isModalOpen, resetForm]);

	const handleChangeAddress = (result: GeocodeResult) => {
		setGeoData({ address: result.address, coords: result.coords });
	};
	const handleClearAddress = () => setGeoData(undefined);

	const invokeCreate = async () => {
		if (isLoading) return;
		if (!attempt()) return;
		const result = CreateVehicleSchema.safeParse(input);
		if (!result.success) return;
		setSubmitError(null);
		setIsLoading(true);
		try {
			await createVehicle(result.data);
			setIsModalOpen(false);
			resetForm();
		} catch (err) {
			console.error("Failed to create vehicle:", err);
			setSubmitError(
				errorMessage(err, "Couldn't create the vehicle. Try again.")
			);
		} finally {
			setIsLoading(false);
		}
	};

	const controlProps = (key: string, base = INPUT) => ({
		id: `${fid}-${key}`,
		"aria-invalid": !!errors[key],
		"aria-describedby": describedBy(`${fid}-${key}-msg`, errors[key]),
		className: `${base} ${errors[key] ? FIELD_INVALID : ""}`,
	});
	const labelProps = (key: string) => ({
		htmlFor: `${fid}-${key}`,
		messageId: `${fid}-${key}-msg`,
		error: errors[key],
		className: LABEL,
	});

	return (
		<FormWizardContainer
			title="New Vehicle"
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={isLoading}
			isOpen={isModalOpen}
			onClose={() => setIsModalOpen(false)}
			onSubmit={invokeCreate}
			submitLabel="Create Vehicle"
		>
			<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
				<FormErrorBanner message={submitError} />
				{/* Name */}
				<div>
					<FieldLabel {...labelProps("name")} required>
						Name
					</FieldLabel>
					<input
						type="text"
						placeholder="e.g. Unit 4 — Service Van"
						value={name}
						onChange={(e) => setName(e.target.value)}
						disabled={isLoading}
						{...controlProps("name")}
					/>
				</div>

				{/* Type + License Plate */}
				<div className="grid grid-cols-2 gap-2">
					<div className="min-w-0">
						<FieldLabel {...labelProps("type")} required>
							Type
						</FieldLabel>
						<input
							type="text"
							placeholder="Van, Truck, Sedan…"
							value={type}
							onChange={(e) => setType(e.target.value)}
							disabled={isLoading}
							{...controlProps("type")}
						/>
					</div>
					<div className="min-w-0">
						<FieldLabel
							{...labelProps("license_plate")}
							required
						>
							License Plate / ID
						</FieldLabel>
						<input
							type="text"
							placeholder="e.g. ABC-1234 · UNIT-7"
							value={licensePlate}
							onChange={(e) =>
								setLicensePlate(e.target.value)
							}
							disabled={isLoading}
							{...controlProps("license_plate")}
						/>
					</div>
				</div>

				{/* Optional divider */}
				<div className={DIVIDER_LABEL}>
					<div className="flex-1 h-px bg-surface" />
					<span className="text-[10px] text-text-muted uppercase tracking-widest">
						Vehicle details (optional)
					</span>
					<div className="flex-1 h-px bg-surface" />
				</div>

				{/* Year + Make + Model */}
				<div className="grid grid-cols-4 gap-2">
					<div className="min-w-0">
						<FieldLabel {...labelProps("year")}>
							Year
						</FieldLabel>
						<input
							type="number"
							placeholder="2021"
							value={year}
							onChange={(e) => setYear(e.target.value)}
							disabled={isLoading}
							{...controlProps("year")}
						/>
					</div>
					<div className="min-w-0">
						<FieldLabel {...labelProps("make")}>
							Make
						</FieldLabel>
						<input
							type="text"
							placeholder="Ford"
							value={make}
							onChange={(e) => setMake(e.target.value)}
							disabled={isLoading}
							{...controlProps("make")}
						/>
					</div>
					<div className="min-w-0">
						<FieldLabel {...labelProps("model")}>
							Model
						</FieldLabel>
						<input
							type="text"
							placeholder="Transit"
							value={model}
							onChange={(e) => setModel(e.target.value)}
							disabled={isLoading}
							{...controlProps("model")}
						/>
					</div>
					<div className="min-w-0">
						<FieldLabel {...labelProps("current_odometer_mi")}>
							Miles
						</FieldLabel>
						<input
							type="number"
							placeholder="50000"
							value={odometer}
							onChange={(e) =>
								setOdometer(e.target.value)
							}
							disabled={isLoading}
							{...controlProps("current_odometer_mi")}
						/>
					</div>
				</div>

				{/* Color + Status */}
				<div className="grid grid-cols-2 gap-2">
					<div className="min-w-0">
						<FieldLabel {...labelProps("color")}>
							Color
						</FieldLabel>
						<input
							type="text"
							placeholder="Pearl White"
							value={color}
							onChange={(e) => setColor(e.target.value)}
							disabled={isLoading}
							{...controlProps("color")}
						/>
					</div>
					<div>
						<label className={LABEL}>Status</label>
						<Dropdown
							value={status}
							onChange={(v) => setStatus(
									v as
										| "active"
										| "inactive"
								)}
							disabled={isLoading}
							entries={
								<>
									<option value="active">Active</option>
									<option value="inactive">Inactive</option>
								</>
							}
						/>
					</div>
				</div>

				<div className="relative min-w-0" style={{ zIndex: 50 }}>
					<FieldLabel htmlFor={`${fid}-address`} messageId={`${fid}-address-msg`} className={LABEL}>Stored at</FieldLabel>
					<AddressForm
						id={`${fid}-address`}
						mode={geoData ? "edit" : "create"}
						originalValue={geoData?.address || ""}
						originalCoords={geoData?.coords}
						dropdownPosition="above"
						handleChange={handleChangeAddress}
						handleClear={handleClearAddress}
					/>
				</div>

				{/* Notes */}
				<div>
					<FieldLabel {...labelProps("notes")}>Notes</FieldLabel>
					<textarea
						placeholder="Optional internal notes…"
						value={notes}
						onChange={(e) => setNotes(e.target.value)}
						disabled={isLoading}
						{...controlProps("notes", TEXTAREA)}
					/>
				</div>
			</div>
		</FormWizardContainer>
	);
}
