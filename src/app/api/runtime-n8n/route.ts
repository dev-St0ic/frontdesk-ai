import { NextResponse } from "next/server";
import { getActiveN8nConfig, setActiveN8nBaseUrl } from "@/lib/runtime-n8n";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-frontdesk-secret",
  "Cache-Control": "no-store, max-age=0",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  try {
    const config = await getActiveN8nConfig();
    return NextResponse.json(
      {
        ok: true,
        n8nBaseUrl: config.n8nBaseUrl,
        updatedAt: config.updatedAt,
      },
      { headers: CORS_HEADERS }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load runtime config";
    return NextResponse.json({ ok: false, error: message }, { status: 500, headers: CORS_HEADERS });
  }
}

export async function POST(request: Request) {
  try {
    const expectedSecret =
      process.env.FRONTDESK_WEBHOOK_SECRET?.trim() ||
      process.env.INBOUND_WEBHOOK_SECRET?.trim();
    const receivedSecret = request.headers.get("x-frontdesk-secret")?.trim();

    if (expectedSecret && receivedSecret !== expectedSecret) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json()) as { n8nBaseUrl?: string };
    if (!body?.n8nBaseUrl) {
      return NextResponse.json(
        { ok: false, error: "Missing n8nBaseUrl" },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const saved = await setActiveN8nBaseUrl(body.n8nBaseUrl);
    return NextResponse.json(
      {
        ok: true,
        n8nBaseUrl: saved.n8nBaseUrl,
        updatedAt: saved.updatedAt,
      },
      { headers: CORS_HEADERS }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save runtime config";
    return NextResponse.json({ ok: false, error: message }, { status: 400, headers: CORS_HEADERS });
  }
}
