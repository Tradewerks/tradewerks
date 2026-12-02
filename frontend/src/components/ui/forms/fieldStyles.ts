// One look for every dispatcher form control. Forms import these instead of
// keeping their own copies, which had drifted into 13 variants.

export const LABEL =
	"block mb-0.5 lg:mb-1 text-xs font-medium text-text-tertiary uppercase tracking-wider";

export const INPUT =
	"border border-border px-2.5 h-[34px] w-full rounded bg-base text-text-primary text-sm lg:text-base focus:border-primary focus:outline-none transition-colors min-w-0 disabled:opacity-60";

// `block` matters: an inline-block textarea sits on a text baseline and leaves
// a ~6px strip under it, which read as extra space above the next field.
export const TEXTAREA =
	"block border border-border px-2.5 py-1.5 lg:py-2 w-full rounded bg-base text-text-primary text-sm lg:text-base resize-none focus:border-primary focus:outline-none transition-colors min-w-0 disabled:opacity-60";
