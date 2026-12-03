import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router-dom";

vi.mock("../../api/authenticate", () => ({
	checkResetTokenCall: vi.fn(async () => "valid"),
	resetPasswordCall: vi.fn(async () => undefined),
}));
import { checkResetTokenCall, resetPasswordCall } from "../../api/authenticate";
import ResetPasswordPage from "../ResetPasswordPage";

describe("ResetPasswordPage token in the URL", () => {
	it("strips the token from the URL but still uses it after re-renders", async () => {
		// BrowserRouter, not MemoryRouter: the page rewrites the real window.location.
		window.history.replaceState(null, "", "/reset-password?token=t1&role=dispatcher");
		render(
			<BrowserRouter>
				<ResetPasswordPage />
			</BrowserRouter>
		);

		expect(window.location.search).toBe("");
		expect(window.location.pathname).toBe("/reset-password");
		expect(checkResetTokenCall).toHaveBeenCalledWith("t1", "dispatcher");

		// The "checking" -> "input" re-render happens after the URL is clean.
		await screen.findByRole("heading", { name: "Reset Password" });
		const [password, confirm] =
			document.querySelectorAll<HTMLInputElement>('input[type="password"]');
		await userEvent.type(password, "Secret123!");
		await userEvent.type(confirm, "Secret123!");
		await userEvent.click(screen.getByRole("button", { name: "Reset Password" }));

		await waitFor(() =>
			expect(resetPasswordCall).toHaveBeenCalledWith(
				"t1",
				"Secret123!",
				"dispatcher"
			)
		);
	});
});
