import { FormWizardContainer } from "../../ui/forms/FormWizardContainer";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../ui/useToast";
import {
	useUpdateMaintenanceReminderMutation,
	useVehicleOdometer,
} from "../../../hooks/useVehicles";
import {
	UpdateMaintenanceReminderSchema,
	type MaintenanceCategory,
	type IntervalUnit,
	type UpdateMaintenanceReminderInput,
	type VehicleMaintenanceReminder,
} from "../../../types/vehicles";
import { errorMessage } from "../../../util/util";
import { FIELD_INVALID, FieldLabel, describedBy } from "../../ui/forms/FormField";
import { useRevealedErrors, zodFieldErrors, type FieldErrors } from "../../ui/forms/formErrors";
import { CATEGORY_TILES, TINT_CLASSES } from "./categoryTiles";
import { INPUT, LABEL } from "../../ui/forms/fieldStyles";
import Dropdown from "../../ui/Dropdown";

const INTERVAL_UNITS: IntervalUnit[] = ["days", "weeks", "months", "years"];

interface UpdateMaintenanceReminderProps {
	vehicleId: string;
	reminder: VehicleMaintenanceReminder;
	onSuccess?: () => void;
	isModalOpen: boolean;
	setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export default function UpdateMaintenanceReminderModal({
	vehicleId,
	reminder,
	onSuccess,
	isModalOpen,
	setIsModalOpen,
}: UpdateMaintenanceReminderProps) {
	const fid = useId();
	const [category, setCategory] = useState<MaintenanceCategory | null>(reminder.category);
	const [title, setTitle] = useState<string>(reminder.title);
	const [description, setDescription] = useState<string>(reminder.description ?? "");
	const [repeating, setRepeating] = useState<boolean>(reminder.repeats);
	const [intervalMiles, setIntervalMiles] = useState<string>(
		reminder.interval_miles != null ? String(reminder.interval_miles) : ""
	);
	const [intervalUnit, setIntervalUnit] = useState<IntervalUnit>(
		reminder.interval_unit ?? "months"
	);
	const [intervalCount, setIntervalCount] = useState<string>(
		reminder.interval_count != null ? String(reminder.interval_count) : ""
	);
	const [dueAt, setDueAt] = useState<string>(
		reminder.due_at ? reminder.due_at.slice(0, 10) : ""
	);
	const [dueOdometerMi, setDueOdometerMi] = useState<string>(
		reminder.due_odometer_mi != null ? String(reminder.due_odometer_mi) : ""
	);

	const toast = useToast();
	const { t } = useTranslation();
	const { mutateAsync: updateMaintenanceReminder } = useUpdateMaintenanceReminderMutation();
	const [isLoading, setIsLoading] = useState(false);

	const currentOdometerMi = useVehicleOdometer(vehicleId);

	const input = useMemo<UpdateMaintenanceReminderInput>(
		() => ({
			category: category as MaintenanceCategory,
			title: title.trim(),
			description: description.trim() || null,
			repeats: repeating,
			interval_miles: repeating && intervalMiles ? Number(intervalMiles) : null,
			interval_unit: repeating && intervalCount ? intervalUnit : null,
			interval_count: repeating && intervalCount ? Number(intervalCount) : null,
			due_at: !repeating && dueAt ? dueAt : null,
			due_odometer_mi: !repeating && dueOdometerMi ? Number(dueOdometerMi) : null,
		}),
		[
			category,
			title,
			description,
			repeating,
			intervalMiles,
			intervalUnit,
			intervalCount,
			dueAt,
			dueOdometerMi,
		]
	);

	const fieldErrors = useMemo<FieldErrors>(() => {
		const e: FieldErrors = {};
		if (!category) e.category = t("reminder.needCategory");
		if (!title.trim()) e.title = t("reminder.needTitle");
		if (repeating && !intervalMiles && !intervalCount)
			e.schedule = t("reminder.needInterval");
		else if (repeating && intervalCount && Number(intervalCount) < 1)
			e.interval_count = t("reminder.minOne");
		if (!repeating && !dueAt && !dueOdometerMi) e.schedule = t("reminder.needDue");
		if (Object.keys(e).length > 0) return e;
		const parsed = UpdateMaintenanceReminderSchema.safeParse(input);
		if (parsed.success) return e;
		for (const key of Object.keys(zodFieldErrors(parsed.error)))
			e[key] = t("reminder.checkForm");
		return e;
	}, [
		input,
		category,
		title,
		repeating,
		intervalMiles,
		intervalCount,
		dueAt,
		dueOdometerMi,
		t,
	]);
	const { shown: errors, attempt, reset: resetErrors } = useRevealedErrors(fieldErrors);

	const resetForm = () => {
		setCategory(reminder.category);
		setTitle(reminder.title);
		setDescription(reminder.description ?? "");
		setRepeating(reminder.repeats);
		setIntervalMiles(
			reminder.interval_miles != null ? String(reminder.interval_miles) : ""
		);
		setIntervalUnit(reminder.interval_unit ?? "months");
		setIntervalCount(
			reminder.interval_count != null ? String(reminder.interval_count) : ""
		);
		setDueAt(reminder.due_at ? reminder.due_at.slice(0, 10) : "");
		setDueOdometerMi(
			reminder.due_odometer_mi != null ? String(reminder.due_odometer_mi) : ""
		);
		resetErrors();
	};

	const invokeUpdate = async () => {
		if (isLoading) return;
		if (!attempt()) return;
		const result = UpdateMaintenanceReminderSchema.safeParse(input);
		if (!result.success) return;

		setIsLoading(true);
		try {
			await updateMaintenanceReminder({
				vehicleId,
				reminderId: reminder.id,
				data: result.data,
			});
			toast.success(t("reminder.updated"));
			setIsModalOpen(false);
			resetErrors();
			onSuccess?.();
		} catch (error) {
			toast.error(errorMessage(error, t("reminder.updateFailed")));
		} finally {
			setIsLoading(false);
		}
	};

	const msgId = (key: string) => `${fid}-${key}-msg`;
	// The schedule pair (miles and/or time) shares one message on the Schedule row.
	const controlProps = (key: string, base: string, scheduleMember = false) => {
		const err = errors[key] ?? (scheduleMember ? errors.schedule : undefined);
		const describe = errors[key] ? msgId(key) : msgId("schedule");
		return {
			id: `${fid}-${key}`,
			"aria-invalid": !!err,
			"aria-describedby": err ? describe : undefined,
			className: `${base} ${err ? FIELD_INVALID : ""}`,
		};
	};
	const labelProps = (key: string) => ({
		htmlFor: `${fid}-${key}`,
		messageId: msgId(key),
		error: errors[key],
		className: LABEL,
	});

	return (
		<FormWizardContainer
			title={t("reminder.editTitle")}
			steps={[]}
			currentStep={1}
			visitedSteps={new Set([1])}
			isLoading={isLoading}
			isOpen={isModalOpen}
			onClose={() => {
				setIsModalOpen(false);
				resetForm();
			}}
			onSubmit={invokeUpdate}
			submitLabel={t("reminder.update")}
		>
			<div className="space-y-2 lg:space-y-3 xl:space-y-4">
				<div>
					<FieldLabel {...labelProps("category")} htmlFor={undefined}>
						<span id={`${fid}-category-label`}>
							{t("reminder.category")}
						</span>
					</FieldLabel>
					<div
						role="group"
						tabIndex={-1}
						aria-labelledby={`${fid}-category-label`}
						aria-invalid={!!errors.category}
						aria-describedby={describedBy(
							msgId("category"),
							errors.category
						)}
						className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 outline-none"
					>
						{CATEGORY_TILES.map((tile) => {
							const Icon = tile.icon;
							const isSelected = category === tile.value;
							const tint = TINT_CLASSES[tile.tint];
							return (
								<button
									key={tile.value}
									type="button"
									onClick={() =>
										setCategory(
											tile.value
										)
									}
									className={`flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center transition-colors ${
										isSelected
											? tint.selected
											: `${errors.category ? "border-error" : "border-border-subtle"} bg-base text-text-muted hover:border-border-strong`
									}`}
								>
									<div
										className={`flex h-6 w-6 items-center justify-center rounded-md ${tint.icon}`}
									>
										<Icon size={13} />
									</div>
									<span className="text-[9.5px] font-semibold leading-tight">
										{t(
											`vehicle.maintCat.${tile.value}`
										)}
									</span>
								</button>
							);
						})}
					</div>
				</div>

				<div>
					<FieldLabel {...labelProps("title")}>
						{t("reminder.title")}
					</FieldLabel>
					<input
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						{...controlProps("title", INPUT)}
					/>
				</div>

				<div>
					<label className={LABEL}>{t("reminder.description")}</label>
					<textarea
						value={description}
						onChange={(e) => setDescription(e.target.value)}
						rows={2}
						maxLength={1000}
						className={`${INPUT} h-auto py-2 resize-none`}
					/>
				</div>

				<div className="rounded-lg border border-border-subtle bg-base p-3 space-y-2">
					<FieldLabel {...labelProps("schedule")} htmlFor={undefined}>
						{t("reminder.schedule")}
					</FieldLabel>
					<div className="grid grid-cols-2 gap-1.5">
						<button
							type="button"
							onClick={() => setRepeating(true)}
							className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
								repeating
									? "border-primary bg-primary/10 text-primary"
									: "border-border-subtle bg-base text-text-muted hover:border-border-strong"
							}`}
						>
							{t("reminder.repeating")}
						</button>
						<button
							type="button"
							onClick={() => setRepeating(false)}
							className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
								!repeating
									? "border-primary bg-primary/10 text-primary"
									: "border-border-subtle bg-base text-text-muted hover:border-border-strong"
							}`}
						>
							{t("reminder.oneTime")}
						</button>
					</div>

