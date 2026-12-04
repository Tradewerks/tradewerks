/**
 * Line-item names as Textract read them off real receipts, and what the technician
 * should see. Codes and prices belong in their own fields. The inputs are copied in
 * as literals, so the file reads no images, payloads or local folders.
 */
import { describe, it, expect } from "vitest";
import {
	cleanDescription,
	receiptTaxFlag,
} from "../receiptOcr/cleanDescription.js";
import { mapTextract } from "../receiptOcr/textract.js";

const row = (codes: string[] = [], money: (number | null)[] = []) => ({
	codes,
	money,
});

describe("cleanDescription", () => {
	it.each([
		// Home Depot: price, the register's abbreviated line, the full name, next row's price.
		[
			"329.00\n045242551934 M18 FUEL 18- <A>\nBRUSHLE\nM18 FUEL 18-VOLT LITHIUM-ION\n42.97",
			row(["045242551934"], [329]),
			"BRUSHLE M18 FUEL 18-VOLT LITHIUM-ION",
		],
		[
			'045242518166 1X10MX4 <A>\nMILWAUKEE 1" X 10" MX4 SDS+ BIT',
			row(["045242518166"], [42.97]),
			'MILWAUKEE 1" X 10" MX4 SDS+ BIT',
		],
		[
			"24.97\n045242516513 SDS+DSTTRP <A>\nMILWAUKEE SDS+ DST TRP DRILLIN SHRD",
			row(["045242516513"], [24.97]),
			"MILWAUKEE SDS+ DST TRP DRILLIN SHRD",
		],
		[
			"073149112934 SET (4) 6QT <A> <M>\nSET OF (4) 6 QT STORAGE BOXES\nMAX REFUND VALUE $2.74",
			row(["073149112934"], [3.04]),
			"SET OF (4) 6 QT STORAGE BOXES",
		],
		[
			"020352814315 40G 6 EWH N3 <A> <M\n40GAL/4500W ELEC MED PERF W/H N3\nMAX REFUND VALUE $359.10",
			row(["020352814315"], [399]),
			"40GAL/4500W ELEC MED PERF W/H N3",
		],
		[
			"098168609098 5/4X6-12 STD <A> 17.57\n5/4X6-12FT STD PT GC WEATHERSHIELD",
			row(["098168609098"], [17.57]),
			"5/4X6-12FT STD PT GC WEATHERSHIELD",
		],
		[
			'764666619975 1 LB SCREW <A>\n2-1/2"COMP.DECKSCREW-GRAY- LB',
			row(["764666619975"], [9.77]),
			'2-1/2"COMP.DECKSCREW-GRAY- LB',
		],
		// A Home Depot name split over lines keeps every piece.
		[
			"046135105456\nG2SYL25WG252P\nSYL 25W <A>\nDBLFE\nWHT INCAN",
			row(["046135105456"], [4.82]),
			"SYL 25W DBLFE WHT INCAN",
		],
		// AutoZone: code line on top; its part number also leads the name below.
		[
			"#000525386 PYSFR11\nPyroil\nStarting Fluid, 11 OZ",
			row(["#000525386"], [5.99]),
			"Pyroil Starting Fluid, 11 OZ",
		],
		[
			'#000288140 830026Z\n830026Z Rain-X Silicone\n26" Advantedg Wiper Blade, 26',
			row(["#000288140"], [36.99]),
			'Rain-X Silicone 26" Advantedg Wiper Blade, 26',
		],
		// O'Reilly: line code + part number, quantity, vehicle, warranty.
		[
			"IDI 17-0816\n2\nKNOCK SENSOR\n2015 Ford Focus\nLIMITED LIFETIME WARRANTY",
			row(["17-0816"], [73.98, 36.99]),
			"KNOCK SENSOR",
		],
		[
			"VAL HIMI10-30-5QT\n5QT MOTOROIL",
			row(["HIMI10-30-5QT"]),
			"5QT MOTOROIL",
		],
		["Core Deposit\nRAY 213-3158G", row(["213-3158G"]), "Core Deposit"],
		// Grocery/general: UPC and quantity on their own line, trailing code.
		[
			"Nankins2ply100Ct\n042000355018 x 1",
			row(["042000355018"]),
			"Nankins2ply100Ct",
		],
		[
			"DOUBLE SIDE TAPE\n051131790407 x",
			row(["051131790407"]),
			"DOUBLE SIDE TAPE",
		],
		["KITCHEN/ACCESS 131339", row(["131339"]), "KITCHEN/ACCESS"],
		[
			"5-FT SS ICE CONNECTOR (-6\n[DELIVERY]",
			row(["247027"]),
			"5-FT SS ICE CONNECTOR (-6",
		],
		[
			"- \n>MONSAC COMET 4W LARGE ROLLER CASE",
			row(),
			"MONSAC COMET 4W LARGE ROLLER CASE",
		],
	])("%j -> clean name", (text, r, expected) => {
		expect(cleanDescription(text, r).description).toBe(expected);
	});

	it.each([
		"SM 32CF FD RF32CG5300SR",
		"16X25X1 PLEATED FILTER MERV 8",
		"R-410A REFRIGERANT 25 LB",
		"2 x 4 x 8 STUD",
		"10.1-OZ ALEX FAST DRY WHI",
		"WF12804KJ001 MOM JEAN:BLACK:5",
		"Menards sink & vanity",
		"3/4 IN COPPER ELBOW 90",
	])("leaves a clean name alone: %s", (text) => {
		expect(
			cleanDescription(text, row(["5407418"], [12.5])).description,
		).toBe(text);
	});

	it("strips a price only when it is the row's own", () => {
		expect(
			cleanDescription("CAPACITOR 45/5 MFD 18.75", row([], [18.75]))
				.description,
		).toBe("CAPACITOR 45/5 MFD");
		expect(
			cleanDescription("CAPACITOR 45/5 MFD 18.75", row([], [9.99]))
				.description,
		).toBe("CAPACITOR 45/5 MFD 18.75");
		expect(
			cleanDescription(
				"000012345678 CAPACITOR 45/5 MFD 18.75",
				row([], [18.75]),
			).description,
		).toBe("CAPACITOR 45/5 MFD");
	});

	it("hands back a code read in the text for a row Textract gave none", () => {
		expect(cleanDescription("KITCHEN/ACCESS 131339009912", row())).toEqual({
			description: "KITCHEN/ACCESS",
			code: "131339009912",
			fallback: false,
		});
	});

	// Supply-house lines a stripped price or code must not take words from.
	it.each([
		["LINESET 1/2 X 50 FT 189.00", row([], [189]), "LINESET 1/2 X 50 FT"],
		["R410A 25 LB 189.00", row([], [189]), "R410A 25 LB"],
		["PVC ELBOW 2 X 4 7.99", row([], [7.99]), "PVC ELBOW 2 X 4"],
		["STUD 2 x 4 x 8 3.98", row([], [3.98]), "STUD 2 x 4 x 8"],
		["PUMP 12.98", row([], [12.98]), "PUMP"],
		["COIL <A>", row(), "COIL"],
		["SENSOR 12.50 OHM", row([], [12.5]), "SENSOR 12.50 OHM"],
		["COIL 12345678 BTU", row(), "COIL 12345678 BTU"],
		["12345678 COIL", row(), "12345678 COIL"],
		[
			"FURNACE FILTER 20X25X1 MERV 8",
			row(["20X25X1"]),
			"FURNACE FILTER MERV 8",
		],
		["RF32CG5300SR 1599.00", row([], [1599]), "RF32CG5300SR"],
	])("%j keeps its words", (text, r, expected) => {
		expect(cleanDescription(text, r)).toMatchObject({
			description: expected,
			fallback: false,
		});
	});

	it("never empties a name: a code-only item keeps its text and says so", () => {
		expect(cleanDescription("IDI 17-0816", row(["17-0816"]))).toEqual({
			description: "IDI 17-0816",
			code: null,
			fallback: true,
		});
		// A lone catalog-number line is still the best text on the row.
		expect(cleanDescription("RF32CG5300SR", row()).description).toBe(
			"RF32CG5300SR",
		);
	});

	it("strips a receipt-wide tax flag", () => {
		expect(
			cleanDescription("JACKS PEPP F", { ...row(), taxFlag: "F" })
				.description,
		).toBe("JACKS PEPP");
		expect(
			cleanDescription("HORMEL BACOF", { ...row(), taxFlag: "F" })
				.description,
		).toBe("HORMEL BACOF");
	});
});

