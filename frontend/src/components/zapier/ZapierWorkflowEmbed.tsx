import { useAuthStore } from "../../auth/authStore";
import { useResolvedTheme } from "../../hooks/useApplyTheme";
import { ZAPIER_EMBED_CLIENT_ID as CLIENT_ID } from "../../config/features";

const SDK = "https://cdn.zapier.com/packages/partner-sdk/v0/zapier-elements/zapier-elements";

export default function ZapierWorkflowEmbed() {
	const theme = useResolvedTheme();
	const name = useAuthStore((state) => state.user?.name ?? "User");
	const [first, ...rest] = name.split(" ");

	// async + precedence: React 19 hoists both into <head> once
	return (
		<>
			<script type="module" async src={`${SDK}.esm.js`} />
			<link rel="stylesheet" precedence="default" href={`${SDK}.css`} />
			<zapier-workflow
				client-id={CLIENT_ID}
				theme={theme}
				sign-up-first-name={first}
				sign-up-last-name={rest.join(" ")}
			/>
		</>
	);
}