					{repeating ? (
						<div className="grid grid-cols-[1fr_auto_auto] gap-2 items-end">
							<div className="min-w-0">
								<FieldLabel
									{...labelProps(
										"interval_miles"
									)}
								>
									{t("reminder.everyMi")}
								</FieldLabel>
								<input
									inputMode="numeric"
									value={intervalMiles}
									onChange={(e) =>
										setIntervalMiles(
											e.target.value.replace(
												/[^0-9]/g,
												""
											)
										)
									}
									placeholder="mi"
									{...controlProps(
										"interval_miles",
										`${INPUT} text-right tabular-nums`,
										true
									)}
								/>
							</div>
							<span className="pb-2 text-xs font-medium text-text-muted">
								{t("reminder.andOr")}
							</span>
							<div className="min-w-0">
								<FieldLabel
									{...labelProps(
										"interval_count"
									)}
								>
									{t("reminder.every")}
								</FieldLabel>
								<div className="flex gap-1.5">
									<div className="w-16 flex-none">
										<input
											inputMode="numeric"
											value={
												intervalCount
											}
											onChange={(
												e
											) =>
												setIntervalCount(
													e.target.value.replace(
														/[^0-9]/g,
														""
													)
												)
											}
											placeholder="3"
											{...controlProps(
												"interval_count",
												`${INPUT} text-right tabular-nums`,
												true
											)}
										/>
									</div>
									<Dropdown
										className="flex-1 min-w-0"
										value={intervalUnit}
										onChange={(v) => setIntervalUnit(
												v as IntervalUnit
											)}
										entries={
											<>
												{INTERVAL_UNITS.map(
													(unit) => (
														<option
															key={
																unit
															}
															value={
																unit
															}
														>
															{t(
																`reminder.unit.${unit}`
															)}
														</option>
													)
												)}
											</>
										}
									/>
								</div>
							</div>
						</div>
					) : (
						<div className="space-y-1.5">
							<div className="grid grid-cols-[minmax(0,1.4fr)_auto_minmax(0,1fr)] gap-2 items-end">
								<div className="min-w-0">
									<FieldLabel
										{...labelProps(
											"due_at"
										)}
									>
										{t(
											"reminder.dueDate"
										)}
									</FieldLabel>
									<input
										type="date"
										value={dueAt}
										onChange={(e) =>
											setDueAt(
												e
													.target
													.value
											)
										}
										{...controlProps(
											"due_at",
											`${INPUT} appearance-none`,
											true
										)}
									/>
								</div>
								<span className="pb-2 text-xs font-medium text-text-muted">
									{t("reminder.andOr")}
								</span>
								<div className="min-w-0">
									<FieldLabel
										{...labelProps(
											"due_odometer_mi"
										)}
									>
										{t(
											"reminder.dueAtMi"
										)}
									</FieldLabel>
									<input
										inputMode="numeric"
										value={
											dueOdometerMi
										}
										onChange={(e) =>
											setDueOdometerMi(
												e.target.value.replace(
													/[^0-9]/g,
													""
												)
											)
										}
										placeholder="mi"
										{...controlProps(
											"due_odometer_mi",
											`${INPUT} text-right tabular-nums`,
											true
										)}
									/>
								</div>
								<span />
								<span />
								{currentOdometerMi != null && (
									<span className="text-[10px] justify-self-end normal-case tracking-normal font-normal text-text-muted whitespace-nowrap">
										{t(
											"reminder.currentlyAt",
											{
												miles: currentOdometerMi.toLocaleString(),
											}
										)}
									</span>
								)}
							</div>
						</div>
					)}
				</div>
			</div>
		</FormWizardContainer>
	);
}
