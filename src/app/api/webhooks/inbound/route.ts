import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { automationEvents } from "@/db/schema";
import { createBookingWithGuard } from "@/lib/booking-engine";

const inboundBookingSchema = z.object({
  businessSlug: z.string().default("dental-clinic"),
  channel: z.enum(["telegram", "messenger", "whatsapp", "web_chat"]).default("telegram"),
  customerName: z.string().min(1),
  customerEmail: z.string().email(),
  customerPhone: z.string().optional(),
  serviceName: z.string().min(1),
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

    const result = await createBookingWithGuard(parsed.data);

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
