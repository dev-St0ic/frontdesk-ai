import { GoogleGenAI, Type, type Content, type FunctionDeclaration } from "@google/genai";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { businesses, type ToolTraceEntry } from "@/db/schema";
import {
  createBookingWithGuard,
  getManilaDate,
  getServicesAndSlots,
  manageBooking,
  normalizeTimeHHMM,
} from "@/lib/booking-engine";
import { buildReceptionistSystemInstruction } from "@/lib/live-config";
import { dispatchN8nAutomation } from "@/lib/n8n-bridge";

const chatSchema = z.object({
  businessSlug: z.string().min(1),
  message: z.string().min(1),
  history: z
    .array(
      z.object({
        role: z.enum(["caller", "ai"]),
        text: z.string(),
      })
    )
    .default([]),
});

function nowTimeStr() {
  return new Date().toLocaleTimeString("en-GB", { hour12: false });
}

export async function POST(request: Request) {
  try {
    const raw = await request.json();
    const parsed = chatSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid chat message" }, { status: 400 });
    }

    const { businessSlug, message, history } = parsed.data;
    const [business] = await db
      .select()
      .from(businesses)
      .where(eq(businesses.slug, businessSlug))
      .limit(1);

    if (!business) {
      return NextResponse.json({ ok: false, error: "Business not found" }, { status: 404 });
    }

    const toolTrace: ToolTraceEntry[] = [];
    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if (apiKey) {
      const ai = new GoogleGenAI({ apiKey });
      const textModel = process.env.GEMINI_TEXT_MODEL?.trim() || "gemini-3.5-flash-lite";

      const declarations: FunctionDeclaration[] = [
        {
          name: "get_services_and_slots",
          description: "Check services, pricing, booked slots, and open slots for a YYYY-MM-DD date.",
          parameters: {
            type: Type.OBJECT,
            properties: { date: { type: Type.STRING } },
            required: ["date"],
          },
        },
        {
          name: "create_booking",
          description: "Book a confirmed appointment with Postgres double-booking protection.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              customerName: { type: Type.STRING },
              customerEmail: { type: Type.STRING },
              serviceName: { type: Type.STRING },
              bookingDate: { type: Type.STRING },
              startTime: { type: Type.STRING },
              notes: { type: Type.STRING },
            },
            required: ["customerName", "customerEmail", "serviceName", "bookingDate", "startTime"],
          },
        },
        {
          name: "manage_booking",
          description: "Look up or cancel an existing booking by code or email.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              action: { type: Type.STRING },
              lookupValue: { type: Type.STRING },
            },
            required: ["action", "lookupValue"],
          },
        },
      ];

      const contents: Content[] = [
        ...history.slice(-8).map((h) => ({
          role: h.role === "caller" ? "user" : "model",
          parts: [{ text: h.text }],
        })),
        { role: "user", parts: [{ text: message }] },
      ];

      for (let step = 0; step < 4; step++) {
        const resp = await ai.models.generateContent({
          model: textModel,
          contents,
          config: {
            systemInstruction: buildReceptionistSystemInstruction(business),
            tools: [{ functionDeclarations: declarations }],
          },
        });

        const calls = resp.functionCalls;
        if (!calls || calls.length === 0) {
          return NextResponse.json({
            ok: true,
            mode: "gemini_text",
            reply: resp.text || "How can I assist you further?",
            toolTrace,
          });
        }

        const modelParts = resp.candidates?.[0]?.content?.parts ?? [];
        contents.push({ role: "model", parts: modelParts });

        const responseParts = [];
        for (const call of calls) {
          const t0 = Date.now();
          const args = (call.args ?? {}) as Record<string, unknown>;
          let toolResult: Record<string, unknown> = {};
          let ok = true;

          if (call.name === "get_services_and_slots") {
            const res = await getServicesAndSlots(
              businessSlug,
              typeof args.date === "string" ? args.date : undefined
            );
            ok = res.ok;
            toolResult = res as unknown as Record<string, unknown>;
          } else if (call.name === "create_booking") {
            const res = await createBookingWithGuard({
              businessSlug,
              customerName: String(args.customerName ?? ""),
              customerEmail: String(args.customerEmail ?? ""),
              serviceName: String(args.serviceName ?? ""),
              bookingDate: String(args.bookingDate ?? ""),
              startTime: String(args.startTime ?? ""),
              channel: "web_chat",
              notes: typeof args.notes === "string" ? args.notes : "",
            });
            ok = res.ok;
            if (res.ok) {
              await dispatchN8nAutomation({
                businessSlug,
                eventType: "booking.confirmed",
                payload: {
                  bookingCode: res.booking.bookingCode,
                  customerName: res.booking.customerName,
                  customerEmail: res.booking.customerEmail,
                  serviceName: res.booking.serviceName,
                  price: res.booking.price,
                  bookingDate: res.booking.bookingDate,
                  startTime: res.booking.startTime,
                  endTime: res.booking.endTime,
                  channel: "web_chat",
                },
              });
            }
            toolResult = res as unknown as Record<string, unknown>;
          } else if (call.name === "manage_booking") {
            const act = args.action === "cancel" ? "cancel" : "lookup";
            const res = await manageBooking(businessSlug, act, String(args.lookupValue ?? ""));
            ok = res.ok;
            toolResult = res as unknown as Record<string, unknown>;
          }

          toolTrace.push({
            id: `tool-${Date.now()}-${step}`,
            name: call.name ?? "unknown",
            args,
            result: toolResult,
            ok,
            latencyMs: Date.now() - t0,
            ts: nowTimeStr(),
          });

          responseParts.push({
            functionResponse: {
              name: call.name ?? "unknown",
              response: toolResult,
            },
          });
        }

        contents.push({ role: "user", parts: responseParts });
      }
    }

    // Zero-key Deterministic Local Concierge Fallback (runs REAL Postgres + n8n tools!)
    const lower = message.toLowerCase();
    const tomorrow = getManilaDate(1).date;
    const today = getManilaDate(0).date;
    const targetDate = lower.includes("today") || lower.includes("ngayon") ? today : tomorrow;

    // 1. Lookup or Cancel by FD-XXXX
    const codeMatch = message.match(/FD-\d{4}/i);
    if (codeMatch || lower.includes("cancel") || lower.includes("check booking") || lower.includes("look up")) {
      const action: "cancel" | "lookup" = lower.includes("cancel") ? "cancel" : "lookup";
      const emailMatch = message.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      const lookupVal = codeMatch?.[0] ?? emailMatch?.[0] ?? "";
      const t0 = Date.now();
      const res = await manageBooking(businessSlug, action, lookupVal);
      toolTrace.push({
        id: `tool-${Date.now()}`,
        name: "manage_booking",
        args: { action, lookupValue: lookupVal },
        result: res,
        ok: res.ok,
        latencyMs: Date.now() - t0,
        ts: nowTimeStr(),
      });

      if (res.ok && res.action === "cancelled" && res.bookings[0]) {
        const b = res.bookings[0];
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
        return NextResponse.json({
          ok: true,
          mode: "deterministic_demo",
          reply: `Done! I've cancelled booking **${b.bookingCode}** (${b.serviceName} on ${b.bookingDate} at ${b.startTime}) and released the slot in PostgreSQL.`,
          toolTrace,
        });
      }

      if (res.ok && res.bookings.length > 0) {
        const b = res.bookings[0];
        return NextResponse.json({
          ok: true,
          mode: "deterministic_demo",
          reply: `Found booking **${b.bookingCode}**: **${b.serviceName}** for **${b.customerName}** on **${b.bookingDate}** at **${b.startTime}–${b.endTime}** (Status: \`${b.status}\`).`,
          toolTrace,
        });
      }

      return NextResponse.json({
        ok: true,
        mode: "deterministic_demo",
        reply: `I couldn't find an active booking matching "${lookupVal || "your query"}". Try a booking code like **FD-4012** or an email address.`,
        toolTrace,
      });
    }

    // 2. Fetch catalog & slots first
    const t0 = Date.now();
    const avail = await getServicesAndSlots(businessSlug, targetDate);
    toolTrace.push({
      id: `tool-${Date.now()}-avail`,
      name: "get_services_and_slots",
      args: { date: targetDate },
      result: avail.ok
        ? { date: avail.date, openSlots: avail.openSlots, bookedCount: avail.bookedSlots.length }
        : avail,
      ok: avail.ok,
      latencyMs: Date.now() - t0,
      ts: nowTimeStr(),
    });

    if (!avail.ok) {
      return NextResponse.json({ ok: false, error: avail.error }, { status: 400 });
    }

    // 3. Booking intent check
    const timeMatch = message.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{2}:\d{2})\b/i);
    const emailMatch = message.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    const wantsBook =
      lower.includes("book") ||
      lower.includes("schedule") ||
      lower.includes("reserve") ||
      lower.includes("pa-book") ||
      lower.includes("try booking");

    if (wantsBook && timeMatch) {
      const startTime = normalizeTimeHHMM(timeMatch[1]);
      const matchedSvc =
        avail.services.find((s) => lower.includes(s.name.toLowerCase())) ?? avail.services[0];
      const nameMatch = message.match(/for\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
      const customerName = nameMatch?.[1] ?? "Demo Caller";
      const customerEmail = emailMatch?.[0] ?? "caller@example.com";

      const t1 = Date.now();
      const created = await createBookingWithGuard({
        businessSlug,
        customerName,
        customerEmail,
        channel: "web_chat",
        serviceName: matchedSvc.name,
        bookingDate: targetDate,
        startTime,
        notes: "Created via FrontDesk AI Text Concierge",
      });

      let n8nSync = null;
      if (created.ok) {
        n8nSync = await dispatchN8nAutomation({
          businessSlug,
          eventType: "booking.confirmed",
          payload: {
            bookingCode: created.booking.bookingCode,
            customerName: created.booking.customerName,
            customerEmail: created.booking.customerEmail,
            serviceName: created.booking.serviceName,
            price: created.booking.price,
            bookingDate: created.booking.bookingDate,
            startTime: created.booking.startTime,
            endTime: created.booking.endTime,
            channel: "web_chat",
          },
        });
      }

      toolTrace.push({
        id: `tool-${Date.now()}-book`,
        name: "create_booking",
        args: {
          serviceName: matchedSvc.name,
          bookingDate: targetDate,
          startTime,
          customerName,
          customerEmail,
        },
        result: created.ok ? { bookingCode: created.booking.bookingCode, n8nSync } : created,
        ok: created.ok,
        latencyMs: Date.now() - t1,
        ts: nowTimeStr(),
      });

      if (!created.ok) {
        const alts =
          "suggestedOpenSlots" in created && created.suggestedOpenSlots?.length
            ? created.suggestedOpenSlots.join(", ")
            : avail.openSlots.slice(0, 3).join(", ");
        return NextResponse.json({
          ok: true,
          mode: "deterministic_demo",
          reply: `Double-booking blocked by PostgreSQL! **${startTime}** on **${targetDate}** is already reserved. Open slots right now: **${alts}**. Which one would you like instead?`,
          toolTrace,
        });
      }

      const b = created.booking;
      const priceLabel =
        b.price > 0 ? `${business.currencySymbol}${b.price.toLocaleString()}` : "Complimentary";
      return NextResponse.json({
        ok: true,
        mode: "deterministic_demo",
        reply: `Booked! **${b.serviceName}** (${priceLabel}) on **${b.bookingDate}** at **${b.startTime}–${b.endTime}** for **${b.customerName}**. Booking Code: **${b.bookingCode}**. Downstream n8n Calendar & 24h Reminder event dispatched!`,
        toolTrace,
      });
    }

    // 4. General pricing & availability reply
    const topServices = avail.services
      .map(
        (s) =>
          `• **${s.name}** (${s.durationMins}m) — ${
            s.price > 0 ? `${business.currencySymbol}${s.price.toLocaleString()}` : "Complimentary"
          }`
      )
      .join("\n");

    return NextResponse.json({
      ok: true,
      mode: "deterministic_demo",
      reply: `Hi! I'm **${business.receptionistName}** at **${business.name}**. Here are our services:\n${topServices}\n\nOpen slots on **${avail.date}**: **${avail.openSlots.join(", ")}**. Tell me a service, time, your name, and email to lock it in live!`,
      toolTrace,
    });
  } catch (err) {
    console.error("[POST /api/chat-fallback]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Chat request failed" },
      { status: 500 }
    );
  }
}
