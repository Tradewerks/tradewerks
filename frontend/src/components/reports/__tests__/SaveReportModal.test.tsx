import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import SaveReportModal from "../SaveReportModal";

const renderModal = (error: string | null = null, onSave = vi.fn()) =>
	render(
		<SaveReportModal isOpen onClose={() => {}} onSave={onSave} isSaving={false} error={error} />
	);

describe("SaveReportModal errors", () => {
	it("hides the name error until a save is attempted, then shows it on the label row", () => {
		const onSave = vi.fn();
		renderModal(null, onSave);
		const input = screen.getByLabelText("Report name");
		expect(input).toHaveAttribute("aria-invalid", "false");
		expect(screen.queryByText("Required")).not.toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: /Save Report/ }));

		expect(onSave).not.toHaveBeenCalled();
		expect(input).toHaveAttribute("aria-invalid", "true");
		expect(input).toHaveAttribute("aria-describedby", "save-report-name-msg");
		expect(screen.getByText("Required")).toHaveAttribute("id", "save-report-name-msg");

		fireEvent.change(input, { target: { value: "Weekly hours" } });
		expect(screen.queryByText("Required")).not.toBeInTheDocument();
	});

	it("shows a server error in the footer", () => {
		renderModal("Name already taken");
		expect(screen.getByRole("alert")).toHaveTextContent("Name already taken");
	});
});
