import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";

const PANEL_MAX_HEIGHT = 192;
const VIEWPORT_MARGIN = 16;

export interface SuggestInputProps {
	value: string;
	onChange: (value: string) => void;
	/** Values already in use. Typing anything else is still accepted. */
	suggestions: readonly string[];
	placeholder?: string;
	disabled?: boolean;
	/** Field label for assistive tech; the visible label sits outside. */
	ariaLabel: string;
	/** The caller's input classes, so validation styling stays theirs. */
	className: string;
	"aria-invalid"?: boolean;
	"aria-describedby"?: string;
	id?: string;
}

function Highlighted({ text, query }: { text: string; query: string }) {
	const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
	if (at < 0) return <>{text}</>;
	return (
		<>
			{text.slice(0, at)}
			<span className="font-semibold text-text-primary">{text.slice(at, at + query.length)}</span>
			{text.slice(at + query.length)}
		</>
	);
}

/**
 * Free-text input with themed suggestions — the app's replacement for a native
 * <datalist>, which renders in OS chrome. The list is portaled to <body> for the
 * same reason as SupplierPicker's: modal bodies and Cards clip overflow.
 */
export default function SuggestInput({
	value,
	onChange,
	suggestions,
	placeholder,
	disabled,
	ariaLabel,
	className,
	"aria-invalid": ariaInvalid,
	"aria-describedby": ariaDescribedBy,
	id,
}: SuggestInputProps) {
	const [open, setOpen] = useState(false);
	const [active, setActive] = useState(-1);
	const inputRef = useRef<HTMLInputElement>(null);
	const panelRef = useRef<HTMLUListElement>(null);
	const [panelStyle, setPanelStyle] = useState<CSSProperties | null>(null);
	const listId = useId();

	const query = value.trim();
	const matches = useMemo(() => {
		const q = query.toLowerCase();
		const filtered = q ? suggestions.filter((s) => s.toLowerCase().includes(q)) : suggestions;
		// Nothing to offer once the field already holds exactly the one match.
		return filtered.length === 1 && filtered[0] === value ? [] : filtered;
	}, [suggestions, query, value]);
	const showList = open && matches.length > 0;

	useLayoutEffect(() => {
		if (!showList) {
			setPanelStyle(null);
			return;
		}
		const rect = inputRef.current?.getBoundingClientRect();
		if (!rect) return;
		const spaceBelow = window.innerHeight - rect.bottom;
		const flipUp = spaceBelow < PANEL_MAX_HEIGHT + VIEWPORT_MARGIN && rect.top > spaceBelow;
		setPanelStyle(
			flipUp
				? { position: "fixed", left: rect.left, width: rect.width, bottom: window.innerHeight - rect.top + 4 }
				: { position: "fixed", left: rect.left, width: rect.width, top: rect.bottom + 4 },
		);
	}, [showList]);

	// Closes rather than tracks on scroll/resize, ignoring the list's own scroll.
	useEffect(() => {
		if (!showList) return;
		const onScroll = (e: Event) => {
			if (e.target instanceof Node && panelRef.current?.contains(e.target)) return;
			setOpen(false);
		};
		const close = () => setOpen(false);
		window.addEventListener("scroll", onScroll, true);
		window.addEventListener("resize", close);
		return () => {
			window.removeEventListener("scroll", onScroll, true);
			window.removeEventListener("resize", close);
		};
	}, [showList]);

	useEffect(() => {
		if (active < 0) return;
		panelRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
	}, [active]);

	const pick = (s: string) => {
		onChange(s);
		setOpen(false);
		setActive(-1);
	};

	const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.key === "ArrowDown") {
			e.preventDefault();
			setOpen(true);
			setActive((i) => (matches.length ? (i + 1) % matches.length : -1));
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			setActive((i) => (matches.length ? (i <= 0 ? matches.length - 1 : i - 1) : -1));
		} else if (e.key === "Enter" && showList && active >= 0) {
			e.preventDefault();
			pick(matches[active]);
		} else if (e.key === "Escape" && showList) {
			// The surrounding modal closes on Escape; with the list open, Escape is the list's.
			e.stopPropagation();
			setOpen(false);
			setActive(-1);
		}
	};

	return (
		<>
			<input
				ref={inputRef}
				type="text"
				role="combobox"
				aria-label={ariaLabel}
				aria-autocomplete="list"
				aria-expanded={showList}
				aria-controls={listId}
				aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
				aria-invalid={ariaInvalid}
				aria-describedby={ariaDescribedBy}
				id={id}
				autoComplete="off"
				value={value}
				onChange={(e) => {
					onChange(e.target.value);
					setOpen(true);
					setActive(-1);
				}}
				onFocus={() => setOpen(true)}
				onBlur={() => setOpen(false)}
				onKeyDown={onKeyDown}
				placeholder={placeholder}
				disabled={disabled}
				className={className}
			/>
			{showList &&
				panelStyle &&
				createPortal(
					<ul
						ref={panelRef}
						id={listId}
						role="listbox"
						aria-label={`${ariaLabel} suggestions`}
						style={panelStyle}
						// Keeps focus in the input, so a click or scrollbar drag doesn't blur-close the list first.
						onMouseDown={(e) => e.preventDefault()}
						className="z-[6000] max-h-48 overflow-y-auto rounded border border-border bg-surface py-1 shadow-xl"
					>
						{matches.map((s, i) => (
							<li
								key={s}
								id={`${listId}-${i}`}
								role="option"
								aria-selected={i === active}
								onClick={() => pick(s)}
								onMouseEnter={() => setActive(i)}
								className={`cursor-pointer truncate px-2.5 py-1.5 text-sm text-text-secondary ${
									i === active ? "bg-surface-raised" : ""
								}`}
							>
								<Highlighted text={s} query={query} />
							</li>
						))}
					</ul>,
					document.body,
				)}
		</>
	);
}
