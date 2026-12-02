import { useId, type ReactNode } from "react";

/** Red border for an invalid control. Appended to a form's own input classes. */
export const FIELD_INVALID = "!border-error focus:!border-error";

const DEFAULT_LABEL =
	"block mb-0.5 lg:mb-1 text-xs font-medium text-text-tertiary uppercase tracking-wider";

export interface FieldControlProps {
	id: string;
	describedBy: string | undefined;
	invalid: boolean;
}

export interface FormFieldProps {
	label: ReactNode;
	required?: boolean;
	error?: string | null;
	/** Shown in the same slot as the error; the error replaces it while present. */
	hint?: ReactNode;
	hintTone?: "neutral" | "warning";
	/**
	 * `label` (default) puts the message on the label row so revealing it never
	 * moves the control. `below` is for controls with no usable label row (wide
	 * checkbox rows, table cells); its slot is always reserved, so it doesn't
	 * shift either — it just costs a line.
	 */
	errorPlacement?: "label" | "below";
	labelClassName?: string;
	className?: string;
	children: (control: FieldControlProps) => ReactNode;
}

/**
 * One labelled control with the app's standard error treatment: message on the
 * label row, `aria-invalid` + `aria-describedby` handed to the control.
 */
export function FormField({
	label,
	required = false,
	error,
	hint,
	hintTone = "neutral",
	errorPlacement = "label",
	labelClassName = DEFAULT_LABEL,
	className = "min-w-0",
	children,
}: FormFieldProps) {
	const id = useId();
	const msgId = `${id}-msg`;
	const hasError = !!error;
	const hasHint = hint !== undefined && hint !== null && hint !== false;
	const describedBy = hasError || hasHint ? msgId : undefined;

	return (
		<div className={className}>
			{errorPlacement === "label" ? (
				<FieldLabel
					htmlFor={id}
					required={required}
					error={error}
					hint={hint}
					hintTone={hintTone}
					messageId={msgId}
					className={labelClassName}
				>
					{label}
				</FieldLabel>
			) : (
				<label htmlFor={id} className={labelClassName}>
					{label}
					{required && <span aria-hidden> *</span>}
				</label>
			)}
			{children({ id, describedBy, invalid: hasError })}
			{errorPlacement === "below" && (
				<div className="mt-1 flex h-4 min-w-0">
					<FieldMessageSlot
						id={msgId}
						error={error}
						hint={hint}
						hintTone={hintTone}
					/>
				</div>
			)}
		</div>
	);
}

export interface FieldLabelProps {
	htmlFor?: string;
	children: ReactNode;
	required?: boolean;
	error?: string | null;
	hint?: ReactNode;
	hintTone?: "neutral" | "warning";
	/** Id for the error/hint node; point the control's `aria-describedby` at it. */
	messageId?: string;
	className?: string;
}

/**
 * The label row on its own, for forms that keep their own control markup:
 * label left, error (or hint) right. Give the control `aria-invalid` and
 * `aria-describedby={error || hint ? messageId : undefined}`.
 */
export function FieldLabel({
	htmlFor,
	children,
	required = false,
	error,
	hint,
	hintTone = "neutral",
	messageId,
	className = DEFAULT_LABEL,
}: FieldLabelProps) {
	return (
		<div className="flex items-start justify-between gap-3 min-w-0">
			<label htmlFor={htmlFor} className={`${className} shrink-0`}>
				{children}
				{required && <span aria-hidden> *</span>}
			</label>
			<FieldMessageSlot id={messageId} error={error} hint={hint} hintTone={hintTone} />
		</div>
	);
}

function FieldMessageSlot({
	id,
	error,
	hint,
	hintTone,
}: {
	id?: string;
	error?: string | null;
	hint?: ReactNode;
	hintTone?: "neutral" | "warning";
}) {
	if (error) return <FieldError id={id}>{error}</FieldError>;
	if (hint === undefined || hint === null || hint === false) return null;
	return (
		<span
			id={id}
			className={`flex min-w-0 items-center text-[11px] leading-4 ${
				hintTone === "warning" ? "text-warning-text" : "text-text-muted"
			}`}
		>
			{hint}
		</span>
	);
}

/** `aria-describedby` value for a control whose label row may show a message. */
// eslint-disable-next-line react-refresh/only-export-components
export function describedBy(messageId: string, error?: string | null, hint?: unknown) {
	return error || (hint !== undefined && hint !== null && hint !== false) ? messageId : undefined;
}

/**
 * The error text itself. Single line; truncated text stays readable via
 * `title` and, for screen readers, via the control's `aria-describedby`.
 */
export function FieldError({ id, children }: { id?: string; children?: string | null }) {
	if (!children) return null;
	return (
		<span
			id={id}
			title={children}
			className="min-w-0 truncate text-xs leading-4 text-error-text"
		>
			{children}
		</span>
	);
}

export default FormField;
