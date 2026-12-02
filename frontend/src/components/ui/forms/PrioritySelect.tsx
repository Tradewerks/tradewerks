import { useId, type ReactNode, type RefObject } from "react";
import Dropdown from "../Dropdown";
import { FieldLabel, describedBy } from "./FormField";
import { LABEL } from "./fieldStyles";
import { PriorityValues, type Priority } from "../../../types/common";

const OPTIONS = PriorityValues.map((v) => (
	<option key={v} value={v} className="text-black">
		{v}
	</option>
));

export const DEFAULT_PRIORITY: Priority = "Medium";

interface PrioritySelectProps {
	/** Controlled value. Omit and pass `refToApply` for an uncontrolled select. */
	value?: Priority;
	defaultValue?: Priority;
	onChange?: (value: Priority) => void;
	refToApply?: RefObject<HTMLSelectElement | null>;
	error?: string | null;
	disabled?: boolean;
	/** Rendered inside the control's relative box — e.g. an UndoButton at right-9. */
	trailing?: ReactNode;
}

/** The one Priority field: same label, marker, options and default on every form. */
export function PrioritySelect({
	value,
	defaultValue = DEFAULT_PRIORITY,
	onChange,
	refToApply,
	error,
	disabled = false,
	trailing,
}: PrioritySelectProps) {
	const id = useId();
	const msgId = `${id}-msg`;
	return (
		<div className="min-w-0">
			<FieldLabel
				htmlFor={id}
				messageId={msgId}
				error={error}
				className={LABEL}
			>
				Priority
			</FieldLabel>
			<div className="relative">
				<Dropdown
					id={id}
					aria-describedby={describedBy(msgId, error)}
					entries={OPTIONS}
					{...(value !== undefined ? { value } : { defaultValue })}
					refToApply={refToApply}
					onChange={
						onChange
							? (v) => onChange(v as Priority)
							: undefined
					}
					disabled={disabled}
					error={!!error}
				/>
				{trailing}
			</div>
		</div>
	);
}

export default PrioritySelect;
