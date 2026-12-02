import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import TimeConstraints from "../TimeConstraints";

vi.mock("../../TimePicker", () => ({ default: () => <input aria-label="time" /> }));

describe("TimeConstraints errors", () => {
	it("puts each error on its own input's label row", () => {
		render(
			<TimeConstraints
				initialArrivalConstraint="at"
				initialFinishConstraint="by"
				errors={{
					arrival_time: "Arrival required",
					finish_time: "Finish required",
				}}
			/>
		);
		const arrival = screen.getByText("Arrival required");
		const finish = screen.getByText("Finish required");
		expect(arrival.parentElement?.textContent).toContain("Time");
		expect(finish.parentElement?.textContent).toContain("Deadline");
	});

	it("renders no error text without errors", () => {
		const { container } = render(<TimeConstraints />);
		expect(container.querySelector(".text-error-text")).toBeNull();
	});
});
