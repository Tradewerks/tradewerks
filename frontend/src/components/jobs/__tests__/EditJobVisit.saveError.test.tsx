import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EditJobVisit from "../EditJobVisit";
import type { Job, JobVisit } from "../../../types/jobs";

const update = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("../../../hooks/useJobs", () => ({
	useUpdateJobVisitMutation: () => ({ mutateAsync: update.mutateAsync, isPending: false }),
	useAssignTechniciansToVisitMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useJobByIdQuery: () => ({ data: { id: "job-1", tax_snapshot: null, quote: null } as Job }),
	useReloadConflictedVisit: () => vi.fn(),
}));
vi.mock("../../../hooks/useTechnicians", () => ({
	useActiveTechniciansQuery: () => ({ data: [] }),
}));
vi.mock("../../../hooks/useVehicles", () => ({ useVehiclesQuery: () => ({ data: [] }) }));
vi.mock("../../../hooks/useInventory", () => ({ useAllInventoryQuery: () => ({ data: [] }) }));
vi.mock("../../../hooks/useAutoTaxMode", () => ({ useAutoTaxMode: () => false }));
vi.mock("../../../hooks/useTaxGroups", () => ({ useTaxGroups: () => ({ data: [] }) }));
vi.mock("../../../hooks/useEntitlements", () => ({ useModuleOn: () => false }));
vi.mock("../../ui/DatePicker", () => ({ default: () => null }));
vi.mock("../../ui/forms/TimeConstraints", () => ({ default: () => null }));
vi.mock("../../ui/forms/LineItemsSection", () => ({ default: () => null }));

const visit = {
	id: "v-1",
	job_id: "11111111-1111-4111-8111-111111111111",
	name: "Install",
	description: "Install furnace",
	scheduled_start_at: "2026-10-22T09:00:00.000Z",
	scheduled_end_at: "2026-10-22T17:00:00.000Z",
	visit_techs: [],
	line_items: [],
	tax_snapshot: null,
} as unknown as JobVisit;

describe("EditJobVisit save failure", () => {
	it("shows the save error instead of failing silently", async () => {
		update.mutateAsync.mockRejectedValueOnce(new Error("Visit is locked"));
		render(
			<EditJobVisit
				isModalOpen
				setIsModalOpen={vi.fn()}
				visit={visit}
				jobId="11111111-1111-4111-8111-111111111111"
				clientExempt={false}
			/>
		);
		for (let i = 0; i < 3; i++) {
			await userEvent.click(screen.getByRole("button", { name: /Next/ }));
		}
		await userEvent.click(screen.getByRole("button", { name: /Save Changes/ }));
		expect((await screen.findByRole("alert")).textContent).toBe("Visit is locked");
	});
});
