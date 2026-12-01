import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import VerdictCards, { type Verdict } from "./VerdictCards";

const CONSEQUENCES: Record<Verdict, string> = {
	catalog: "Point these lines at an existing part.",
	new: "Add it to the catalog, then point these lines at it.",
	not_stock: "Keep the lines billable; stop asking about it.",
};

function renderCards() {
	return render(
		<VerdictCards consequences={CONSEQUENCES}>
			{(v) => (
				<div data-testid={`body-${v}`}>
					<input aria-label={`${v} input`} />
					<button type="button">{`${v} action`}</button>
				</div>
			)}
		</VerdictCards>
	);
}

describe("VerdictCards", () => {
	test("defaults to Already in catalog and renders only its body", () => {
		renderCards();
		expect(screen.getByText("What is this?")).toBeInTheDocument();
		const radios = screen.getAllByRole("radio");
		expect(radios).toHaveLength(3);
		expect(screen.getByRole("radio", { name: /Already in catalog/ })).toHaveAttribute(
			"aria-checked",
			"true"
		);
		expect(screen.getByRole("radio", { name: /New part/ })).toHaveAttribute(
			"aria-checked",
			"false"
		);
		expect(screen.getByTestId("body-catalog")).toBeInTheDocument();
		expect(screen.queryByTestId("body-new")).not.toBeInTheDocument();
		expect(screen.queryByTestId("body-not_stock")).not.toBeInTheDocument();
	});

	test("clicking New part selects it and focuses the first field in its body", async () => {
		const user = userEvent.setup();
		renderCards();
		await user.click(screen.getByRole("radio", { name: /New part/ }));
		expect(screen.getByRole("radio", { name: /New part/ })).toHaveAttribute(
			"aria-checked",
			"true"
		);
		expect(screen.getByTestId("body-new")).toBeInTheDocument();
		expect(screen.queryByTestId("body-catalog")).not.toBeInTheDocument();
		expect(screen.getByLabelText("new input")).toHaveFocus();
	});

	test("mounting focuses nothing", () => {
		renderCards();
		expect(document.activeElement).toBe(document.body);
	});

	test("arrow keys move the selection within the radiogroup", async () => {
		const user = userEvent.setup();
		renderCards();
		const catalog = screen.getByRole("radio", { name: /Already in catalog/ });
		expect(catalog).toHaveAttribute("tabindex", "0");
		expect(screen.getByRole("radio", { name: /New part/ })).toHaveAttribute(
			"tabindex",
			"-1"
		);
		catalog.focus();
		await user.keyboard("{ArrowLeft}");
		const notStock = screen.getByRole("radio", { name: /Not a stock part/ });
		expect(notStock).toHaveAttribute("aria-checked", "true");
		expect(notStock).toHaveAttribute("tabindex", "0");
		expect(notStock).toHaveFocus();
	});

	test("ArrowRight selects New part and keeps focus on its radio, not the body", async () => {
		const user = userEvent.setup();
		renderCards();
		screen.getByRole("radio", { name: /Already in catalog/ }).focus();
		await user.keyboard("{ArrowRight}");
		const newPart = screen.getByRole("radio", { name: /New part/ });
		expect(newPart).toHaveAttribute("aria-checked", "true");
		expect(screen.getByTestId("body-new")).toBeInTheDocument();
		expect(document.activeElement).toBe(newPart);
	});
});
