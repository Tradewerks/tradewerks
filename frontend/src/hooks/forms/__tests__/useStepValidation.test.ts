import { renderHook, act } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { useStepValidation } from "../useStepValidation";
import type { FieldErrors } from "../../../components/ui/forms/formErrors";

type Step = 1 | 2 | 3;

function setup(opts: {
	step?: Step;
	errors?: Partial<Record<Step, FieldErrors>>;
	visited?: Step[];
	freeJumps?: boolean;
}) {
	const goNext = vi.fn();
	const goToStep = vi.fn();
	const errors = opts.errors ?? {};
	const hook = renderHook(() =>
		useStepValidation<Step>({
			currentStep: opts.step ?? 1,
			visitedSteps: new Set(opts.visited ?? [opts.step ?? 1]),
			steps: [1, 2],
			errorsForStep: (s) => errors[s] ?? {},
			goNext,
			goToStep,
			freeJumps: opts.freeJumps,
		})
	);
	return { ...hook, goNext, goToStep };
}

describe("useStepValidation", () => {
	test("hides errors until Next, then reveals them without advancing", () => {
		const { result, goNext } = setup({ errors: { 1: { name: "Required" } } });
		expect(result.current.shownErrors).toEqual({});
		act(() => result.current.handleNext());
		expect(goNext).not.toHaveBeenCalled();
		expect(result.current.shownErrors).toEqual({ name: "Required" });
	});

	test("advances when the step is valid", () => {
		const { result, goNext } = setup({});
		act(() => result.current.handleNext());
		expect(goNext).toHaveBeenCalledOnce();
	});

	test("forward header jumps need every earlier step valid", () => {
		const blocked = setup({ errors: { 1: { name: "Required" } } });
		expect(blocked.result.current.canGoToStep(2)).toBe(false);
		const ok = setup({});
		expect(ok.result.current.canGoToStep(2)).toBe(true);
		// Create mode: not-yet-visited steps beyond the next one stay closed.
		expect(ok.result.current.canGoToStep(3)).toBe(false);
		expect(setup({ freeJumps: true }).result.current.canGoToStep(3)).toBe(true);
	});

	test("backward jumps are always free", () => {
		const { result } = setup({ step: 2, errors: { 1: { name: "Required" } } });
		expect(result.current.canGoToStep(1)).toBe(true);
	});

	test("guardSubmit sends the user to the first invalid step with errors revealed", () => {
		const run = vi.fn();
		const { result, goToStep } = setup({
			step: 3,
			visited: [1, 2, 3],
			errors: { 2: { qty: "Required" } },
		});
		act(() => result.current.guardSubmit(run)());
		expect(run).not.toHaveBeenCalled();
		expect(goToStep).toHaveBeenCalledWith(2);
	});

	test("guardSubmit runs when every step is valid", () => {
		const run = vi.fn();
		const { result } = setup({ step: 3, visited: [1, 2, 3] });
		act(() => result.current.guardSubmit(run)());
		expect(run).toHaveBeenCalledOnce();
	});
});
