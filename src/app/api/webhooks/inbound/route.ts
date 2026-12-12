import { and, eq, ilike } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { automationEvents, bookings } from "@/db/schema";
import { createBookingWithGuard, normalizeTimeHHMM } from "@/lib/booking-engine";

const inboundBookingSchema = z.object({
  action: z.enum(["create", "cancel"]).default("create"),
  businessSlug: z.string().default("dental-clinic"),
  channel: z.enum(["telegram", "messenger", "whatsapp", "web_chat"]).default("telegram"),
  customerName: z.string().optional().default(""),
  customerEmail: z.string().email(),
  customerPhone: z.string().optional(),
  serviceName: z.string().optional().default(""),
  bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().min(3),
  notes: z.string().optional(),
});

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const expectedSecret = process.env.FRONTDESK_WEBHOOK_SECRET?.trim();
    const receivedSecret = request.headers.get("x-frontdesk-secret")?.trim();
    if (expectedSecret && receivedSecret !== expectedSecret) {
      return NextResponse.json({ ok: false, error: "Invalid webhook secret" }, { status: 401 });
    }

    const raw = await request.json();
    const parsed = inboundBookingSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid inbound booking payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // Handle omnichannel cancellation sync (e.g. cancelled via Telegram -> releases live FrontDesk slot!)
    if (parsed.data.action === "cancel") {
      const normalizedStart = normalizeTimeHHMM(parsed.data.startTime);
      const cancelled = await db
        .update(bookings)
        .set({ status: "cancelled" })
        .where(
          and(
            eq(bookings.businessSlug, parsed.data.businessSlug),
            eq(bookings.bookingDate, parsed.data.bookingDate),
            eq(bookings.startTime, normalizedStart),
            ilike(bookings.customerEmail, parsed.data.customerEmail),
            eq(bookings.status, "confirmed")
          )
        )
        .returning();

      const ok = cancelled.length > 0;
      await db.insert(automationEvents).values({
        businessSlug: parsed.data.businessSlug,
        direction: "inbound_channel",
        eventType: ok
          ? `${parsed.data.channel}.booking_cancelled`
          : `${parsed.data.channel}.cancel_not_found`,
        targetUrl: "/api/webhooks/inbound",
        statusCode: ok ? 200 : 404,
        delivered: ok,
        latencyMs: Date.now() - startedAt,
        payload: ok
          ? {
              bookingCode: cancelled[0].bookingCode,
              channel: parsed.data.channel,
              bookingDate: cancelled[0].bookingDate,
              startTime: cancelled[0].startTime,
            }
          : {
              channel: parsed.data.channel,
              bookingDate: parsed.data.bookingDate,
              startTime: normalizedStart,
              customerEmail: parsed.data.customerEmail,
            },
      });

      return NextResponse.json(
        {
          ok,
          action: "cancelled",
          booking: cancelled[0] ?? null,
          message: ok
            ? `Cancelled ${cancelled[0].bookingCode} and released ${normalizedStart} on ${parsed.data.bookingDate}.`
            : `No active booking found at ${normalizedStart} on ${parsed.data.bookingDate}.`,
        },
        { status: ok ? 200 : 404 }
      );
    }

    // Handle omnichannel booking creation
    const result = await createBookingWithGuard({
      ...parsed.data,
      customerName: parsed.data.customerName || "Omnichannel Customer",
      serviceName: parsed.data.serviceName || "General Consultation",
    });

    await db.insert(automationEvents).values({
      businessSlug: parsed.data.businessSlug,
      direction: "inbound_channel",
      eventType: result.ok
        ? `${parsed.data.channel}.booking_synced`
        : `${parsed.data.channel}.conflict_blocked`,
      targetUrl: "/api/webhooks/inbound",
      statusCode: result.ok ? 201 : 409,
      delivered: result.ok,
      latencyMs: Date.now() - startedAt,
      payload: result.ok
        ? {
            bookingCode: result.booking.bookingCode,
            channel: parsed.data.channel,
            serviceName: result.booking.serviceName,
            bookingDate: result.booking.bookingDate,
            startTime: result.booking.startTime,
          }
        : {
            channel: parsed.data.channel,
            error: result.error,
          },
    });

    if (!result.ok) {
      return NextResponse.json(result, { status: 409 });
    }

    return NextResponse.json({ ok: true, booking: result.booking }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/webhooks/inbound]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Inbound webhook failed" },
      { status: 500 }
    );
  }
}
