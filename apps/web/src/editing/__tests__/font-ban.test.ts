import { describe, expect, test } from "bun:test";
import { BANNED_FONT_PATTERN, isBannedFont } from "../text-presets";

/**
 * Chris's hard rules: Montserrat and Kaushan Script banned (20 Oct 2026); every geometric sans banned for his content
 * unless he names one (3 Dec 2026: "so ugly … dead big and overpowering … not how you would do captions").
 */
describe("banned caption fonts", () => {
	test("every geometric sans and Kaushan Script is refused, in any case or weight name", () => {
		for (const family of [
			"Montserrat", "Montserrat Black", "Kaushan Script", "Futura", "futura pt", "Poppins", "Jost", "League Spartan",
			"Avenir Next", "Century Gothic", "Gotham", "Proxima Nova", "Nunito", "Quicksand", "Comfortaa", "DM Sans",
		]) {
			expect({ family, banned: isBannedFont({ fontFamily: family }) }).toEqual({ family, banned: true });
		}
	});

	test("the default caption family and ordinary grotesques are allowed", () => {
		for (const family of ["Archivo", "Arial", "Helvetica Neue", "Inter Tight", "Work Sans", "Barlow"]) {
			expect({ family, banned: isBannedFont({ fontFamily: family }) }).toEqual({ family, banned: false });
		}
		expect(BANNED_FONT_PATTERN.test("Archivo")).toBe(false);
	});
});
