import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createBookingWithGuard,
  getServicesAndSlots,
  manageBooking,
} from "@/lib/booking-engine";
import { dispatchN8nAutomation } from "@/lib/n8n-bridge";

const executeToolSchema = z.object({
  businessSlug: z.string().min(1),
  toolName: z.enum(["get_services_and_slots", "create_booking", "manage_booking"]),
  args: z.record(z.unknown()).default({}),
  channel: z.string().default("voice_call"),
});

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const raw = await request.json();
    const parsed = executeToolSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid tool call payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { businessSlug, toolName, args, channel } = parsed.data;

    if (toolName === "get_services_and_slots") {
      const dateArg = typeof args.date === "string" ? args.date : undefined;
      const result = await getServicesAndSlots(businessSlug, dateArg);
      return NextResponse.json({
        ok: result.ok,
        toolName,
        result,
        latencyMs: Date.now() - startedAt,
      });
    }

    if (toolName === "create_booking") {
      const result = await createBookingWithGuard({
        businessSlug,
        customerName: String(args.customerName ?? ""),
        customerEmail: String(args.customerEmail ?? ""),
        customerPhone: typeof args.customerPhone === "string" ? args.customerPhone : "",
        channel,
        serviceName: String(args.serviceName ?? ""),
        bookingDate: String(args.bookingDate ?? ""),
        startTime: String(args.startTime ?? ""),
        notes: typeof args.notes === "string" ? args.notes : "",
      });

      let automation = null;
      if (result.ok) {
        automation = await dispatchN8nAutomation({
          businessSlug,
          eventType: "booking.confirmed",
          payload: {
            bookingCode: result.booking.bookingCode,
            customerName: result.booking.customerName,
            customerEmail: result.booking.customerEmail,
            serviceName: result.booking.serviceName,
            price: result.booking.price,
            bookingDate: result.booking.bookingDate,
            startTime: result.booking.startTime,
            endTime: result.booking.endTime,
            channel: result.booking.channel,
          },
        });
      }

      return NextResponse.json({
        ok: result.ok,
        toolName,
        result: result.ok
          ? {
              ok: true,
              bookingCode: result.booking.bookingCode,
              serviceName: result.booking.serviceName,
              price: result.booking.price,
              bookingDate: result.booking.bookingDate,
              startTime: result.booking.startTime,
              endTime: result.booking.endTime,
              status: result.booking.status,
              n8nSync: automation,
            }
          : result,
        latencyMs: Date.now() - startedAt,
      });
    }

    const action = args.action === "cancel" ? "cancel" : "lookup";
    const lookupValue = String(args.lookupValue ?? "");
    const result = await manageBooking(businessSlug, action, lookupValue);

    if (result.ok && result.action === "cancelled" && result.bookings[0]) {
      await dispatchN8nAutomation({
        businessSlug,
        eventType: "booking.cancelled",
        payload: {
          bookingCode: result.bookings[0].bookingCode,
          customerName: result.bookings[0].customerName,
          customerEmail: result.bookings[0].customerEmail,
          serviceName: result.bookings[0].serviceName,
          bookingDate: result.bookings[0].bookingDate,
          startTime: result.bookings[0].startTime,
          endTime: result.bookings[0].endTime,
        },
      });
    }

    return NextResponse.json({
      ok: result.ok,
      toolName,
      result,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Tool execution failed";
    console.error("[POST /api/tools/execute]", err);
    return NextResponse.json(
      { ok: false, error: message, latencyMs: Date.now() - startedAt },
      { status: 500 }
    );
  }
}
