import { Geocoder } from "@mapbox/search-js-react";
import type { GeocodeResult } from "../../types/location";
import { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";

type AddressFormMode = "create" | "edit";
type DropdownPosition = "below" | "above";

interface AddressFormProps {
	handleChange: (result: GeocodeResult) => void;
	handleClear?: () => void;
	mode?: AddressFormMode;
	originalValue?: string;
	originalCoords?: { lat: number; lon: number } | undefined;
	dropdownPosition?: DropdownPosition;
	/** Put on the inner input so a FieldLabel's htmlFor and focusFirstInvalid reach it. */
	id?: string;
	error?: boolean;
	"aria-describedby"?: string;
}

const AddressForm = ({
	handleChange,
	handleClear,
	mode = "create",
	originalValue = "",
	originalCoords,
	dropdownPosition = "below",
	id,
	error = false,
	"aria-describedby": ariaDescribedBy,
}: AddressFormProps) => {
	const MAPBOX_KEY = import.meta.env.VITE_MAPBOX_TOKEN;
	if (!MAPBOX_KEY) console.error("Issue loading Mapbox public key!");

	const geocoderRef = useRef<HTMLDivElement>(null);
	const isEdit = mode === "edit";

	const [inputValue, setInputValue] = useState<string>(isEdit ? originalValue : "");
	const lastCommittedAddress = useRef<string>("");

	useEffect(() => {
		setInputValue(isEdit ? originalValue : "");
	}, [isEdit, originalValue]);

	const isDirty = useMemo(() => {
		if (!isEdit) return false;
		return (inputValue || "").trim() !== (originalValue || "").trim();
	}, [isEdit, inputValue, originalValue]);

	// Hide Mapbox's default clear button in edit mode
	useEffect(() => {
		if (!geocoderRef.current || !isEdit) return;

		const hideXButton = () => {
			const selectors = [
				'[aria-label="Clear"]',
				".mapboxgl-ctrl-geocoder--button",
			];
			selectors.forEach((selector) => {
				const buttons = geocoderRef.current?.querySelectorAll(selector);
				buttons?.forEach((btn) => {
					const button = btn as HTMLButtonElement;
					button.style.display = "none";
					button.style.visibility = "hidden";
					button.style.opacity = "0";
					button.style.pointerEvents = "none";
				});
			});
		};

		hideXButton();
		const observer = new MutationObserver(hideXButton);
		observer.observe(geocoderRef.current, { childList: true, subtree: true });
		const timer = setTimeout(hideXButton, 100);

		return () => {
			observer.disconnect();
			clearTimeout(timer);
		};
	}, [isEdit, originalValue]);

	// Handle blur to revert when empty in edit mode
	useEffect(() => {
		if (!isEdit || !geocoderRef.current) return;

		const handleFocusOut = () => {
			const container = geocoderRef.current;
			if (!container) return;
			setTimeout(() => {
				const isStillFocused = container.contains(document.activeElement);
				if (!isStillFocused && !inputValue.trim()) {
					onEditUndo();
				}
			}, 0);
		};

		const container = geocoderRef.current;
		container.addEventListener("focusout", handleFocusOut);
		return () => container.removeEventListener("focusout", handleFocusOut);
	}, [isEdit, inputValue, originalValue, originalCoords]);

	useEffect(() => {
		const styleId = "mapbox-suggestions-override";
		if (document.getElementById(styleId)) return;

		const style = document.createElement("style");
		style.id = styleId;
		style.textContent = `
			/* Suggestion list container */
			[data-seed] [role="listbox"] {
				max-height: 200px !important;
				overflow-y: auto !important;
			}

			/* Each suggestion row — single line, no wrapping */
			[data-seed] [role="option"] {
				font-size: 12px !important;
				min-height: unset !important;
				padding: 0 !important;
				overflow: hidden !important;
			}

			/* Inner div that Mapbox uses for layout — force to single truncated line */
			[data-seed] [role="option"] > div {
				display: block !important;
				padding: 5px 10px !important;
				min-height: unset !important;
				white-space: nowrap !important;
				overflow: hidden !important;
				text-overflow: ellipsis !important;
				line-height: 1.4 !important;
			}

			/* All child spans/divs inside — inline so they flow as one line */
			[data-seed] [role="option"] > div * {
				display: inline !important;
				white-space: nowrap !important;
				overflow: visible !important;
			}

			/* Hide attribution row */
			[data-seed] [aria-hidden="true"]:last-child {
				display: none !important;
			}
		`;
		document.head.appendChild(style);

		return () => {
			document.getElementById(styleId)?.remove();
		};
	}, []);

	// Mapbox renders its own <input>; hand it the same a11y wiring every other field gets.
	useEffect(() => {
		const root = geocoderRef.current;
		if (!root) return;
		const apply = () => {
			const input = root.querySelector<HTMLInputElement>("input");
			if (!input) return;
			const set = (name: string, value: string | undefined) =>
				value === undefined ? input.removeAttribute(name) : input.setAttribute(name, value);
			set("id", id);
			set("aria-invalid", error ? "true" : undefined);
			set("aria-describedby", ariaDescribedBy);
		};
		apply();
		// The input mounts after the custom element upgrades.
		const observer = new MutationObserver(apply);
		observer.observe(root, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, [id, error, ariaDescribedBy]);

	// NOTE: These tokens mirror theme.css. If Mapbox Search JS uses shadow DOM,
	// var() may not resolve — revert to hex values and add a TODO comment.
	const theme = {
		variables: {
			fontFamily: "Inter",
			unit: "14px",
			lineHeight: "1.4",
			fontWeight: "400",
			fontWeightSemibold: "600",
			fontWeightBold: "700",
			minWidth: "100%",
			// 6px/10px + 1.4 line-height lands on the 34px every other control uses.
			padding: "0.375rem 0.625rem",
			spacing: "0.25rem",
			borderRadius: "4px",
			colorBackground: "var(--color-mapbox-bg)",
			colorBackgroundHover: "var(--color-mapbox-bg-hover)",
			colorBackgroundActive: "var(--color-mapbox-bg-hover)",
			colorText: "var(--color-text-primary)",
			colorPrimary: "var(--color-primary)",
			colorSecondary: "var(--color-mapbox-bg-hover)",
			border: error ? "1px solid var(--color-error)" : "1px solid var(--color-border)",
			paddingModal: "0.5rem",
			paddingFooterLabel: "0.25rem",
		},
		cssText: `
			input {
				color: var(--color-text-primary) !important;
			}
			/* Mapbox fixes the input at 36px; match the 34px box (32 + border) of other controls. */
			.Input {
				height: 32px !important;
			}
			.SearchIcon, .ActionIcon {
				margin-top: 6px !important;
				margin-bottom: 6px !important;
			}
			.mapboxgl-ctrl-geocoder--input {
				background: transparent !important;
			}
			.suggestions-wrapper {
				max-height: 140px !important;
				overflow: hidden !important;
			}
			.suggestions {
				max-height: 140px !important;
				overflow-y: auto !important;
				padding: 0 !important;
				margin: 0 !important;
			}
			.suggestions > li {
				font-size: 12px !important;
				line-height: 1.3 !important;
			}
			.suggestions > li > a {
				padding: 5px 10px !important;
			}
			.mapboxgl-ctrl-geocoder--powered-by {
				display: none !important;
			}
		`,
	};

	const popoverOptions = useMemo(
		() => ({
			placement:
				dropdownPosition === "above"
					? ("top-start" as const)
					: ("bottom-start" as const),
			strategy: "absolute" as const,
			modifiers: [
				{ name: "flip", enabled: false },
				{
					name: "preventOverflow",
					enabled: true,
					options: { altAxis: true, tether: false, padding: 8 },
				},
				{
					name: "offset",
					enabled: true,
					options: { offset: [0, 0] },
				},
			],
		}),
		[dropdownPosition]
	);

	const commitSelection = (address: string, coords: { lat: number; lon: number }) => {
		lastCommittedAddress.current = address;
		setInputValue(address);
		handleChange({ address, coords } as GeocodeResult);
	};

	const onEditUndo = () => {
		if (!originalValue.trim() || !originalCoords) {
			setInputValue(originalValue || "");
			handleClear?.();
			return;
		}
		commitSelection(originalValue, originalCoords);
	};

	return (
		<div
			ref={geocoderRef}
			className={`w-full relative ${isEdit ? "edit-mode-geocoder" : ""} ${
				dropdownPosition === "above" ? "geocoder-dropdown-above" : ""
			}`}
			style={{ overflow: "visible" }}
		>
			<Geocoder
				accessToken={MAPBOX_KEY}
				options={{
					language: "en",
					country: "US",
					types: "address",
				}}
				theme={theme}
				value={inputValue}
				onChange={(value) => setInputValue(value)}
				popoverOptions={popoverOptions}
				onRetrieve={(d) => {
					const selectedAddress = d.properties.full_address;
					const coords = {
						lat: d.properties.coordinates.latitude,
						lon: d.properties.coordinates.longitude,
					};
					commitSelection(selectedAddress, coords);
				}}
			/>

			{mode === "edit" && isDirty && (
				<button
					type="button"
					title="Undo changes"
					onClick={onEditUndo}
					className="absolute right-2 top-1/2 -translate-y-1/2 z-10 text-text-tertiary hover:text-text-primary transition-colors"
				>
					<RotateCcw size={16} />
				</button>
			)}
		</div>
	);
};

export default AddressForm;
