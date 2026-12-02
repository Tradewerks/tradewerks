import { useId, useMemo, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import FullPopup from "../ui/FullPopup";
import ClientPicker from "../clients/ClientPicker";
import { useSequencesQuery } from "../../hooks/useFollowups";
import { EnrollSchema, type EnrollInput } from "../../types/followups";
import { LABEL, INPUT } from "./shared";
import { FieldLabel, FIELD_INVALID, describedBy } from "../ui/forms/FormField";
import { FormFooterError } from "../ui/forms/FormFooterError";
import { useRevealedErrors, zodFieldErrors, type FieldErrors } from "../ui/forms/formErrors";
import { errorMessage } from "../../util/util";
import Dropdown from "../ui/Dropdown";

interface EnrollModalProps {
	isModalOpen: boolean;
	onClose: () => void;
	isPending: boolean;
	onSubmit: (data: EnrollInput) => Promise<void>;
}

export default function EnrollModal({ isModalOpen, onClose, isPending, onSubmit }: EnrollModalProps) {
	const { data: sequences } = useSequencesQuery();

	const [clientId, setClientId] = useState("");
	const [sequenceId, setSequenceId] = useState("");
	const [recipientEmail, setRecipientEmail] = useState("");
	const [scheduledAt, setScheduledAt] = useState("");
	const [submitError, setSubmitError] = useState<string | null>(null);
	const fid = useId();
	const bodyRef = useRef<HTMLDivElement>(null);

	const activeSequences = (sequences ?? []).filter((s) => s.is_active);
	const selectedSequence = activeSequences.find((s) => s.id === sequenceId);
	const isReminderSequence = selectedSequence?.trigger_type === "visit_scheduled";

	const fieldErrors = useMemo((): FieldErrors => {
		const parsed = EnrollSchema.safeParse({
			sequence_id: sequenceId,
			client_id: clientId,
			recipient_email: recipientEmail.trim() || null,
			scheduled_at: scheduledAt || null,
		});
		const out: FieldErrors = parsed.success ? {} : { ...zodFieldErrors(parsed.error) };
		// A reminder (visit_scheduled) sequence fires relative to a visit time; without
		// it the first step would send immediately. Require the anchor date here.
		if (isReminderSequence && !scheduledAt) out.scheduled_at = "Required";
		return out;
	}, [sequenceId, clientId, recipientEmail, scheduledAt, isReminderSequence]);
	const { shown: errors, attempt } = useRevealedErrors(fieldErrors, () => bodyRef.current);

	const handleSubmit = async () => {
		if (!attempt()) return;
		setSubmitError(null);

		const data: EnrollInput = {
			sequence_id: sequenceId,
			client_id: clientId,
			...(recipientEmail.trim() ? { recipient_email: recipientEmail.trim() } : {}),
			...(scheduledAt ? { scheduled_at: new Date(scheduledAt).toISOString() } : {}),
		};

		try {
			await onSubmit(data);
		} catch (e) {
			setSubmitError(errorMessage(e, "Failed to enroll client."));
		}
	};

	const content = (
		<div className="flex flex-col">
			<div className="flex items-center justify-between px-4 sm:px-5 pt-4 pb-3 border-b border-border flex-shrink-0">
				<h2 className="text-lg sm:text-xl font-bold text-text-primary whitespace-nowrap">
					Enroll Client
				</h2>
				<button
					onClick={onClose}
					className="p-1.5 text-text-tertiary hover:text-text-primary hover:bg-surface rounded transition-colors"
					disabled={isPending}
				>
					<X size={18} />
				</button>
			</div>

			<div ref={bodyRef} className="px-4 sm:px-5 pt-3 sm:pt-4 pb-4 space-y-4">
				<div>
					<FieldLabel error={errors.client_id} required className={LABEL}>
						Client
					</FieldLabel>
					<ClientPicker
						value={clientId}
						onChange={setClientId}
						placeholder="─Select a client─"
						disabled={isPending}
						error={!!errors.client_id}
					/>
				</div>

				<div>
					<FieldLabel
						htmlFor={`${fid}-sequence`}
						messageId={`${fid}-sequence-msg`}
						error={errors.sequence_id}
						required
						className={LABEL}
					>
						Sequence
					</FieldLabel>
					<Dropdown
						id={`${fid}-sequence`}
						value={sequenceId}
						onChange={(v) => setSequenceId(v)}
						error={!!errors.sequence_id}
						aria-describedby={describedBy(`${fid}-sequence-msg`, errors.sequence_id)}
						disabled={isPending}
						entries={
							<>
								<option value="">─Select a sequence─</option>
								{activeSequences.map((s) => (
									<option key={s.id} value={s.id}>
										{s.name}
									</option>
								))}
							</>
						}
					/>
					{activeSequences.length === 0 && (
						<p className="mt-1 text-xs text-text-muted">
							No active sequences available. Activate a sequence first.
						</p>
					)}
				</div>

				<div>
					<FieldLabel
						htmlFor={`${fid}-email`}
						messageId={`${fid}-email-msg`}
						error={errors.recipient_email}
						className={LABEL}
					>
						Recipient Email Override
					</FieldLabel>
					<input
						id={`${fid}-email`}
						type="email"
						value={recipientEmail}
						onChange={(e) => setRecipientEmail(e.target.value)}
						aria-invalid={!!errors.recipient_email}
						aria-describedby={describedBy(`${fid}-email-msg`, errors.recipient_email)}
						className={`${INPUT} ${errors.recipient_email ? FIELD_INVALID : ""}`}
						placeholder="Leave blank to use the client's primary contact"
						disabled={isPending}
					/>
				</div>

				<div>
					<FieldLabel
						htmlFor={`${fid}-scheduled`}
						messageId={`${fid}-scheduled-msg`}
						error={errors.scheduled_at}
						required={isReminderSequence}
						className={LABEL}
					>
						Scheduled At
					</FieldLabel>
					<input
						id={`${fid}-scheduled`}
						type="datetime-local"
						value={scheduledAt}
						onChange={(e) => setScheduledAt(e.target.value)}
						aria-invalid={!!errors.scheduled_at}
						aria-describedby={describedBy(`${fid}-scheduled-msg`, errors.scheduled_at)}
						className={`${INPUT} ${errors.scheduled_at ? FIELD_INVALID : ""}`}
						disabled={isPending}
					/>
					<p className="mt-1 text-xs text-text-muted">
						{isReminderSequence
							? "Required: the visit time. Reminder steps send before this."
							: "Anchor time for date-based sequences. Leave blank to start immediately."}
					</p>
				</div>
			</div>

			<div className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-border bg-base flex-shrink-0">
				<FormFooterError message={submitError} />
				<div className="flex items-center gap-2">
					<button
						onClick={onClose}
						disabled={isPending}
						className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border bg-transparent text-sm font-medium text-text-tertiary hover:text-text-primary hover:bg-surface hover:border-border-strong transition-colors whitespace-nowrap"
					>
						Cancel
					</button>
					<button
						onClick={handleSubmit}
						disabled={isPending}
						className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md bg-confirm hover:bg-confirm-hover text-sm font-semibold text-on-primary transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
					>
						{isPending && <Loader2 size={12} className="animate-spin" />}
						Enroll
					</button>
				</div>
			</div>
		</div>
	);

	return <FullPopup content={content} isModalOpen={isModalOpen} onClose={onClose} />;
}
