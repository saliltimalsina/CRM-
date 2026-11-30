import { describe, expect, it } from "vitest";
import { addDays, formatBS, formatMoney, groupNepali, todayISO, whatsappLink } from "@/lib/format";
import { parseLooseNumber } from "@/lib/ai/schema";
import { bestMatch, nameScore, normalizeName } from "@/lib/ai/match";

describe("formatting", () => {
  it("groups numbers the Nepali way", () => {
    expect(groupNepali("100000")).toBe("1,00,000");
    expect(groupNepali("12345678")).toBe("1,23,45,678");
    expect(formatMoney(2500000)).toBe("Rs 25,000");
    expect(formatMoney(150)).toBe("Rs 1.50");
    expect(formatMoney(-50000)).toBe("-Rs 500");
  });

  it("uses Nepal time for today", () => {
    // 20:00 UTC on Nov 30 is already Dec 1 in Kathmandu (UTC+5:45).
    expect(todayISO(new Date("2026-11-30T20:00:00Z"))).toBe("2026-12-01");
    expect(todayISO(new Date("2026-11-30T18:00:00Z"))).toBe("2026-11-30");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("shows Bikram Sambat dates", () => {
    expect(formatBS("2026-11-30")).toBe("14 Mangsir 2083");
    expect(formatBS("2026-11-30", "np")).toBe("१४ मंसिर २०८३");
  });

  it("builds WhatsApp links with the Nepal country code", () => {
    expect(whatsappLink("9800000000", "hi")).toBe("https://wa.me/9779800000000?text=hi");
    expect(whatsappLink("+977 980-0000000", "a b")).toBe("https://wa.me/9779800000000?text=a%20b");
  });
});

describe("AI number parsing", () => {
  it.each([
    ["4,000", 4000],
    ["Rs. 4000", 4000],
    ["4k", 4000],
    ["1.5 lakh", 150000],
    ["2 hajar", 2000],
    ["रु ५००", 500],
    [1200, 1200],
    ["", null],
    ["abc", null],
  ])("%s → %s", (input, expected) => {
    expect(parseLooseNumber(input)).toBe(expected);
  });
});

describe("name matching", () => {
  const customers = [
    { id: 1, name: "Ram Sharma" },
    { id: 2, name: "Ram Thapa" },
    { id: 3, name: "Sita Gurung" },
    { id: 4, name: "Hari Prasad Koirala" },
  ];
  const names = (c: { name: string }) => [c.name];

  it("strips honorifics", () => {
    expect(normalizeName("Sita didi")).toBe("sita");
    expect(normalizeName("Hari dai lai")).toBe("hari");
  });

  it("matches a unique first name with an honorific", () => {
    expect(bestMatch("Sita didi", customers, names).match?.item.id).toBe(3);
    expect(bestMatch("hari koirala", customers, names).match?.item.id).toBe(4);
  });

  it("refuses to guess between two Rams", () => {
    const result = bestMatch("Ram dai", customers, names);
    expect(result.match).toBeNull();
    expect(result.candidates.map((c) => c.item.id).sort()).toEqual([1, 2]);
  });

  it("tolerates small spelling mistakes", () => {
    expect(bestMatch("Ram Sharmaa", customers, names).match?.item.id).toBe(1);
    expect(nameScore("shirts", "Shirt")).toBeGreaterThan(0.9);
  });

  it("does not match unrelated names", () => {
    expect(bestMatch("Krishna", customers, names).match).toBeNull();
  });
});
