import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import SupplierFormModal from "../SupplierFormModal";
import type { Supplier } from "../../../types/suppliers";

vi.mock("../../../hooks/useSuppliers", () => ({
	useCreateSupplier: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useUpdateSupplier: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("../../ui/useToast", () => ({
	useToast: () => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

describe("SupplierFormModal seeds", () => {
	it("a fresh create takes the seeded name and phone", () => {
		render(
			<SupplierFormModal
				isOpen
				onClose={vi.fn()}
				editing={null}
				initialName="Acme Parts"
				initialPhone="(555) 010-0199"
			/>
		);
		expect(screen.getByRole("textbox", { name: "Phone" })).toHaveValue("(555) 010-0199");
		expect(screen.getByDisplayValue("Acme Parts")).toBeInTheDocument();
	});

	it("editing ignores the phone seed", () => {
		render(
			<SupplierFormModal
				isOpen
				onClose={vi.fn()}
				editing={{ id: "s1", name: "Ferguson", phone: null } as unknown as Supplier}
				initialPhone="(555) 010-0199"
			/>
		);
		expect(screen.getByRole("textbox", { name: "Phone" })).toHaveValue("");
	});
});
