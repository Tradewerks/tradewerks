import { useId } from "react";
import type { ZodError } from "zod";
import { FieldLabel, FIELD_INVALID, describedBy } from "./FormField";
import { zodFieldErrors, type FieldErrors } from "./formErrors";
import { LABEL } from "./fieldStyles";
import {
	RecurringFrequencyValues,
	WeekdayValues,
	type RecurringFrequency,
	type Weekday,
} from "../../../types/recurringPlans";
import DatePicker from "../../ui/DatePicker";
import { UndoButton } from "./UndoButton";
import Dropdown from "../../ui/Dropdown";
import { RotateCcw } from "lucide-react";
import { INPUT } from "./fieldStyles";

interface ScheduleConfigurationProps {
	startDate: Date;
	endDate: Date | null;
	generationWindow: number;
	minAdvance: number;
	frequency: RecurringFrequency;
	interval: number;
	selectedWeekdays: Weekday[];
	monthDay: number | "";
	month: number | "";

	onStartDateChange: (date: Date | null) => void;
	onEndDateChange: (date: Date | null) => void;
	onGenerationWindowChange: (value: number) => void;
	onMinAdvanceChange: (value: number) => void;
	onFrequencyChange: (value: RecurringFrequency) => void;
	onIntervalChange: (value: number) => void;
	onToggleWeekday: (weekday: Weekday) => void;
	onMonthDayChange: (value: number | "") => void;
	onMonthChange: (value: number | "") => void;

	isLoading?: boolean;
	errors?: ZodError | null;
	/** Live step-validation errors (rule.* / field keys); win over `errors`. */
	stepErrors?: FieldErrors;
	mode?: "create" | "edit";

	/** IANA zone the plan runs in; display only, the server owns it. */
	timezone?: string;
	technicians?: { id: string; name: string }[];
	defaultTechnicianId?: string;
	onDefaultTechnicianChange?: (id: string) => void;

	originalStartDate?: Date;
	originalEndDate?: Date | null;

	isDirty?: (field: string) => boolean;
	onUndo?: (field: string) => void;
}

const MONTH_NAMES = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];

const ShortMonthNote = ({ day }: { day: number | "" }) =>
	day !== "" && day >= 29 ? (
		<p className="mt-0.5 text-[10px] text-text-muted">
			Short months use their last day.
		</p>
	) : null;


// Rule paths shown on their own controls here or in TimeConstraints.
const RULE_FIELDS = new Set([
	"rule.frequency",
	"rule.interval",
	"rule.by_weekday",
	"rule.by_month_day",
	"rule.by_month",
	"rule.arrival_constraint",
	"rule.finish_constraint",
	"rule.arrival_time",
	"rule.arrival_window_start",
	"rule.arrival_window_end",
	"rule.finish_time",
]);

