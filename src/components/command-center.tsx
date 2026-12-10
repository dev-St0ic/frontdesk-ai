"use client";

import {
  Activity,
  Bot,
  Building2,
  CalendarCheck2,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  Webhook,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ToolTraceEntry, TranscriptEntry } from "@/db/schema";
import { useLiveVoice } from "@/hooks/use-live-voice";
import { VoiceOrb } from "./voice-orb";

interface BusinessRecord {
  slug: string;
  name: string;
  industry: string;
  tagline: string;
  location: string;
  currency: string;
  currencySymbol: string;
  receptionistName: string;
  voiceName: string;
  hoursLabel: string;
  slotTimes: string[];
  greetingScript: string;
  samplePrompts: string[];
}

interface ServiceRecord {
  id: number;
  name: string;
  durationMins: number;
  price: number;
  description: string;
}

interface BookingRecord {
  id: number;
  bookingCode: string;
  businessSlug: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  channel: string;
  serviceName: string;
  price: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
  status: string;
  notes: string;
  reminderSent: boolean;
  createdAt: string;
}

interface ScheduleSlot {
  time: string;
  available: boolean;
  booking: BookingRecord | null;
}

interface CallSessionRecord {
  id: number;
  sessionCode: string;
  businessSlug: string;
  channel: string;
  mode: string;
  durationSecs: number;
  outcome: string;
  bookingCode: string | null;
  revenueCaptured: number;
  avgToolLatencyMs: number;
  transcript: TranscriptEntry[];
  toolTrace: ToolTraceEntry[];
  createdAt: string;
}

interface AutomationEventRecord {
  id: number;
  direction: string;
  eventType: string;
  targetUrl: string;
  statusCode: number;
  delivered: boolean;
  latencyMs: number;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface DashboardPayload {
  today: string;
  tomorrow: string;
  selectedDate: string;
  liveVoiceConfigured: boolean;
  liveModel: string;
  n8nWebhookConfigured: boolean;
  businesses: BusinessRecord[];
  activeBusiness: BusinessRecord;
  services: ServiceRecord[];
  scheduleSlots: ScheduleSlot[];
  bookings: BookingRecord[];
  sessions: CallSessionRecord[];
  automationEvents: AutomationEventRecord[];
  metrics: {
    callsHandled: number;
    confirmedBookings: number;
    revenueSecured: number;
    avgToolLatencyMs: number;
    activeChannels: string[];
  };
}

function formatDuration(secs: number) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function industryIcon(slug: string) {
  if (slug === "dental-clinic") return <Stethoscope className="h-4 w-4" />;
  if (slug === "auto-detailing") return <Car className="h-4 w-4" />;
  return <Building2 className="h-4 w-4" />;
}

function channelBadge(channel: string) {
  const styles: Record<string, string> = {
    voice_call: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    telegram: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    web_chat: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    messenger: "bg-blue-500/15 text-blue-300 border-blue-500/30",
    whatsapp: "bg-green-500/15 text-green-300 border-green-500/30",
  };
  const labels: Record<string, string> = {
    voice_call: "Live Voice",
    telegram: "Telegram",
    web_chat: "Web Chat",
    messenger: "Messenger",
    whatsapp: "WhatsApp",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        styles[channel] ?? "bg-slate-800 text-slate-300 border-slate-700"
      }`}
    >
      {labels[channel] ?? channel}
    </span>
  );
}

export function CommandCenter() {
  const [businessSlug, setBusinessSlug] = useState("dental-clinic");
  const [dateChoice, setDateChoice] = useState<"today" | "tomorrow">("tomorrow");
  const [activeTab, setActiveTab] = useState<"schedule" | "trace" | "logs">("schedule");
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [liveTools, setLiveTools] = useState<ToolTraceEntry[]>([]);
  const [textInput, setTextInput] = useState("");
  const [sendingText, setSendingText] = useState(false);
  const [isDemoRunning, setIsDemoRunning] = useState(false);
  const [highlightedSlot, setHighlightedSlot] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const loadDashboard = useCallback(
    async (slug = businessSlug, whichDate = dateChoice) => {
      try {
        const currentDateParam =
          data && whichDate === "today"
            ? data.today
            : data && whichDate === "tomorrow"
              ? data.tomorrow
              : "";
        const qs = new URLSearchParams({ business: slug });
        if (currentDateParam) qs.set("date", currentDateParam);

        const res = await fetch(`/api/dashboard?${qs.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (json.ok) {
          setData(json);
        }
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [businessSlug, dateChoice]
  );

  useEffect(() => {
    void loadDashboard(businessSlug, dateChoice);
  }, [businessSlug, dateChoice, loadDashboard]);

  const handleToolCompleted = useCallback((entry: ToolTraceEntry) => {
    setLiveTools((prev) => [entry, ...prev].slice(0, 30));
    if (entry.name === "create_booking" && entry.ok && typeof entry.args.startTime === "string") {
      setHighlightedSlot(entry.args.startTime);
      setTimeout(() => setHighlightedSlot(null), 5000);
    }
  }, []);

  const voice = useLiveVoice({
    businessSlug,
    onToolCompleted: handleToolCompleted,
    onBookingMutated: () => {
      void loadDashboard(businessSlug, dateChoice);
    },
  });

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [voice.transcript]);

