import { db } from "@/db";
import { automationEvents } from "@/db/schema";
import { getActiveN8nConfig } from "@/lib/runtime-n8n";

export async function dispatchN8nAutomation(params: {
  businessSlug: string;
  eventType: "booking.confirmed" | "booking.cancelled";
  payload: Record<string, unknown>;
}) {
  const dynamicConfig = await getActiveN8nConfig();
  const targetUrl = dynamicConfig.n8nBaseUrl
    ? `${dynamicConfig.n8nBaseUrl}/webhook/frontdesk-booking`
    : process.env.N8N_BOOKING_WEBHOOK_URL?.trim() || "";
  const startedAt = Date.now();

  if (!targetUrl) {
    const simulatedLatency = 18 + Math.floor(Math.random() * 24);
    const [recorded] = await db
      .insert(automationEvents)
      .values({
        businessSlug: params.businessSlug,
        direction: "outbound_n8n",
        eventType: params.eventType,
        targetUrl: "n8n://local-preview (configure N8N_BOOKING_WEBHOOK_URL)",
        statusCode: 200,
        delivered: true,
        latencyMs: simulatedLatency,
        payload: {
          ...params.payload,
          mode: "preview_queued",
          downstreamActions: [
            "google_calendar.sync",
            "gmail.confirmation",
            "postgres.reminder_24h_queue",
          ],
        },
      })
      .returning();

    return {
      delivered: true,
      mode: "preview" as const,
      statusCode: 200,
      latencyMs: simulatedLatency,
      eventId: recorded?.id,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-FrontDesk-Event": params.eventType,
      },
      body: JSON.stringify({
        event: params.eventType,
        businessSlug: params.businessSlug,
        timestamp: new Date().toISOString(),
        data: params.payload,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const latencyMs = Date.now() - startedAt;
    const [recorded] = await db
      .insert(automationEvents)
      .values({
        businessSlug: params.businessSlug,
        direction: "outbound_n8n",
        eventType: params.eventType,
        targetUrl,
        statusCode: response.status,
        delivered: response.ok,
        latencyMs,
        payload: params.payload,
      })
      .returning();

    return {
      delivered: response.ok,
      mode: "live_webhook" as const,
      statusCode: response.status,
      latencyMs,
      eventId: recorded?.id,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : "Webhook delivery error";
    const [recorded] = await db
      .insert(automationEvents)
      .values({
        businessSlug: params.businessSlug,
        direction: "outbound_n8n",
        eventType: params.eventType,
        targetUrl,
        statusCode: 503,
        delivered: false,
        latencyMs,
        payload: { ...params.payload, error: message },
      })
      .returning();

    return {
      delivered: false,
      mode: "live_webhook" as const,
      statusCode: 503,
      latencyMs,
      error: message,
      eventId: recorded?.id,
    };
  }
}