export const ScheduleConfiguration = ({
	startDate,
	endDate,
	generationWindow,
	minAdvance,
	frequency,
	interval,
	selectedWeekdays,
	monthDay,
	month,
	onStartDateChange,
	onEndDateChange,
	onGenerationWindowChange,
	onMinAdvanceChange,
	onFrequencyChange,
	onIntervalChange,
	onToggleWeekday,
	onMonthDayChange,
	onMonthChange,
	isLoading = false,
	errors = null,
	stepErrors,
	mode = "create",
	timezone,
	technicians,
	defaultTechnicianId = "",
	onDefaultTechnicianChange,
	originalStartDate,
	originalEndDate,
	isDirty,
	onUndo,
}: ScheduleConfigurationProps) => {
	const fe = { ...zodFieldErrors(errors), ...stepErrors };
	const fid = useId();
	const ruleOther =
		Object.keys(fe).find((k) => k.startsWith("rule.") && !RULE_FIELDS.has(k)) ??
		(fe.rule && !Object.keys(fe).some((k) => k.startsWith("rule.")) ? "rule" : undefined);
	const ctl = (key: string) => ({
		id: `${fid}-${key}`,
		"aria-invalid": !!fe[key],
		"aria-describedby": describedBy(`${fid}-${key}-msg`, fe[key]),
	});
	const lbl = (key: string) => ({
		htmlFor: `${fid}-${key}`,
		messageId: `${fid}-${key}-msg`,
		error: fe[key],
		className: LABEL,
	});
	const inv = (key: string) => (fe[key] ? FIELD_INVALID : "");

	const getIntervalLabel = () => {
		const labels = {
			daily: interval === 1 ? "day" : "days",
			weekly: interval === 1 ? "week" : "weeks",
			monthly: interval === 1 ? "month" : "months",
			yearly: interval === 1 ? "year" : "years",
		};
		return labels[frequency] || "";
	};

	const showUndo = (field: string) =>
		mode === "edit" && !!isDirty && !!onUndo && isDirty(field);

	return (
		<div className="space-y-2 lg:space-y-3 pt-2 min-w-0">
			<div className="p-2.5 lg:p-3 bg-surface rounded-lg border border-border">
				<h3 className="text-xs lg:text-sm font-semibold mb-2 lg:mb-3 text-text-primary uppercase tracking-wider">
					Schedule Configuration
				</h3>
				{timezone && (
					<p className="mb-2 lg:mb-3 text-xs text-text-tertiary">
						Times are in {timezone}
					</p>
				)}

				{/* Dates + Windows */}
				<div className="grid grid-cols-2 gap-2 lg:gap-3 mb-2 lg:mb-3 min-w-0">
					{/* Start Date */}
					<div className="min-w-0">
						<FieldLabel {...lbl("starts_at")}>
							Start Date
						</FieldLabel>
						<div>
							<DatePicker
								id={ctl("starts_at").id}
								error={!!fe["starts_at"]}
								aria-describedby={ctl("starts_at")["aria-describedby"]}
								portal
								mode={mode}
								originalValue={originalStartDate}
								value={startDate}
								onChange={onStartDateChange}
								align="left"
								position="below"
							/>
						</div>
					</div>

					{/* End Date */}
					<div className="min-w-0">
						<FieldLabel {...lbl("ends_at")}>
							End Date
						</FieldLabel>
						<div>
							<DatePicker
								id={ctl("ends_at").id}
								error={!!fe["ends_at"]}
								aria-describedby={ctl("ends_at")["aria-describedby"]}
								portal
								mode={mode}
								originalValue={originalEndDate}
								value={endDate}
								onChange={onEndDateChange}
								align="right"
								position="below"
							/>
						</div>
					</div>

					{/* Generation Window */}
					<div className="min-w-0">
						<FieldLabel
							{...lbl("generation_window_days")}
							required
						>
							Generation Window (days)
						</FieldLabel>
						<div className="relative min-w-0">
							<input
								{...ctl("generation_window_days")}
								type="number"
								min="1"
								value={generationWindow}
								onChange={(e) =>
									onGenerationWindowChange(
										parseInt(
											e.target
												.value
										) || 30
									)
								}
								disabled={isLoading}
								className={`${INPUT} pr-8 ${inv("generation_window_days")}`}
								placeholder="30"
							/>
							{showUndo("generationWindow") && (
								<UndoButton
									show
									onUndo={() =>
										onUndo!(
											"generationWindow"
										)
									}
									disabled={isLoading}
								/>
							)}
						</div>
					</div>

					{/* Min Advance */}
					<div className="min-w-0">
						<FieldLabel {...lbl("min_advance_days")} required>
							Min. Advance (days)
						</FieldLabel>
						<div className="relative min-w-0">
							<input
								{...ctl("min_advance_days")}
								type="number"
								min="0"
								value={minAdvance}
								onChange={(e) =>
									onMinAdvanceChange(
										parseInt(
											e.target
												.value
										) || 1
									)
								}
								disabled={isLoading}
								className={`${INPUT} pr-8 ${inv("min_advance_days")}`}
								placeholder="1"
							/>
							{showUndo("minAdvance") && (
								<UndoButton
									show
									onUndo={() =>
										onUndo!(
											"minAdvance"
										)
									}
									disabled={isLoading}
								/>
							)}
						</div>
					</div>
				</div>

				{onDefaultTechnicianChange && (
					<div className="mb-2 lg:mb-3 min-w-0">
						<label
							htmlFor="plan-default-technician"
							className={LABEL}
						>
							Default Technician
						</label>
						<Dropdown
							id="plan-default-technician"
							entries={
								<>
									<option value="">
										Unassigned
									</option>
									{(technicians ?? []).map(
										(t) => (
											<option
												key={
													t.id
												}
												value={
													t.id
												}
											>
												{
													t.name
												}
											</option>
										)
									)}
								</>
							}
							value={defaultTechnicianId}
							onChange={onDefaultTechnicianChange}
							disabled={isLoading}
						/>
						<p className="mt-0.5 text-[10px] text-text-muted">
							Assigned to each new visit this plan
							generates.
						</p>
					</div>
				)}

				{/* Recurrence Pattern */}
				<div className="border-t border-border pt-2 lg:pt-3">
					<FieldLabel
						error={ruleOther ? fe[ruleOther] : undefined}
						className={LABEL}
					>
						Recurrence Pattern
					</FieldLabel>

					<div className="grid grid-cols-2 gap-2 lg:gap-3 mb-2 lg:mb-3 min-w-0">
						{/* Frequency */}
						<div className="min-w-0">
							<FieldLabel
								{...lbl("rule.frequency")}
							>
								Frequency
							</FieldLabel>
							<div className="relative min-w-0">
								<Dropdown
									id={`${fid}-rule.frequency`}
									aria-describedby={describedBy(
										`${fid}-rule.frequency-msg`,
										fe["rule.frequency"]
									)}
									error={
										!!fe[
											"rule.frequency"
										]
									}
									entries={RecurringFrequencyValues.map(
										(freq) => (
											<option
												key={
													freq
												}
												value={
													freq
												}
											>
												{freq
													.charAt(
														0
													)
													.toUpperCase() +
													freq.slice(
														1
													)}
											</option>
										)
									)}
									value={frequency}
									onChange={(v) =>
										onFrequencyChange(
											v as RecurringFrequency
										)
									}
									disabled={isLoading}
								/>
								{showUndo("frequency") && (
									<UndoButton
										show
										onUndo={() =>
											onUndo!(
												"frequency"
											)
										}
										position="right-9"
										disabled={isLoading}
									/>
								)}
							</div>
						</div>

						{/* Interval */}
						<div className="min-w-0">
							<FieldLabel
								{...lbl("rule.interval")}
								required
							>
								Repeat Every
							</FieldLabel>
							<div className="relative min-w-0">
								<input
									{...ctl("rule.interval")}
									type="number"
									min="1"
									value={interval}
									onChange={(e) =>
										onIntervalChange(
											parseInt(
												e
													.target
													.value
											) || 1
										)
									}
									disabled={isLoading}
									className={`${INPUT} pr-16 ${inv("rule.interval")}`}
									placeholder="1"
								/>
								{showUndo("interval") && (
									<UndoButton
										show
										onUndo={() =>
											onUndo!(
												"interval"
											)
										}
										position="right-16"
										disabled={isLoading}
									/>
								)}
								<span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-tertiary text-xs pointer-events-none">
									{getIntervalLabel()}
								</span>
							</div>
						</div>
					</div>

					{/* Weekly */}
					{frequency === "weekly" && (
						<div className="mt-2 lg:mt-3">
							<div className="flex items-center gap-2 mb-1.5">
								<FieldLabel
									messageId={`${fid}-rule.by_weekday-msg`}
									error={
										fe[
											"rule.by_weekday"
										]
									}
									required
									className="text-xs font-medium text-text-tertiary uppercase tracking-wider"
								>
									Repeat On
								</FieldLabel>
								{showUndo("selectedWeekdays") && (
									<button
										type="button"
										title="Undo"
										onClick={() =>
											onUndo!(
												"selectedWeekdays"
											)
										}
										disabled={isLoading}
										className="text-text-tertiary hover:text-text-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
									>
										<RotateCcw
											size={12}
										/>
									</button>
								)}
							</div>
							<div className="flex flex-wrap gap-1.5">
								{WeekdayValues.map((day) => (
									<button
										key={day}
										type="button"
										onClick={() =>
											onToggleWeekday(
												day
											)
										}
										disabled={isLoading}
										className={`px-2 py-1 rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
											selectedWeekdays.includes(
												day
											)
												? "bg-primary-hover text-on-primary"
												: "bg-surface-raised text-text-secondary hover:bg-border-subtle"
										}`}
									>
										{day}
									</button>
								))}
							</div>
						</div>
					)}

					{/* Monthly */}
					{frequency === "monthly" && (
						<div className="mt-2 lg:mt-3 min-w-0">
							<FieldLabel
								{...lbl("rule.by_month_day")}
								required
							>
								Day of Month
							</FieldLabel>
							<div className="relative min-w-0">
								<input
									{...ctl(
										"rule.by_month_day"
									)}
									type="number"
									min="1"
									max="31"
									value={monthDay}
									onChange={(e) =>
										onMonthDayChange(
											e.target
												.value
												? parseInt(
														e
															.target
															.value
													)
												: ""
										)
									}
									disabled={isLoading}
									className={`${INPUT} pr-8 ${inv("rule.by_month_day")}`}
									placeholder="1–31"
								/>
								{showUndo("monthDay") && (
									<UndoButton
										show
										onUndo={() =>
											onUndo!(
												"monthDay"
											)
										}
										disabled={isLoading}
									/>
								)}
							</div>
							<ShortMonthNote day={monthDay} />
						</div>
					)}

					{/* Yearly */}
					{frequency === "yearly" && (
						<div className="grid grid-cols-2 gap-2 lg:gap-3 mt-2 lg:mt-3 min-w-0">
							<div className="min-w-0">
								<FieldLabel
									{...lbl("rule.by_month")}
									required
								>
									Month
								</FieldLabel>
								<div className="relative min-w-0">
									<Dropdown
										id={`${fid}-rule.by_month`}
										aria-describedby={describedBy(
											`${fid}-rule.by_month-msg`,
											fe[
												"rule.by_month"
											]
										)}
										error={
											!!fe[
												"rule.by_month"
											]
										}
										entries={
											<>
												<option value="">
													Select
													month
												</option>
												{MONTH_NAMES.map(
													(
														m,
														i
													) => (
														<option
															key={
																i
															}
															value={
																i +
																1
															}
														>
															{
																m
															}
														</option>
													)
												)}
											</>
										}
										value={
											month !== ""
												? String(
														month
													)
												: ""
										}
										onChange={(v) =>
											onMonthChange(
												v
													? parseInt(
															v
														)
													: ""
											)
										}
										disabled={isLoading}
									/>
									{showUndo("month") && (
										<UndoButton
											show
											onUndo={() =>
												onUndo!(
													"month"
												)
											}
											position="right-9"
											disabled={
												isLoading
											}
										/>
									)}
								</div>
							</div>

							<div className="min-w-0">
								<FieldLabel
									{...lbl(
										"rule.by_month_day"
									)}
									required
								>
									Day of Month
								</FieldLabel>
								<div className="relative min-w-0">
									<input
										{...ctl(
											"rule.by_month_day"
										)}
										type="number"
										min="1"
										max="31"
										value={monthDay}
										onChange={(e) =>
											onMonthDayChange(
												e
													.target
													.value
													? parseInt(
															e
																.target
																.value
														)
													: ""
											)
										}
										disabled={isLoading}
										className={`${INPUT} pr-8 ${inv("rule.by_month_day")}`}
										placeholder="1–31"
									/>
									{showUndo("monthDay") && (
										<UndoButton
											show
											onUndo={() =>
												onUndo!(
													"monthDay"
												)
											}
											disabled={
												isLoading
											}
										/>
									)}
								</div>
								<ShortMonthNote day={monthDay} />
							</div>
						</div>
					)}
				</div>
			</div>
		</div>
	);
};
