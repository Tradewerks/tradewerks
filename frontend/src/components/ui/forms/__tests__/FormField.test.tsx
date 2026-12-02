import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { z } from "zod";
import { FormField, FIELD_INVALID } from "../FormField";
import { FormFooterError } from "../FormFooterError";
import { zodFieldErrors } from "../formErrors";

function Field(props: Partial<Parameters<typeof FormField>[0]>) {
	return (
		<FormField label="Name" {...props}>
			{({ id, describedBy, invalid }) => (
				<input
					id={id}
					aria-invalid={invalid}
					aria-describedby={describedBy}
					className={invalid ? FIELD_INVALID : ""}
				/>
			)}
		</FormField>
	);
}

describe("FormField", () => {
	it("labels the control and stays quiet with no error or hint", () => {
		render(<Field />);
		const input = screen.getByLabelText("Name");
		expect(input).toHaveAttribute("aria-invalid", "false");
		expect(input).not.toHaveAttribute("aria-describedby");
	});

	it("puts the error on the label row and links it to the control", () => {
		render(<Field error="Required" />);
		const input = screen.getByLabelText("Name");
		expect(input).toHaveAttribute("aria-invalid", "true");
		const msg = document.getElementById(input.getAttribute("aria-describedby")!);
		expect(msg).toHaveTextContent("Required");
		expect(msg).toHaveAttribute("title", "Required");
		// Same row as the label, so revealing it can't push the input down.
		expect(msg!.parentElement).toBe(screen.getByText("Name").parentElement);
	});

	it("error replaces the hint in the shared slot", () => {
		const { rerender } = render(<Field hint="Similar: Capacitor" hintTone="warning" />);
		expect(screen.getByText("Similar: Capacitor")).toBeInTheDocument();
		rerender(<Field hint="Similar: Capacitor" error="Required" />);
		expect(screen.queryByText("Similar: Capacitor")).not.toBeInTheDocument();
		expect(screen.getByText("Required")).toBeInTheDocument();
	});

	it("below placement keeps its slot reserved when empty", () => {
		const { container } = render(<Field errorPlacement="below" />);
		expect(container.querySelector(".h-4")).toBeInTheDocument();
	});

	it("marks required with a visual asterisk only", () => {
		render(<Field required />);
		expect(screen.getByLabelText(/Name/)).toBeInTheDocument();
		expect(screen.getByText("*")).toHaveAttribute("aria-hidden");
	});
});

describe("FormFooterError", () => {
	it("renders a placeholder when empty and an alert when set", () => {
		const { container, rerender } = render(<FormFooterError message={null} />);
		expect(container.firstChild?.nodeName).toBe("SPAN");
		rerender(<FormFooterError message="Save failed" />);
		expect(screen.getByRole("alert")).toHaveTextContent("Save failed");
	});
});

describe("zodFieldErrors", () => {
	it("keeps the first message per path and fills the root key", () => {
		const schema = z.object({
			name: z.string().min(1, "Required"),
			address: z.object({ city: z.string().min(1, "City required") }),
		});
		const res = schema.safeParse({ name: "", address: { city: "" } });
		const errors = zodFieldErrors(res.success ? null : res.error);
		expect(errors.name).toBe("Required");
		expect(errors["address.city"]).toBe("City required");
		expect(errors.address).toBe("City required");
	});
});
