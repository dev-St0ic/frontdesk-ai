import { describe, expect, it } from "vitest";
import {
  computeEndTime,
  computeOpenSlots,
  generateBookingCode,
  isPostgresUniqueViolation,
  normalizeTimeHHMM,
} from "./booking-engine";

describe("FrontDesk AI booking engine helpers", () => {
  it("normalizes 12h and 24h times into HH:MM", () => {
    expect(normalizeTimeHHMM("2pm")).toBe("14:00");
    expect(normalizeTimeHHMM("2:30 PM")).toBe("14:30");
    expect(normalizeTimeHHMM("12:00 AM")).toBe("00:00");
    expect(normalizeTimeHHMM("9:00")).toBe("09:00");
    expect(normalizeTimeHHMM("14:00")).toBe("14:00");
  });

  it("computes accurate end times across hour boundaries", () => {
    expect(computeEndTime("10:00", 30)).toBe("10:30");
    expect(computeEndTime("14:00", 60)).toBe("15:00");
    expect(computeEndTime("09:00", 240)).toBe("13:00");
    expect(computeEndTime("10:45", 45)).toBe("11:30");
  });

  it("filters out already-booked slots deterministically", () => {
    const all = ["09:00", "10:00", "11:00", "14:00", "15:00"];
    const open = computeOpenSlots(all, ["10:00", "2pm"]);
    expect(open).toEqual(["09:00", "11:00", "15:00"]);
  });

  it("generates FD-XXXX booking codes", () => {
    const code = generateBookingCode();
    expect(code).toMatch(/^FD-\d{4}$/);
  });

  it("detects Postgres 23505 double-booking unique index violations", () => {
    expect(isPostgresUniqueViolation({ code: "23505" })).toBe(true);
    expect(isPostgresUniqueViolation({ cause: { code: "23505" } })).toBe(true);
    expect(
      isPostgresUniqueViolation({
        message: 'duplicate key value violates unique constraint "idx_unique_active_booking_slot"',
      })
    ).toBe(true);
    expect(isPostgresUniqueViolation({ code: "42P01" })).toBe(false);
  });
});