describe("receiptTaxFlag", () => {
	it("needs two different items ending in the same letter", () => {
		expect(
			receiptTaxFlag([
				"JACKS PEPP F",
				"SPINACH",
				"DF FF MILK F",
				"CRACKERS F",
			]),
		).toBe("F");
		expect(
			receiptTaxFlag(["NITRILE GLOVES L", "NITRILE GLOVES L"]),
		).toBeNull();
		expect(receiptTaxFlag(["GLOVES L", "VEST M"])).toBeNull();
		// Sizes are never flags, however many items share one.
		expect(receiptTaxFlag(["GLOVES L", "MASK L", "VEST L"])).toBeNull();
	});
});

describe("mapTextract line items", () => {
	const f = (type: string, text: string) => ({
		Type: { Text: type, Confidence: 99 },
		ValueDetection: { Text: text, Confidence: 98 },
	});
	const mapped = (...rows: ReturnType<typeof f>[][]) =>
		mapTextract({
			ExpenseDocuments: [
				{
					SummaryFields: [],
					LineItemGroups: [
						{
							LineItems: rows.map((r) => ({
								LineItemExpenseFields: r,
							})),
						},
					],
				},
			],
		}).lines;

	it("cleans the name and keeps the code and money in their fields", () => {
		const [line] = mapped([
			f("PRODUCT_CODE", "098168609098"),
			f(
				"ITEM",
				"098168609098 5/4X6-12 STD <A> 17.57\n5/4X6-12FT STD PT GC WEATHERSHIELD",
			),
			f("PRICE", "17.57"),
		]);
		expect(line).toMatchObject({
			description: "5/4X6-12FT STD PT GC WEATHERSHIELD",
			product_code: "098168609098",
			line_total: 17.57,
		});
	});

	it('reads "4@22.98" as quantity 4 at 22.98, not a $422.98 unit price', () => {
		const [line] = mapped([
			f("ITEM", "5/4X6-16FT STD PT GC WEATHERSHIELD"),
			f("PRICE", "91.92"),
			f("UNIT_PRICE", "4@22.98"),
		]);
		expect(line).toMatchObject({
			quantity: 4,
			unit_price: 22.98,
			line_total: 91.92,
		});
	});

	it("promotes a UPC found in the name when the row has no code", () => {
		const [line] = mapped([
			f("ITEM", "DOUBLE SIDE TAPE\n051131790407 x"),
			f("PRICE", "15.96"),
		]);
		expect(line).toMatchObject({
			description: "DOUBLE SIDE TAPE",
			product_code: "051131790407",
		});
	});

	it("drops a wrapped code's trailing dash", () => {
		const [line] = mapped([
			f("ITEM", "ROLLER CASE"),
			f("PRODUCT_CODE", "577786060 5733\n-"),
			f("PRICE", "299.00"),
		]);
		expect(line?.product_code).toBe("577786060 5733");
	});

	it("marks a code-only name for a second look", () => {
		const [line] = mapped([
			f("ITEM", "IDI 17-0816"),
			f("PRODUCT_CODE", "17-0816"),
			f("PRICE", "36.99"),
		]);
		expect(line?.description).toBe("IDI 17-0816");
		expect(line?.confidence).toBeLessThanOrEqual(0.5);
	});

	it("strips a tax flag shared across the receipt", () => {
		const lines = mapped(
			[f("ITEM", "JACKS PEPP F"), f("PRICE", "9.98")],
			[f("ITEM", "SKINNYPOP F"), f("PRICE", "4.28")],
			[f("ITEM", "SPINACH"), f("PRICE", "3.98")],
		);
		expect(lines.map((l) => l.description)).toEqual([
			"JACKS PEPP",
			"SKINNYPOP",
			"SPINACH",
		]);
	});
});
