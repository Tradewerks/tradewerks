import { useState, useEffect, useMemo, useId } from "react";
import { X } from "lucide-react";
import { CreateVehicleSchema, type Vehicle, type UpdateVehicleInput } from "../../types/vehicles";
import { useUpdateVehicleMutation } from "../../hooks/useVehicles";
import { FormWizardContainer } from "../ui/forms/FormWizardContainer";
import { FormErrorBanner } from "../ui/forms/FormErrorBanner";
import { FIELD_INVALID, FieldLabel, describedBy } from "../ui/forms/FormField";
import { useRevealedErrors, zodFieldErrors } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import AddressForm from "../ui/AddressForm";
import type { GeocodeResult } from "../../types/location";
import { INPUT, LABEL, TEXTAREA as BASE_TEXTAREA } from "../ui/forms/fieldStyles";
import Dropdown from "../ui/Dropdown";

interface EditVehicleProps {
	isOpen: boolean;
	onClose: () => void;
	vehicle: Vehicle;
}

const TEXTAREA = `${BASE_TEXTAREA} h-16`;
const DIVIDER_LABEL = "flex items-center gap-2 my-1";

export default function EditVehicle({ isOpen, onClose, vehicle }: EditVehicleProps) {
	const fid = useId();
	const [name, setName] = useState(vehicle.name);
	const [type, setType] = useState(vehicle.type);
	const [licensePlate, setLicensePlate] = useState(vehicle.license_plate ?? "");
	const [year, setYear] = useState(vehicle.year?.toString() ?? "");
	const [make, setMake] = useState(vehicle.make ?? "");
	const [model, setModel] = useState(vehicle.model ?? "");
	const [color, setColor] = useState(vehicle.color ?? "");
	const [status, setStatus] = useState<"active" | "inactive">(vehicle.status);
	const [notes, setNotes] = useState(vehicle.notes ?? "");
	const [odometer, setOdometer] = useState(vehicle.current_odometer_mi?.toString() ?? "");
	const [geoData, setGeoData] = useState<GeocodeResult>();
	const [submitError, setSubmitError] = useState<string | null>(null);

	const updateMutation = useUpdateVehicleMutation();
	const isLoading = updateMutation.isPending;

	const input = useMemo<UpdateVehicleInput>(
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
			stored_at: geoData?.address ?? null,
			stored_at_coords: geoData?.coords ?? null,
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

	useEffect(() => {
		if (isOpen) {
			setName(vehicle.name);
			setType(vehicle.type);
			setLicensePlate(vehicle.license_plate ?? "");
			setYear(vehicle.year?.toString() ?? "");
			setMake(vehicle.make ?? "");
			setModel(vehicle.model ?? "");
			setColor(vehicle.color ?? "");
			setStatus(vehicle.status);
			setNotes(vehicle.notes ?? "");
			setOdometer(vehicle.current_odometer_mi?.toString() ?? "");
			setGeoData(
				vehicle.stored_at && vehicle.stored_at_coords
					? {
							address: vehicle.stored_at,
							coords: vehicle.stored_at_coords,
						}
					: undefined
			);
			setSubmitError(null);
			resetErrors();
		}
	}, [isOpen, vehicle, resetErrors]);

	const handleSubmit = async () => {
		if (isLoading) return;
		if (!attempt()) return;
		setSubmitError(null);
		try {
			await updateMutation.mutateAsync({ id: vehicle.id, data: input });
			onClose();
		} catch (err) {
			console.error("Failed to update vehicle:", err);
			setSubmitError(errorMessage(err, "Couldn't save the vehicle. Try again."));
		}
	};

	const handleChangeAddress = (result: GeocodeResult) => {
		setGeoData({ address: result.address, coords: result.coords });
	};
	const handleClearAddress = () => setGeoData(undefined);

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
			title="Edit Vehicle"
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={isLoading}
			isOpen={isOpen}
			onClose={onClose}
			onSubmit={handleSubmit}
			submitLabel="Save Changes"
			isEditMode
		>
			<div className="space-y-2 lg:space-y-3 xl:space-y-4 min-w-0">
				<FormErrorBanner message={submitError} />
				<div>
					<FieldLabel {...labelProps("name")} required>
						Name
					</FieldLabel>
					<input
						type="text"
						value={name}
						onChange={(e) => setName(e.target.value)}
						disabled={isLoading}
						{...controlProps("name")}
					/>
				</div>

				<div className="grid grid-cols-2 gap-2">
					<div className="min-w-0">
						<FieldLabel {...labelProps("type")} required>
							Type
						</FieldLabel>
						<input
							type="text"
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
							value={licensePlate}
							onChange={(e) =>
								setLicensePlate(e.target.value)
							}
							disabled={isLoading}
							{...controlProps("license_plate")}
						/>
					</div>
				</div>

				<div className={DIVIDER_LABEL}>
					<div className="flex-1 h-px bg-surface" />
					<span className="text-[10px] text-text-muted uppercase tracking-widest">
						Vehicle details (optional)
					</span>
					<div className="flex-1 h-px bg-surface" />
				</div>

				<div className="grid grid-cols-4 gap-2">
					<div className="min-w-0">
						<FieldLabel {...labelProps("year")}>
							Year
						</FieldLabel>
						<input
							type="number"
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

				<div className="grid grid-cols-2 gap-2">
					<div className="min-w-0">
						<FieldLabel {...labelProps("color")}>
							Color
						</FieldLabel>
						<input
							type="text"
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
					<div className="relative">
						<AddressForm
							id={`${fid}-address`}
							mode={geoData ? "edit" : "create"}
							originalValue={geoData?.address || ""}
							originalCoords={geoData?.coords}
							dropdownPosition="above"
							handleChange={handleChangeAddress}
							handleClear={handleClearAddress}
						/>
						{geoData && !isLoading && (
							<button
								type="button"
								title="Remove"
								onClick={handleClearAddress}
								className="absolute right-2 top-1/2 -translate-y-1/2 z-10 text-text-tertiary hover:text-text-primary transition-colors"
							>
								<X size={16} />
							</button>
						)}
					</div>
				</div>
				<div>
					<FieldLabel {...labelProps("notes")}>Notes</FieldLabel>
					<textarea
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
