/**
 * Save/server error for a modal footer's left slot. Sits beside the button that
 * caused it and renders a placeholder when empty, so the footer row never
 * reflows. Pair with `errorMessage()` from util.
 */
export function FormFooterError({ message }: { message: string | null | undefined }) {
	if (!message) return <span />;
	return (
		<p role="alert" title={message} className="min-w-0 truncate text-xs text-error-text">
			{message}
		</p>
	);
}

export default FormFooterError;
