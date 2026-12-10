import { GoogleGenAI, Modality } from "@google/genai";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { businesses } from "@/db/schema";
import {
  buildLiveToolDeclarations,
  buildReceptionistSystemInstruction,
} from "@/lib/live-config";

const tokenRequestSchema = z.object({
  businessSlug: z.string().min(1).default("dental-clinic"),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = tokenRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid request payload" },
        { status: 400 }
      );
    }

    const [business] = await db
      .select()
      .from(businesses)
      .where(eq(businesses.slug, parsed.data.businessSlug))
      .limit(1);

    if (!business) {
      return NextResponse.json(
        { ok: false, error: `Unknown business '${parsed.data.businessSlug}'` },
        { status: 404 }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const model = process.env.GEMINI_LIVE_MODEL?.trim() || "gemini-3.8-live";

    if (!apiKey) {
      return NextResponse.json(
        {
          ok: false,
          code: "MISSING_API_KEY",
          error:
            "GEMINI_API_KEY is not configured yet in .env. Add your Google AI Studio key to unlock live Gemini 3.8 Voice, or use Guided Demo / Text Agent mode right now.",
        },
        { status: 503 }
      );
    }

    const systemInstructionText = buildReceptionistSystemInstruction(business);
    const tools = [{ functionDeclarations: buildLiveToolDeclarations() }];

    const liveConfig = {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: business.voiceName,
          },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction: {
        parts: [{ text: systemInstructionText }],
      },
      tools,
    };

    const client = new GoogleGenAI({
      apiKey,
      apiVersion: "v1alpha",
    });

    const token = await client.authTokens.create({
      config: {
        uses: 1,
        liveConnectConstraints: {
          model,
          config: liveConfig,
        },
      },
    });

    return NextResponse.json({
      ok: true,
      token: token.name,
      model,
      business: {
        slug: business.slug,
        name: business.name,
        receptionistName: business.receptionistName,
        voiceName: business.voiceName,
      },
      liveConfig,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to mint ephemeral token";
    console.error("[POST /api/live/token]", err);
    return NextResponse.json(
      { ok: false, code: "TOKEN_MINT_FAILED", error: message },
      { status: 500 }
    );
  }
}