  const handleSwitchBusiness = async (slug: string) => {
    if (slug === businessSlug) return;
    if (voice.status !== "idle") {
      await voice.stopCall(false);
    }
    setBusinessSlug(slug);
    voice.setTranscript([]);
    voice.setErrorMessage(null);
    setLiveTools([]);
  };

  const handleSendText = async (overrideMessage?: string) => {
    const msg = (overrideMessage ?? textInput).trim();
    if (!msg || sendingText) return;
    setTextInput("");

    // If a live voice call is active, inject directly into the live WebSocket session
    if (
      voice.status === "listening" ||
      voice.status === "speaking" ||
      voice.status === "tool_running"
    ) {
      voice.sendLiveText(msg);
      return;
    }

    setSendingText(true);
    voice.appendTranscript("caller", msg);

    try {
      const historyForApi = voice.transcript
        .filter((t) => t.role === "caller" || t.role === "ai")
        .map((t) => ({ role: t.role as "caller" | "ai", text: t.text }));

      const res = await fetch("/api/chat-fallback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug,
          message: msg,
          history: historyForApi,
        }),
      });
      const json = await res.json();

      if (Array.isArray(json.toolTrace) && json.toolTrace.length > 0) {
        for (const entry of json.toolTrace as ToolTraceEntry[]) {
          handleToolCompleted(entry);
        }
      }

      if (json.reply) {
        voice.appendTranscript("ai", json.reply);
      } else if (json.error) {
        voice.appendTranscript("system", `Error: ${json.error}`);
      }
      await loadDashboard(businessSlug, dateChoice);
    } finally {
      setSendingText(false);
    }
  };

  const runGuidedDemo = async () => {
    if (!data || isDemoRunning) return;
    setIsDemoRunning(true);
    setActiveTab("schedule");
    setDateChoice("tomorrow");
    voice.setErrorMessage(null);
    voice.setTranscript([]);

    const biz = data.activeBusiness;
    const tomorrow = data.tomorrow;
    const takenSlot = data.scheduleSlots.find((s) => !s.available)?.time ?? biz.slotTimes[0];
    const openSlot = data.scheduleSlots.find((s) => s.available)?.time ?? biz.slotTimes[biz.slotTimes.length - 1];
    const primaryService = data.services[1] ?? data.services[0];
    const demoCustomer = "Elena Navarro";
    const demoEmail = "elena.navarro@example.com";

    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const traceCollected: ToolTraceEntry[] = [];
    const transcriptCollected: TranscriptEntry[] = [];
    const pushLine = (role: TranscriptEntry["role"], text: string) => {
      const entry: TranscriptEntry = {
        role,
        text,
        ts: new Date().toLocaleTimeString("en-GB", { hour12: false }),
      };
      transcriptCollected.push(entry);
      voice.appendTranscript(role, text);
    };

    try {
      pushLine("system", `Guided Live Call Simulation started for ${biz.name} (real PostgreSQL + n8n APIs).`);
      await wait(650);
      pushLine("ai", biz.greetingScript);
      await wait(950);

      pushLine(
        "caller",
        `Hi ${biz.receptionistName}! Can I book ${primaryService.name} tomorrow at ${takenSlot}?`
      );
      await wait(650);

      // Step 1: Real DB availability check
      const r1 = await fetch("/api/tools/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug,
          toolName: "get_services_and_slots",
          args: { date: tomorrow },
          channel: "voice_call",
        }),
      });
      const j1 = await r1.json();
      const t1: ToolTraceEntry = {
        id: `demo-1-${Date.now()}`,
        name: "get_services_and_slots",
        args: { date: tomorrow },
        result: j1.result,
        ok: j1.ok,
        latencyMs: j1.latencyMs ?? 22,
        ts: new Date().toLocaleTimeString("en-GB", { hour12: false }),
      };
      traceCollected.push(t1);
      handleToolCompleted(t1);

      // Step 2: Intentionally attempt double-booking to showcase Postgres unique constraint!
      const r2 = await fetch("/api/tools/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug,
          toolName: "create_booking",
          args: {
            customerName: demoCustomer,
            customerEmail: demoEmail,
            serviceName: primaryService.name,
            bookingDate: tomorrow,
            startTime: takenSlot,
            notes: "Double-booking guard verification",
          },
          channel: "voice_call",
        }),
      });
      const j2 = await r2.json();
      const t2: ToolTraceEntry = {
        id: `demo-2-${Date.now()}`,
        name: "create_booking",
        args: { serviceName: primaryService.name, bookingDate: tomorrow, startTime: takenSlot },
        result: j2.result,
        ok: j2.ok,
        latencyMs: j2.latencyMs ?? 29,
        ts: new Date().toLocaleTimeString("en-GB", { hour12: false }),
      };
      traceCollected.push(t2);
      handleToolCompleted(t2);

      if (!j2.ok) {
        pushLine(
          "system",
          `PostgreSQL Double-Booking Guard blocked ${takenSlot} (SQLSTATE 23505 unique active slot index).`
        );
        await wait(700);
        pushLine(
          "ai",
          `Sorry! ${takenSlot} tomorrow was just reserved. I do have ${openSlot} wide open for ${primaryService.name} (${
            primaryService.price > 0
              ? `${biz.currencySymbol}${primaryService.price.toLocaleString()}`
              : "Complimentary"
          }). Want me to lock in ${openSlot}?`
        );
        await wait(1100);
        pushLine("caller", `Yes please! Book ${openSlot} under ${demoCustomer}, ${demoEmail}.`);
        await wait(700);

        const r3 = await fetch("/api/tools/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            businessSlug,
            toolName: "create_booking",
            args: {
              customerName: demoCustomer,
              customerEmail: demoEmail,
              serviceName: primaryService.name,
              bookingDate: tomorrow,
              startTime: openSlot,
              notes: "Booked via Guided Live Voice Demo",
            },
            channel: "voice_call",
          }),
        });
        const j3 = await r3.json();
        const t3: ToolTraceEntry = {
          id: `demo-3-${Date.now()}`,
          name: "create_booking",
          args: {
            customerName: demoCustomer,
            serviceName: primaryService.name,
            bookingDate: tomorrow,
            startTime: openSlot,
          },
          result: j3.result,
          ok: j3.ok,
          latencyMs: j3.latencyMs ?? 35,
          ts: new Date().toLocaleTimeString("en-GB", { hour12: false }),
        };
        traceCollected.push(t3);
        handleToolCompleted(t3);

        if (j3.ok) {
          pushLine(
            "ai",
            `All set, ${demoCustomer}! You're confirmed for ${primaryService.name} tomorrow at ${openSlot} under code ${j3.result.bookingCode}. Your n8n Google Calendar invite, confirmation email, and 24-hour reminder are queued!`
          );
          await fetch("/api/sessions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              businessSlug,
              channel: "voice_call",
              mode: "guided_demo",
              durationSecs: 32,
              outcome: "booked",
              bookingCode: j3.result.bookingCode,
              revenueCaptured: Number(j3.result.price ?? 0),
              avgToolLatencyMs: Math.round(
                traceCollected.reduce((s, x) => s + x.latencyMs, 0) / traceCollected.length
              ),
              transcript: transcriptCollected,
              toolTrace: traceCollected,
            }),
          });
        }
      } else {
        pushLine(
          "ai",
          `Confirmed! ${primaryService.name} booked for tomorrow at ${takenSlot} under ${j2.result.bookingCode}.`
        );
      }

      await loadDashboard(businessSlug, "tomorrow");
    } finally {
      setIsDemoRunning(false);
    }
  };

  const handleCancelBooking = async (bookingCode: string) => {
    await fetch(
      `/api/dashboard?bookingCode=${encodeURIComponent(bookingCode)}&businessSlug=${encodeURIComponent(businessSlug)}`,
      { method: "DELETE" }
    );
    await loadDashboard(businessSlug, dateChoice);
  };

  const copyInboundSnippet = () => {
    const snippet = `curl -X POST http://localhost:3001/api/webhooks/inbound \\
  -H "Content-Type: application/json" \\
  -H "x-frontdesk-secret: frontdesk-dev-webhook-secret" \\
  -d '{"businessSlug":"${businessSlug}","channel":"telegram","customerName":"Jerald Reyes","customerEmail":"jerald@example.com","serviceName":"${data?.services[0]?.name ?? "Teeth Cleaning"}","bookingDate":"${data?.tomorrow ?? "2026-12-11"}","startTime":"15:00"}'`;
    void navigator.clipboard.writeText(snippet);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  if (loading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 px-6 py-4 text-sm text-slate-300">
          <RefreshCw className="h-4 w-4 animate-spin text-emerald-400" />
          Loading FrontDesk AI Command Center...
        </div>
      </div>
    );
  }

  const biz = data.activeBusiness;
  const isVoiceActive =
    voice.status === "connecting" ||
    voice.status === "listening" ||
    voice.status === "speaking" ||
    voice.status === "tool_running";

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
      {/* Top Command Bar */}
      <header className="mb-5 flex flex-col gap-4 rounded-2xl border border-slate-800/90 bg-slate-950/75 p-4 backdrop-blur-xl lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/20">
            <Phone className="h-5 w-5 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-white">
                FrontDesk AI
              </h1>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                {data.liveModel}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Live Voice + Omnichannel AI Receptionist &amp; PostgreSQL Booking Command Center
            </p>
          </div>
        </div>

        {/* 3-Industry Switcher Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {data.businesses.map((b) => {
            const active = b.slug === businessSlug;
            return (
              <button
                key={b.slug}
                onClick={() => void handleSwitchBusiness(b.slug)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                  active
                    ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200 shadow-sm shadow-emerald-500/15"
                    : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                {industryIcon(b.slug)}
                <span>{b.name.split(" — ")[0].replace(" Studio", "")}</span>
              </button>
            );
          })}
        </div>

        {/* Live Status Badge */}
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
              data.liveVoiceConfigured
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-sky-500/30 bg-sky-500/10 text-sky-300"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                data.liveVoiceConfigured ? "bg-emerald-400 animate-pulse" : "bg-sky-400"
              }`}
            />
            {data.liveVoiceConfigured ? "Gemini Live Voice Ready" : "Interactive Demo + DB Mode"}
          </span>
        </div>
      </header>

      {/* ROI Metrics Strip */}
      <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Calls &amp; Chats Handled</span>
            <Activity className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">{data.metrics.callsHandled}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {data.metrics.activeChannels.map((ch) => (
              <span key={ch}>{channelBadge(ch)}</span>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Confirmed Bookings</span>
            <CalendarCheck2 className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">
            {data.metrics.confirmedBookings}
          </p>
          <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            Postgres Double-Booking Guard ON
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Revenue Secured</span>
            <Zap className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">
            {biz.currencySymbol}
            {data.metrics.revenueSecured.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Captured automatically 24/7
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Avg Tool Latency</span>
            <Database className="h-4 w-4 text-cyan-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">
            {data.metrics.avgToolLatencyMs}
            <span className="ml-1 text-sm font-normal text-slate-400">ms</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Non-blocking async SQL + n8n sync
          </p>
        </div>
      </section>

      {/* Main Split-Screen Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN (5 cols): Live Voice Receptionist Studio */}
        <section className="flex flex-col rounded-2xl border border-slate-800/90 bg-slate-950/75 p-5 backdrop-blur-xl lg:col-span-5">
          {/* Persona Header */}
          <div className="flex items-start justify-between border-b border-slate-800/80 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-white">
                  {biz.receptionistName} — {biz.name}
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                {biz.tagline} • Voice:{" "}
                <span className="font-mono text-emerald-300">{biz.voiceName}</span>
              </p>
            </div>
            {isVoiceActive && (
              <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-emerald-300">
                {formatDuration(voice.durationSecs)}
              </span>
            )}
          </div>

          {/* Animated Live Voice Orb */}
          <VoiceOrb
            status={voice.status}
            isDemoRunning={isDemoRunning}
            isMuted={voice.isMuted}
            micLevel={voice.micLevel}
            aiLevel={voice.aiLevel}
            receptionistName={biz.receptionistName}
          />

          {/* Primary Call Controls */}
          <div className="grid grid-cols-2 gap-2.5">
            {!isVoiceActive ? (
              <button
                onClick={() => void voice.startCall()}
                disabled={isDemoRunning}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-50"
              >
                <Phone className="h-4 w-4 stroke-[2.5]" />
                Start Live Voice Call
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  onClick={() => void voice.stopCall(true)}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500 px-3 py-3 text-sm font-semibold text-white shadow-lg shadow-rose-500/20 hover:bg-rose-400"
                >
                  <PhoneOff className="h-4 w-4" />
                  End Call
                </button>
                <button
                  onClick={voice.toggleMute}
                  className={`inline-flex items-center justify-center rounded-xl border px-3.5 py-3 ${
                    voice.isMuted
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                      : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
                  }`}
                  title={voice.isMuted ? "Unmute mic" : "Mute mic"}
                >
                  {voice.isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
              </div>
            )}

            <button
              onClick={() => void runGuidedDemo()}
              disabled={isDemoRunning || isVoiceActive}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-500/35 bg-sky-500/12 px-4 py-3 text-sm font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
            >
              <Play className="h-4 w-4 fill-current" />
              {isDemoRunning ? "Simulating..." : "1-Click Live Demo"}
            </button>
          </div>

          {voice.errorMessage && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{voice.errorMessage}</span>
            </div>
          )}

          {/* Quick Scenario Prompt Chips */}
          <div className="mt-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Quick Test Scenarios (Real Postgres + n8n)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {biz.samplePrompts.map((prompt, i) => (
                <button
                  key={i}
                  onClick={() => void handleSendText(prompt)}
                  disabled={sendingText || isDemoRunning}
                  className="rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-left text-[11px] text-slate-300 hover:border-emerald-500/40 hover:bg-slate-800 hover:text-white disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {/* Live Transcript Stream */}
          <div className="mt-4 flex flex-1 flex-col rounded-xl border border-slate-800/80 bg-slate-900/60">
            <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Live Call Transcript
              </span>
              <span className="text-[11px] text-slate-500">
                {voice.transcript.length} events
              </span>
            </div>

            <div className="h-64 space-y-2.5 overflow-y-auto p-3.5 text-xs">
              {voice.transcript.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center text-slate-500">
                  <Sparkles className="mb-2 h-5 w-5 text-slate-600" />
                  <p>
                    Click <strong className="text-slate-300">Start Live Voice Call</strong>,{" "}
                    <strong className="text-slate-300">1-Click Live Demo</strong>, or type below.
                  </p>
                </div>
              ) : (
                voice.transcript.map((item, idx) => (
                  <div
                    key={idx}
                    className={`flex flex-col ${
                      item.role === "caller"
                        ? "items-end"
                        : item.role === "system"
                          ? "items-center"
                          : "items-start"
                    }`}
                  >
                    {item.role === "system" ? (
                      <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-3 py-1 font-mono text-[10px] text-amber-300">
                        {item.text}
                      </span>
                    ) : (
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                          item.role === "caller"
                            ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-100"
                            : "bg-slate-800/90 border border-slate-700/80 text-slate-200"
                        }`}
                      >
                        <div className="mb-0.5 flex items-center justify-between gap-3 text-[10px] font-semibold opacity-70">
                          <span>{item.role === "caller" ? "Caller" : biz.receptionistName}</span>
                          <span className="font-mono">{item.ts}</span>
                        </div>
                        <p className="whitespace-pre-line">{item.text}</p>
                      </div>
                    )}
                  </div>
                ))
              )}
              <div ref={transcriptEndRef} />
            </div>

            {/* Text-to-Agent Input Fallback */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendText();
              }}
              className="flex items-center gap-2 border-t border-slate-800/80 p-2.5"
            >
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={`Type to ${biz.receptionistName} (English or Taglish)...`}
                className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sendingText || !textInput.trim()}
                className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </section>

        {/* RIGHT COLUMN (7 cols): Real-Time Operations Dashboard */}
        <section className="flex flex-col rounded-2xl border border-slate-800/90 bg-slate-950/75 p-5 backdrop-blur-xl lg:col-span-7">
          {/* Tabs Bar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-1">
              {(
                [
                  { id: "schedule", label: "Live Schedule", icon: CalendarCheck2 },
                  { id: "trace", label: "Tool & n8n Trace", icon: Webhook },
                  { id: "logs", label: "Call Archive", icon: Clock },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      active
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        : "text-slate-400 hover:text-slate-200 border border-transparent"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {activeTab === "schedule" && (
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  onClick={() => setDateChoice("today")}
                  className={`rounded-lg border px-2.5 py-1.5 font-medium ${
                    dateChoice === "today"
                      ? "border-sky-500/40 bg-sky-500/15 text-sky-200"
                      : "border-slate-800 bg-slate-900 text-slate-400 hover:text-white"
                  }`}
                >
                  Today ({data.today})
                </button>
                <button
                  onClick={() => setDateChoice("tomorrow")}
                  className={`rounded-lg border px-2.5 py-1.5 font-medium ${
                    dateChoice === "tomorrow"
                      ? "border-sky-500/40 bg-sky-500/15 text-sky-200"
                      : "border-slate-800 bg-slate-900 text-slate-400 hover:text-white"
                  }`}
                >
                  Tomorrow ({data.tomorrow})
                </button>
              </div>
            )}
          </div>

          {/* TAB 1: LIVE SCHEDULE & SERVICE CATALOG */}
          {activeTab === "schedule" && (
            <div className="space-y-5">
              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Real-Time Slot Board — {data.selectedDate} ({biz.location})
                  </h3>
                  <span className="text-[11px] text-slate-500">{biz.hoursLabel}</span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {data.scheduleSlots.map((slot) => {
                    const isNew = highlightedSlot === slot.time;
                    return (
                      <div
                        key={slot.time}
                        className={`rounded-xl border p-3.5 transition-all ${
                          slot.available
                            ? "border-slate-800/90 bg-slate-900/40 hover:border-slate-700"
                            : isNew
                              ? "border-emerald-400 bg-emerald-500/15 ring-2 ring-emerald-400/40"
                              : "border-emerald-500/30 bg-emerald-950/25"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-sm font-bold text-white">
                            {slot.time}
                          </span>
                          {slot.available ? (
                            <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-slate-400">
                              Open Slot
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              {channelBadge(slot.booking!.channel)}
                              <button
                                onClick={() => void handleCancelBooking(slot.booking!.bookingCode)}
                                className="rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                                title="Cancel booking & release slot"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {slot.booking ? (
                          <div className="mt-2 space-y-1 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-emerald-200">
                                {slot.booking.serviceName}
                              </span>
                              <span className="font-mono text-[11px] font-semibold text-emerald-400">
                                {slot.booking.bookingCode}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-400">
                              <span>{slot.booking.customerName}</span>
                              <span>
                                {slot.booking.price > 0
                                  ? `${biz.currencySymbol}${slot.booking.price.toLocaleString()}`
                                  : "Complimentary"}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <p className="mt-2 text-[11px] text-slate-500">
                            Available for instant voice, Telegram, or web reservation
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Authoritative Service Catalog */}
              <div>
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Authoritative PostgreSQL Service Catalog (Zero Price Hallucination)
                </h3>
                <div className="overflow-hidden rounded-xl border border-slate-800/80">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900/90 text-[11px] uppercase text-slate-400">
                      <tr>
                        <th className="px-3.5 py-2.5">Service</th>
                        <th className="px-3.5 py-2.5">Duration</th>
                        <th className="px-3.5 py-2.5 text-right">Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 bg-slate-950/40">
                      {data.services.map((svc) => (
                        <tr key={svc.id} className="hover:bg-slate-900/40">
                          <td className="px-3.5 py-2.5">
                            <div className="font-medium text-slate-200">{svc.name}</div>
                            <div className="text-[11px] text-slate-500">{svc.description}</div>
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-slate-400">
                            {svc.durationMins}m
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-emerald-300">
                            {svc.price > 0
                              ? `${biz.currencySymbol}${svc.price.toLocaleString()}`
                              : "Free"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LIVE TOOL & N8N TRACE */}
          {activeTab === "trace" && (
            <div className="space-y-5">
              {/* Live Session Non-Blocking Tool Calls */}
              <div>
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Non-Blocking AI Function Calls (Live Session)
                </h3>
                {liveTools.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-500">
                    No tool calls yet in this session — click <strong>1-Click Live Demo</strong> or speak/type to watch real-time SQL tool traces!
                  </div>
                ) : (
                  <div className="space-y-2">
                    {liveTools.map((t) => (
                      <div
                        key={t.id}
                        className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            {t.ok ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <ShieldAlert className="h-4 w-4 text-amber-400" />
                            )}
                            <span className="font-mono font-semibold text-white">{t.name}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                t.ok
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-amber-500/15 text-amber-300"
                              }`}
                            >
                              {t.ok ? "OK" : "CONFLICT BLOCKED"}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">
                            {t.latencyMs}ms • {t.ts}
                          </span>
                        </div>
                        <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 p-2 font-mono text-[10px] text-slate-300">
                          {JSON.stringify({ args: t.args, result: t.result }, null, 2)}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* n8n Automation Bridge Feed */}
              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    n8n Automation Bridge &amp; Omnichannel Sync Log
                  </h3>
                  <button
                    onClick={copyInboundSnippet}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-emerald-500/40 hover:text-white"
                  >
                    {copiedWebhook ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied Webhook cURL
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy n8n Inbound Webhook
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-2">
                  {data.automationEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-xl border border-slate-800/80 bg-slate-900/50 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              ev.direction === "outbound_n8n"
                                ? "bg-cyan-500/15 text-cyan-300"
                                : "bg-sky-500/15 text-sky-300"
                            }`}
                          >
                            {ev.direction === "outbound_n8n" ? "OUTBOUND → n8n" : "INBOUND ← CHANNEL"}
                          </span>
                          <span className="font-semibold text-slate-200">{ev.eventType}</span>
                        </div>
                        <span className="font-mono text-[11px] text-emerald-400">
                          HTTP {ev.statusCode} • {ev.latencyMs}ms
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[10px] text-slate-500">{ev.targetUrl}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: CALL ARCHIVE */}
          {activeTab === "logs" && (
            <div className="space-y-3">
              {data.sessions.map((sess) => (
                <div
                  key={sess.id}
                  className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-white">{sess.sessionCode}</span>
                      {channelBadge(sess.channel)}
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
                        {sess.outcome}
                      </span>
                      {sess.bookingCode && (
                        <span className="font-mono text-[11px] text-sky-300">
                          {sess.bookingCode}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400">
                      <span>{sess.durationSecs}s</span>
                      <span>{sess.avgToolLatencyMs}ms tools</span>
                      {sess.revenueCaptured > 0 && (
                        <span className="font-semibold text-emerald-300">
                          +{biz.currencySymbol}
                          {sess.revenueCaptured.toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>

                  {sess.transcript.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-300">
                      {sess.transcript.slice(0, 4).map((line, idx) => (
                        <p key={idx}>
                          <strong
                            className={
                              line.role === "caller"
                                ? "text-emerald-300"
                                : line.role === "system"
                                  ? "text-amber-300"
                                  : "text-sky-300"
                            }
                          >
                            {line.role === "caller"
                              ? "Caller"
                              : line.role === "system"
                                ? "System"
                                : biz.receptionistName}
                            :
                          </strong>{" "}
                          {line.text}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
