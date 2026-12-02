import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SuggestInput from "../SuggestInput";

const OPTIONS = ["Compressors", "Controls", "Refrigerants"];

function Harness({ onKeyDownOutside }: { onKeyDownOutside?: (e: KeyboardEvent) => void }) {
	const [value, setValue] = useState("");
	return (
		<div onKeyDown={(e) => onKeyDownOutside?.(e.nativeEvent)}>
			<SuggestInput
				value={value}
				onChange={setValue}
				suggestions={OPTIONS}
				ariaLabel="Category"
				className="input"
			/>
		</div>
	);
}

describe("SuggestInput", () => {
	it("opens on focus with every suggestion, and filters as you type", async () => {
		render(<Harness />);
		const input = screen.getByRole("combobox", { name: "Category" });
		await userEvent.click(input);
		expect(screen.getAllByRole("option")).toHaveLength(3);
		expect(input).toHaveAttribute("aria-expanded", "true");
		await userEvent.type(input, "co");
		const list = screen.getByRole("listbox", { name: "Category suggestions" });
		expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual([
			"Compressors",
			"Controls",
		]);
	});

	it("matches case-insensitively anywhere in the value", async () => {
		render(<Harness />);
		await userEvent.type(screen.getByRole("combobox"), "FRIG");
		expect(screen.getByRole("option", { name: "Refrigerants" })).toBeInTheDocument();
	});

	it("keeps free text and hides the list when nothing matches", async () => {
		render(<Harness />);
		const input = screen.getByRole("combobox");
		await userEvent.type(input, "Ductwork");
		expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
		expect(input).toHaveValue("Ductwork");
		expect(input).toHaveAttribute("aria-expanded", "false");
	});

	it("picks with a click", async () => {
		render(<Harness />);
		const input = screen.getByRole("combobox");
		await userEvent.type(input, "ref");
		await userEvent.click(screen.getByRole("option", { name: "Refrigerants" }));
		expect(input).toHaveValue("Refrigerants");
		expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
	});

	it("moves with arrow keys (wrapping), marks the active option, and picks on Enter", async () => {
		render(<Harness />);
		const input = screen.getByRole("combobox");
		await userEvent.click(input);
		await userEvent.keyboard("{ArrowUp}");
		const last = screen.getByRole("option", { name: "Refrigerants" });
		expect(last).toHaveAttribute("aria-selected", "true");
		expect(input).toHaveAttribute("aria-activedescendant", last.id);
		await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
		expect(input).toHaveValue("Controls");
	});

	it("keeps Escape from reaching the surrounding modal while the list is open", async () => {
		const outside = vi.fn();
		render(<Harness onKeyDownOutside={outside} />);
		await userEvent.click(screen.getByRole("combobox"));
		await userEvent.keyboard("{Escape}");
		expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
		expect(outside).not.toHaveBeenCalled();
		// Closed list: Escape is the modal's again.
		await userEvent.keyboard("{Escape}");
		expect(outside).toHaveBeenCalledTimes(1);
	});

	it("offers nothing once the value is exactly the single match", async () => {
		render(<Harness />);
		const input = screen.getByRole("combobox");
		await userEvent.type(input, "Controls");
		expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
	});
});
