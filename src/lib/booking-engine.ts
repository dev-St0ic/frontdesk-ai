import { and, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import { bookings, businesses, services } from "@/db/schema";

export function getManilaDate(daysOffset = 0): { date: string; dayName: string } {
  const nowManila = new Date(Date.now() + 8 * 60 * 60 * 1000);
  nowManila.setUTCDate(nowManila.getUTCDate() + daysOffset);
  const date = nowManila.toISOString().slice(0, 10);
  const dayName = nowManila.toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
  return { date, dayName };
}

export function normalizeTimeHHMM(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  const ampmMatch = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/);
  if (ampmMatch) {
    let hour = Number(ampmMatch[1]);
    const mins = ampmMatch[2] ? Number(ampmMatch[2]) : 0;
    const period = ampmMatch[3];
    if (period === "PM" && hour < 12) hour += 12;
    if (period === "AM" && hour === 12) hour = 0;
    return `${String(hour).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  }
  const hmMatch = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (hmMatch) {
    const hour = Math.min(23, Math.max(0, Number(hmMatch[1])));
    const mins = Math.min(59, Math.max(0, Number(hmMatch[2])));
    return `${String(hour).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  }
  return trimmed;
}

export function computeEndTime(startTime: string, durationMins: number): string {
  const normalized = normalizeTimeHHMM(startTime);
  const [hStr, mStr] = normalized.split(":");
  const totalMins = Number(hStr || 9) * 60 + Number(mStr || 0) + durationMins;
  const endH = Math.floor(totalMins / 60) % 24;
  const endM = totalMins % 60;
  return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
}

export function computeOpenSlots(allSlots: string[], bookedStartTimes: string[]): string[] {
  const taken = new Set(bookedStartTimes.map((t) => normalizeTimeHHMM(t)));
  return allSlots.filter((slot) => !taken.has(normalizeTimeHHMM(slot)));
}

export function generateBookingCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `FD-${num}`;
}

export function isPostgresUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: string; cause?: { code?: string }; message?: string };
  if (err.code === "23505" || err.cause?.code === "23505") return true;
  if (typeof err.message === "string" && err.message.includes("idx_unique_active_booking_slot")) {
    return true;
  }
  return false;
}

export async function getServicesAndSlots(businessSlug: string, requestedDate?: string) {
  const [business] = await db
    .select()
    .from(businesses)
    .where(eq(businesses.slug, businessSlug))
    .limit(1);

  if (!business) {
    return { ok: false as const, error: `Unknown business '${businessSlug}'` };
  }

  const targetDate = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
    ? requestedDate
    : getManilaDate(1).date;

  const catalog = await db
    .select()
    .from(services)
    .where(eq(services.businessSlug, businessSlug));

  const dayBookings = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.businessSlug, businessSlug),
        eq(bookings.bookingDate, targetDate),
        eq(bookings.status, "confirmed")
      )
    );

  const bookedTimes = dayBookings.map((b) => b.startTime);
  const openSlots = computeOpenSlots(business.slotTimes, bookedTimes);

  return {
    ok: true as const,
    business: {
      slug: business.slug,
      name: business.name,
      location: business.location,
      hoursLabel: business.hoursLabel,
      currency: business.currency,
      currencySymbol: business.currencySymbol,
    },
    date: targetDate,
    services: catalog.map((s) => ({
      name: s.name,
      durationMins: s.durationMins,
      price: s.price,
      description: s.description,
    })),
    bookedSlots: dayBookings.map((b) => ({
      startTime: b.startTime,
      endTime: b.endTime,
      serviceName: b.serviceName,
      bookingCode: b.bookingCode,
    })),
    openSlots,
  };
}

export interface CreateBookingInput {
  businessSlug: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  channel?: string;
  serviceName: string;
  bookingDate: string;
  startTime: string;
  notes?: string;
}

export async function createBookingWithGuard(input: CreateBookingInput) {
  const [business] = await db
    .select()
    .from(businesses)
    .where(eq(businesses.slug, input.businessSlug))
    .limit(1);

  if (!business) {
    return { ok: false as const, code: "UNKNOWN_BUSINESS", error: "Business not found." };
  }

  const normalizedStart = normalizeTimeHHMM(input.startTime);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.bookingDate)) {
    return {
      ok: false as const,
      code: "INVALID_DATE",
      error: "Booking date must be in YYYY-MM-DD format.",
    };
  }

  const catalog = await db
    .select()
    .from(services)
    .where(eq(services.businessSlug, input.businessSlug));

  const matchedService =
    catalog.find((s) => s.name.toLowerCase() === input.serviceName.trim().toLowerCase()) ??
    catalog.find((s) => s.name.toLowerCase().includes(input.serviceName.trim().toLowerCase())) ??
    catalog[0];

  const authoritativeServiceName = matchedService ? matchedService.name : input.serviceName.trim();
  const authoritativePrice = matchedService ? matchedService.price : 0;
  const durationMins = matchedService ? matchedService.durationMins : 60;
  const endTime = computeEndTime(normalizedStart, durationMins);

  const bookingCode = generateBookingCode();

  try {
    const [inserted] = await db
      .insert(bookings)
      .values({
        bookingCode,
        businessSlug: input.businessSlug,
        customerName: input.customerName.trim(),
        customerEmail: input.customerEmail.trim().toLowerCase(),
        customerPhone: (input.customerPhone ?? "").trim(),
        channel: input.channel ?? "voice_call",
        serviceName: authoritativeServiceName,
        price: authoritativePrice,
        bookingDate: input.bookingDate,
        startTime: normalizedStart,
        endTime,
        status: "confirmed",
        notes: (input.notes ?? "").trim(),
        reminderSent: false,
      })
      .returning();

    return {
      ok: true as const,
      booking: inserted,
    };
  } catch (error) {
    if (isPostgresUniqueViolation(error)) {
      const avail = await getServicesAndSlots(input.businessSlug, input.bookingDate);
      const alternatives = avail.ok ? avail.openSlots.slice(0, 4) : [];
      return {
        ok: false as const,
        code: "SLOT_ALREADY_TAKEN",
        error: `Slot ${normalizedStart} on ${input.bookingDate} is already booked (blocked by PostgreSQL unique active slot constraint).`,
        suggestedOpenSlots: alternatives,
      };
    }
    throw error;
  }
}

export async function manageBooking(
  businessSlug: string,
  action: "lookup" | "cancel",
  lookupValue: string
) {
  const val = lookupValue.trim();
  if (!val) {
    return { ok: false as const, error: "Please provide a booking code or email address." };
  }

  if (action === "cancel") {
    const updated = await db
      .update(bookings)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(bookings.businessSlug, businessSlug),
          eq(bookings.status, "confirmed"),
          or(ilike(bookings.bookingCode, val), ilike(bookings.customerEmail, val))
        )
      )
      .returning();

    if (updated.length === 0) {
      return {
        ok: false as const,
        error: `No active confirmed booking found matching '${val}'.`,
      };
    }

    return {
      ok: true as const,
      action: "cancelled" as const,
      bookings: updated,
    };
  }

  const found = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.businessSlug, businessSlug),
        or(ilike(bookings.bookingCode, val), ilike(bookings.customerEmail, val))
      )
    )
    .orderBy(desc(bookings.createdAt))
    .limit(5);

  return {
    ok: true as const,
    action: "lookup" as const,
    bookings: found,
  };
}
