import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AxiosError, type AxiosResponse } from "axios";
import EditVehicle from "../EditVehicle";
import type { Vehicle } from "../../../types/vehicles";

const mutateAsync = vi.fn();

vi.mock("../../../hooks/useVehicles", () => ({
	useUpdateVehicleMutation: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("../../ui/AddressForm", () => ({ default: () => null }));

const vehicle = {
	id: "v1",
	name: "Unit 4",
	type: "Van",
	license_plate: "ABC-1234",
	year: 2021,
	make: null,
	model: null,
	color: null,
	status: "active",
	notes: null,
	current_odometer_mi: null,
	stored_at: null,
	stored_at_coords: null,
} as unknown as Vehicle;

const renderEdit = () =>
	render(
		<MemoryRouter>
			<EditVehicle isOpen onClose={vi.fn()} vehicle={vehicle} />
		</MemoryRouter>
	);

describe("EditVehicle errors", () => {
	beforeEach(() => mutateAsync.mockReset());

	it("shows no field errors before the first save", () => {
		renderEdit();
		expect(screen.queryByText("Required")).not.toBeInTheDocument();
	});

	it("puts a cleared required field's error on its label row and does not save", async () => {
		const user = userEvent.setup();
		renderEdit();
		const name = screen.getByDisplayValue("Unit 4");
		await user.clear(name);
		await user.click(screen.getByRole("button", { name: "Save Changes" }));

		expect(mutateAsync).not.toHaveBeenCalled();
		expect(name).toHaveAttribute("aria-invalid", "true");
		const msg = screen.getByText("Required");
		expect(name).toHaveAttribute("aria-describedby", msg.id);
		// Label row, not below the control.
		expect(msg.parentElement).toContainElement(screen.getByText("Name"));
	});

	it("surfaces a failed save instead of swallowing it", async () => {
		const user = userEvent.setup();
		mutateAsync.mockRejectedValueOnce(
			new AxiosError("400", "ERR_BAD_REQUEST", undefined, undefined, {
				status: 400,
				data: { error: { code: "CONFLICT", message: "Plate already in use" } },
			} as AxiosResponse)
		);
		renderEdit();
		await user.click(screen.getByRole("button", { name: "Save Changes" }));

		expect(await screen.findByRole("alert")).toHaveTextContent("Plate already in use");
	});
});
