import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import CreateMaintenanceReminderModal from "../CreateMaintenanceReminderModal";

const mutateAsync = vi.fn();
const toastError = vi.fn();

vi.mock("../../../../hooks/useVehicles", () => ({
	useCreateMaintenanceReminderMutation: () => ({ mutateAsync, isPending: false }),
	useVehicleOdometer: () => null,
}));
vi.mock("../../../ui/useToast", () => ({
	useToast: () => ({ error: toastError, success: vi.fn() }),
}));

describe("CreateMaintenanceReminderModal errors", () => {
	it("shows validation on the label rows, not as a toast", async () => {
		const user = userEvent.setup();
		render(
			<MemoryRouter>
				<CreateMaintenanceReminderModal
					vehicleId="v1"
					isModalOpen
					setIsModalOpen={vi.fn()}
				/>
			</MemoryRouter>
		);
		expect(screen.queryByText("Pick a category")).not.toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Create reminder" }));

		expect(mutateAsync).not.toHaveBeenCalled();
		expect(toastError).not.toHaveBeenCalled();
		expect(screen.getByText("Pick a category")).toBeInTheDocument();
		expect(screen.getByText("Required")).toBeInTheDocument();
		expect(screen.getByText("Set miles or a time")).toBeInTheDocument();
		expect(screen.getByRole("group", { name: "Category" })).toHaveAttribute(
			"aria-invalid",
			"true"
		);
	});
});
