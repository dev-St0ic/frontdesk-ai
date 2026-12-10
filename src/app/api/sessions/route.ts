import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { callSessions } from "@/db/schema";

const saveSessionSchema = z.object({
  businessSlug: z.string().min(1),
  channel: z.string().default("voice_call"),
  mode: z.enum(["live_voice", "text_agent", "guided_demo"]).default("live_voice"),
  durationSecs: z.number().int().min(0).default(0),
  outcome: z.string().default("inquiry"),
  bookingCode: z.string().nullable().optional(),
  revenueCaptured: z.number().int().min(0).default(0),
  avgToolLatencyMs: z.number().int().min(0).default(0),
  transcript: z
    .array(
      z.object({
        role: z.enum(["caller", "ai", "system"]),
        text: z.string(),
        ts: z.string(),
      })
    )
    .default([]),
  toolTrace: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        args: z.record(z.unknown()),
        result: z.unknown(),
        ok: z.boolean(),
        latencyMs: z.number(),
        ts: z.string(),
      })
    )
    .default([]),
});

export async function POST(request: Request) {
  try {
    const raw = await request.json();
    const parsed = saveSessionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid session payload" },
        { status: 400 }
      );
    }

    const sessionCode = `CALL-${Math.floor(1000 + Math.random() * 9000)}`;
    const [saved] = await db
      .insert(callSessions)
      .values({
        sessionCode,
        businessSlug: parsed.data.businessSlug,
        channel: parsed.data.channel,
        mode: parsed.data.mode,
        durationSecs: parsed.data.durationSecs,
        outcome: parsed.data.outcome,
        bookingCode: parsed.data.bookingCode ?? null,
        revenueCaptured: parsed.data.revenueCaptured,
        avgToolLatencyMs: parsed.data.avgToolLatencyMs,
        transcript: parsed.data.transcript,
        toolTrace: parsed.data.toolTrace,
      })
      .returning();

    return NextResponse.json({ ok: true, session: saved }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/sessions]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to save session" },
      { status: 500 }
    );
  }
}
