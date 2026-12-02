import { useCallback, useRef, useState } from "react";
import {
	NO_FIELD_ERRORS,
	focusFirstInvalid,
	hasFieldErrors,
	type FieldErrors,
} from "../../components/ui/forms/formErrors";

interface UseStepValidationOptions<T extends number> {
	currentStep: T;
	visitedSteps: Set<T>;
	/** Steps that hold inputs, in wizard order. Others always count as valid. */
	steps: readonly T[];
	/** Live errors for a step. Hidden from the UI until that step is revealed. */
	errorsForStep: (step: T) => FieldErrors;
	goNext: () => void;
	goToStep: (step: T) => void;
	/** Edit mode: any step is reachable once every step before it validates. */
	freeJumps?: boolean;
}

/**
 * Wizard validation shared by every multi-step form.
 *
 * Next stays enabled: on an invalid step it reveals that step's errors and
 * focuses the first one instead of advancing. A disabled Next refused
 * silently, and users jumped ahead by the step header instead.
 */
export function useStepValidation<T extends number>({
	currentStep,
	visitedSteps,
	steps,
	errorsForStep,
	goNext,
	goToStep,
	freeJumps = false,
}: UseStepValidationOptions<T>) {
	const [revealedSteps, setRevealedSteps] = useState<Set<T>>(() => new Set());
	const stepBodyRef = useRef<HTMLDivElement>(null);

	const revealStep = useCallback((step: T) => {
		setRevealedSteps((prev) => (prev.has(step) ? prev : new Set(prev).add(step)));
	}, []);

	const resetValidation = useCallback(() => setRevealedSteps(new Set()), []);

	const isStepValid = useCallback(
		(step: T) => !hasFieldErrors(errorsForStep(step)),
		[errorsForStep]
	);

	const firstInvalidStep = useCallback(
		(): T | null => steps.find((s) => !isStepValid(s)) ?? null,
		[steps, isStepValid]
	);

	const shownErrors = revealedSteps.has(currentStep)
		? errorsForStep(currentStep)
		: NO_FIELD_ERRORS;

	const handleNext = useCallback(() => {
		if (!isStepValid(currentStep)) {
			revealStep(currentStep);
			focusFirstInvalid(stepBodyRef.current);
			return;
		}
		goNext();
	}, [isStepValid, currentStep, revealStep, goNext]);

	// Backward is always free; forward needs every step before the target to
	// validate. Create mode also limits forward jumps to visited steps + the next one.
	const canGoToStep = useCallback(
		(target: T): boolean => {
			if (target <= currentStep) return true;
			for (const s of steps) {
				if (s >= target) break;
				if (!isStepValid(s)) return false;
			}
			if (freeJumps) return true;
			return visitedSteps.has(target) || target === currentStep + 1;
		},
		[currentStep, steps, isStepValid, freeJumps, visitedSteps]
	);

	/** Runs `run` when every step validates; otherwise opens the first bad step with errors shown. */
	const guardSubmit = useCallback(
		(run: () => void) => () => {
			const blocking = firstInvalidStep();
			if (blocking === null) {
				run();
				return;
			}
			revealStep(blocking);
			if (blocking !== currentStep) goToStep(blocking);
			focusFirstInvalid(stepBodyRef.current);
		},
		[firstInvalidStep, revealStep, currentStep, goToStep]
	);

	return {
		shownErrors,
		isStepValid,
		firstInvalidStep,
		handleNext,
		canGoToStep,
		guardSubmit,
		revealStep,
		resetValidation,
		stepBodyRef,
	};
}
