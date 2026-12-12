import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  automationEvents,
  bookings,
  businesses,
  callSessions,
  services,
} from "@/db/schema";
import { getManilaDate } from "@/lib/booking-engine";
import { dispatchN8nAutomation } from "@/lib/n8n-bridge";

const SEEDED_TOMORROW_CODES = ["FD-4012", "FD-4015", "FD-5104", "FD-6201"];
const SEEDED_TODAY_CODES = ["FD-4019"];

async function keepDemoScheduleFresh(today: string, tomorrow: string) {
  try {
    await db
      .update(bookings)
      .set({ bookingDate: tomorrow })
      .where(
        and(
          inArray(bookings.bookingCode, SEEDED_TOMORROW_CODES),
          eq(bookings.status, "confirmed"),
          lt(bookings.bookingDate, today)
        )
      );
    await db
      .update(bookings)
      .set({ bookingDate: today })
      .where(
        and(
          inArray(bookings.bookingCode, SEEDED_TODAY_CODES),
          eq(bookings.status, "confirmed"),
          lt(bookings.bookingDate, today)
        )
      );
  } catch {
    // Ignore if a user manually booked the exact same slot on the new date
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const requestedBusiness = searchParams.get("business") || "dental-clinic";
    const today = getManilaDate(0).date;
    const tomorrow = getManilaDate(1).date;
    const requestedDate = searchParams.get("date") || tomorrow;

    await keepDemoScheduleFresh(today, tomorrow);

    const allBusinesses = await db.select().from(businesses);
    const activeBusiness =
      allBusinesses.find((b) => b.slug === requestedBusiness) ?? allBusinesses[0];

    if (!activeBusiness) {
      return NextResponse.json(
        { ok: false, error: "Database has not been seeded yet. Run npm run db:seed." },
        { status: 500 }
      );
    }

    const [activeServices, allBookings, recentSessions, recentEvents] = await Promise.all([
      db.select().from(services).where(eq(services.businessSlug, activeBusiness.slug)),
      db
        .select()
        .from(bookings)
        .where(eq(bookings.businessSlug, activeBusiness.slug))
        .orderBy(desc(bookings.createdAt))
        .limit(40),
      db
        .select()
        .from(callSessions)
        .where(eq(callSessions.businessSlug, activeBusiness.slug))
        .orderBy(desc(callSessions.createdAt))
        .limit(15),
      db
        .select()
        .from(automationEvents)
        .where(eq(automationEvents.businessSlug, activeBusiness.slug))
        .orderBy(desc(automationEvents.createdAt))
        .limit(20),
    ]);

    const dayBookings = allBookings.filter(
      (b) => b.bookingDate === requestedDate && b.status === "confirmed"
    );

    const scheduleSlots = activeBusiness.slotTimes.map((time) => {
      const booking = dayBookings.find((b) => b.startTime === time) ?? null;
      return {
        time,
        available: !booking,
        booking,
      };
    });

    const confirmedBookings = allBookings.filter((b) => b.status === "confirmed");
    const revenueSecured = confirmedBookings.reduce((sum, b) => sum + b.price, 0);
    const avgLatency =
      recentSessions.length > 0
        ? Math.round(
            recentSessions.reduce((sum, s) => sum + (s.avgToolLatencyMs || 0), 0) /
              recentSessions.length
          )
        : 39;

    const activeChannels = Array.from(new Set(allBookings.map((b) => b.channel)));

    return NextResponse.json({
      ok: true,
      today,
      tomorrow,
      selectedDate: requestedDate,
      liveVoiceConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      liveModel: process.env.GEMINI_LIVE_MODEL?.trim() || "gemini-3.8-live",
      n8nWebhookConfigured: Boolean(process.env.N8N_BOOKING_WEBHOOK_URL?.trim()),
      businesses: allBusinesses,
      activeBusiness,
      services: activeServices,
      scheduleSlots,
      bookings: allBookings,
      sessions: recentSessions,
      automationEvents: recentEvents,
      metrics: {
        callsHandled: recentSessions.length + confirmedBookings.length,
        confirmedBookings: confirmedBookings.length,
        revenueSecured,
        avgToolLatencyMs: avgLatency,
        activeChannels,
      },
    });
  } catch (err) {
    console.error("[GET /api/dashboard]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load dashboard" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const bookingCode = searchParams.get("bookingCode");
    const businessSlug = searchParams.get("businessSlug");

    if (!bookingCode || !businessSlug) {
      return NextResponse.json(
        { ok: false, error: "bookingCode and businessSlug are required" },
        { status: 400 }
      );
    }

    const updated = await db
      .update(bookings)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(bookings.bookingCode, bookingCode),
          eq(bookings.businessSlug, businessSlug)
        )
      )
      .returning();

    if (updated[0]) {
      const b = updated[0];
      await dispatchN8nAutomation({
        businessSlug,
        eventType: "booking.cancelled",
        payload: {
          bookingCode: b.bookingCode,
          customerName: b.customerName,
          customerEmail: b.customerEmail,
          serviceName: b.serviceName,
          bookingDate: b.bookingDate,
          startTime: b.startTime,
          endTime: b.endTime,
        },
      });
    }

    return NextResponse.json({ ok: updated.length > 0, cancelled: updated[0] ?? null });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Cancel failed" },
      { status: 500 }
    );
  }
}
