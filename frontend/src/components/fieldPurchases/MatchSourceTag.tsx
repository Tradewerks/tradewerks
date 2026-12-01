import { useTranslation } from "react-i18next";
import type { FieldPurchaseMatchSource } from "../../types/fieldPurchases";

/**
 * How a receipt line came to point at its catalog item. Blue-tinted neutral rather
 * than success green: a code match is the server's inference, not a confirmation,
 * so it must not read as "checked". Nothing for no link; a rejected match shows
 * only where `showDeclined` asks for it (the dispatcher's review).
 */
export function MatchSourceTag({
	source,
	showDeclined = false,
}: {
	source: FieldPurchaseMatchSource | null;
	showDeclined?: boolean;
}) {
	const { t } = useTranslation();
	if (!source) return null;
	if (source === "declined") {
		if (!showDeclined) return null;
		return (
			<span
				title={t("lines.matchRejectedTitle")}
				className="inline-flex flex-shrink-0 items-center rounded border border-border bg-surface px-1.5 py-px text-[11px] font-medium text-text-muted"
			>
				{t("lines.matchRejected")}
			</span>
		);
	}
	const isCode = source !== "manual";
	const tier = isCode ? t(`lines.matchTier.${source}`) : undefined;
	return (
		<span
			title={tier}
			aria-label={isCode ? `${t("lines.matchedByCode")}: ${tier}` : t("lines.manualMatch")}
			className="inline-flex flex-shrink-0 items-center rounded border border-primary-border bg-primary-bg px-1.5 py-px text-[11px] font-medium text-text-secondary"
		>
			{isCode ? t("lines.matchedByCode") : t("lines.manualMatch")}
		</span>
	);
}

export default MatchSourceTag;
