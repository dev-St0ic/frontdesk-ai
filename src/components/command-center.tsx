"use client";

import {
  ArrowUpRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Play,
  RefreshCw,
  Send,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

function nowTime() {
  return new Date().toLocaleTimeString("en-GB", { hour12: false });
}

function formatTimer(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatMoney(amount: number, symbol = "₱"): string {
  if (amount <= 0) return "Complimentary";
  return `${symbol}${amount.toLocaleString("en-PH")}`;
}

function formatSlot12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = mStr ?? "00";
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
}

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function shiftDateISO(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function channelLabel(channel: string): string {
  switch (channel) {
    case "voice_call":
      return "Voice Call";
    case "telegram":
      return "Telegram";
    case "whatsapp":
      return "WhatsApp";
    default:
      return "Web Chat";
  }
}

function friendlyToolTitle(name: string, ok: boolean, conflict: boolean): string {
  if (name === "get_services_and_slots") return "Checked live availability & pricing";
  if (name === "create_booking") {
    if (conflict) return "Blocked double-booking attempt";
    return ok ? "Confirmed appointment & queued reminder" : "Booking failed";
  }
  if (name === "manage_booking") return "Looked up or updated existing booking";
  return name;
}

function friendlyEventTitle(eventType: string): string {
  if (eventType === "booking.confirmed") return "Synced new booking to Calendar & Email";
  if (eventType === "booking.cancelled") return "Released cancelled slot & notified calendar";
  if (eventType.includes("booking_cancelled")) return "Cancelled Telegram booking & released slot";
  if (eventType.includes("booking_synced")) return "Synced live booking from Telegram";
  if (eventType.includes("inbound")) return "Received omnichannel booking from n8n";
  return eventType;
}

export function CommandCenter() {
  const [businessSlug, setBusinessSlug] = useState("dental-clinic");
  const [selectedDate, setSelectedDate] = useState("");
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<
    "schedule" | "cancelled" | "rates" | "automation" | "history"
  >("schedule");
  const [showGuide, setShowGuide] = useState(true);

  const [toolTraces, setToolTraces] = useState<ToolTraceEntry[]>([]);
  const [textInput, setTextInput] = useState("");
  const [sendingText, setSendingText] = useState(false);
  const [isDemoRunning, setIsDemoRunning] = useState(false);
  const [recentBookingCode, setRecentBookingCode] = useState<string | null>(null);
  const [cancellingCode, setCancellingCode] = useState<string | null>(null);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [expandedSessionId, setExpandedSessionId] = useState<number | null>(null);
  const [showWebhookModal, setShowWebhookModal] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const fetchDashboard = useCallback(
    async (slug = businessSlug, dateStr = selectedDate) => {
      try {
        const params = new URLSearchParams({ business: slug });
        if (dateStr) params.set("date", dateStr);
        const res = await fetch(`/api/dashboard?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json: DashboardPayload = await res.json();
        setData(json);
        if (!dateStr && json.selectedDate) {
          setSelectedDate(json.selectedDate);
        }
      } finally {
        setLoading(false);
      }
    },
    [businessSlug, selectedDate]
  );

  useEffect(() => {
    void fetchDashboard(businessSlug, selectedDate);
  }, [businessSlug, selectedDate, fetchDashboard]);

  // Silent 8-second live sync so inbound Telegram/WhatsApp bookings & cancellations appear hands-free
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === "visible" && !isDemoRunning) {
        void fetchDashboard(businessSlug, selectedDate);
      }
    }, 8000);
    return () => clearInterval(interval);
  }, [businessSlug, selectedDate, fetchDashboard, isDemoRunning]);

  const handleToolCompleted = useCallback((entry: ToolTraceEntry) => {
    setToolTraces((prev) => [entry, ...prev].slice(0, 30));
    if (entry.name === "create_booking" && entry.ok) {
      const code = (entry.result as { bookingCode?: string } | undefined)?.bookingCode;
      if (code) {
        setRecentBookingCode(code);
        setTimeout(() => setRecentBookingCode(null), 5000);
      }
    }
  }, []);

  const voice = useLiveVoice({
    businessSlug,
    onToolCompleted: handleToolCompleted,
    onBookingMutated: () => {
      void fetchDashboard(businessSlug, selectedDate);
    },
  });

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [voice.transcript]);

  const isCallActive =
    voice.status === "connecting" ||
    voice.status === "listening" ||
    voice.status === "speaking" ||
    voice.status === "tool_running";

  const handleSwitchBusiness = async (slug: string) => {
    if (slug === businessSlug) return;
    if (isCallActive) {
      await voice.stopCall(false);
    }
    setBusinessSlug(slug);
    setToolTraces([]);
    voice.setTranscript([]);
    voice.setErrorMessage(null);
  };

  const handleSendText = async (customText?: string) => {
    const msg = (customText ?? textInput).trim();
    if (!msg || sendingText) return;
    setTextInput("");

    if (isCallActive) {
      voice.sendLiveText(msg);
      return;
    }

    setSendingText(true);
    voice.appendTranscript("caller", msg);

    try {
      const history = voice.transcript
        .filter((t): t is TranscriptEntry & { role: "caller" | "ai" } => t.role !== "system")
        .slice(-8)
        .map((t) => ({ role: t.role, text: t.text }));

      const res = await fetch("/api/chat-fallback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug,
          message: msg,
          history,
        }),
      });
      const json = await res.json();

      if (Array.isArray(json.toolTrace)) {
        for (const entry of json.toolTrace as ToolTraceEntry[]) {
          handleToolCompleted(entry);
        }
      }
      voice.appendTranscript("ai", json.reply || json.error || "Unable to respond.");
      await fetchDashboard(businessSlug, selectedDate);
    } finally {
      setSendingText(false);
    }
  };

  const runGuidedDemo = async () => {
    if (isDemoRunning || !data) return;
    setIsDemoRunning(true);
    setActiveTab("schedule");
    voice.setTranscript([]);
    voice.setErrorMessage(null);

    const demoDate = data.tomorrow;
    setSelectedDate(demoDate);
    const svc = data.services[1] ?? data.services[0];
    const takenSlot = data.scheduleSlots.find((s) => !s.available)?.time ?? "14:00";
    const openSlot = data.scheduleSlots.find((s) => s.available)?.time ?? "15:00";

    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const demoTranscript: TranscriptEntry[] = [];
    const demoTrace: ToolTraceEntry[] = [];

    const addLine = (role: TranscriptEntry["role"], text: string) => {
      const item: TranscriptEntry = { role, text, ts: nowTime() };
      demoTranscript.push(item);
      voice.setTranscript([...demoTranscript]);
    };

    try {
      addLine(
        "caller",
        `Hi ${data.activeBusiness.receptionistName}, open ba kayo bukas ng ${formatSlot12h(takenSlot)} for ${svc.name}?`
      );
      await wait(600);

      const r1 = await fetch("/api/tools/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug,
          toolName: "get_services_and_slots",
          args: { date: demoDate },
          channel: "voice_call",
        }),
      }).then((r) => r.json());

      const t1: ToolTraceEntry = {
        id: `demo-1-${Date.now()}`,
        name: "get_services_and_slots",
        args: { date: demoDate },
        result: r1.result,
        ok: Boolean(r1.ok),
        latencyMs: r1.latencyMs ?? 0,
        ts: nowTime(),
      };
      demoTrace.push(t1);
      handleToolCompleted(t1);
      addLine("system", `Checked live calendar for ${formatShortDate(demoDate)} (${t1.latencyMs}ms)`);
      await wait(700);

      const r2 = await fetch("/api/tools/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug,
          toolName: "create_booking",
          args: {
            customerName: "Marco Santos",
            customerEmail: "marco.santos@example.com",
            serviceName: svc.name,
            bookingDate: demoDate,
            startTime: takenSlot,
          },
          channel: "voice_call",
        }),
      }).then((r) => r.json());

      const t2: ToolTraceEntry = {
        id: `demo-2-${Date.now()}`,
        name: "create_booking",
        args: { serviceName: svc.name, bookingDate: demoDate, startTime: takenSlot },
        result: r2.result,
        ok: Boolean(r2.ok),
        latencyMs: r2.latencyMs ?? 0,
        ts: nowTime(),
      };
      demoTrace.push(t2);
      handleToolCompleted(t2);
      addLine(
        "system",
        `${formatSlot12h(takenSlot)} already booked — double-booking blocked automatically`
      );

      addLine(
        "ai",
        `Sorry po, ${formatSlot12h(takenSlot)} is already reserved. ${formatSlot12h(openSlot)} tomorrow is open for ${svc.name} (${formatMoney(svc.price, data.activeBusiness.currencySymbol)}) — would you like me to reserve that time instead?`
      );
      await wait(850);

      addLine(
        "caller",
        `Sige po, book ${formatSlot12h(openSlot)} tomorrow. Marco Santos, marco.santos@example.com.`
      );
      await wait(650);

      const r3 = await fetch("/api/tools/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug,
          toolName: "create_booking",
          args: {
            customerName: "Marco Santos",
            customerEmail: "marco.santos@example.com",
            serviceName: svc.name,
            bookingDate: demoDate,
            startTime: openSlot,
            notes: "Booked via live voice demo",
          },
          channel: "voice_call",
        }),
      }).then((r) => r.json());

      const t3: ToolTraceEntry = {
        id: `demo-3-${Date.now()}`,
        name: "create_booking",
        args: {
          customerName: "Marco Santos",
          serviceName: svc.name,
          bookingDate: demoDate,
          startTime: openSlot,
        },
        result: r3.result,
        ok: Boolean(r3.ok),
        latencyMs: r3.latencyMs ?? 0,
        ts: nowTime(),
      };
      demoTrace.push(t3);
      handleToolCompleted(t3);

      const confirmedCode = r3.result?.bookingCode ?? "FD-NEW";
      addLine(
        "system",
        `Booked ${confirmedCode} at ${formatSlot12h(openSlot)} · Calendar & 24h reminder triggered`
      );
      addLine(
        "ai",
        `Confirmed, Sir Marco! Your booking code is ${confirmedCode} for ${svc.name} tomorrow at ${formatSlot12h(openSlot)}. Your calendar invite and 24-hour reminder are all set.`
      );

      const avgLatency = Math.round(
        demoTrace.reduce((acc, item) => acc + item.latencyMs, 0) / demoTrace.length
      );
      await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug,
          channel: "voice_call",
          mode: "guided_demo",
          durationSecs: 26,
          outcome: r3.ok ? "booked" : "inquiry",
          bookingCode: r3.result?.bookingCode ?? null,
          revenueCaptured: r3.result?.price ?? 0,
          avgToolLatencyMs: avgLatency,
          transcript: demoTranscript,
          toolTrace: demoTrace,
        }),
      });

      await fetchDashboard(businessSlug, demoDate);
    } finally {
      setIsDemoRunning(false);
    }
  };

  const handleCancelBooking = async (bookingCode: string) => {
    setCancellingCode(bookingCode);
    try {
      await fetch(
        `/api/dashboard?bookingCode=${encodeURIComponent(bookingCode)}&businessSlug=${encodeURIComponent(businessSlug)}`,
        { method: "DELETE" }
      );
      await fetchDashboard(businessSlug, selectedDate);
    } finally {
      setCancellingCode(null);
    }
  };

  // Crisp, 3-word client-friendly quick action chips
  const quickChips = useMemo(() => {
    if (!data) return [];
    const svc = data.services[1] ?? data.services[0];
    const openSlot = data.scheduleSlots.find((s) => s.available)?.time ?? "11:00";
    const takenSlot = data.scheduleSlots.find((s) => !s.available)?.time ?? "14:00";
    return [
      {
        label: "Ask prices & slots",
        message: `Magkano ${svc.name} at ano ang open slots bukas?`,
      },
      {
        label: `Book ${formatSlot12h(openSlot)}`,
        message: `Book ${svc.name} tomorrow at ${formatSlot12h(openSlot)} for Marco Santos (marco@example.com)`,
      },
      {
        label: `Test conflict (${formatSlot12h(takenSlot)})`,
        message: `Try booking ${svc.name} tomorrow at ${formatSlot12h(takenSlot)} for Test Caller (test@example.com)`,
      },
    ];
  }, [data]);

  const webhookCurl = `curl -X POST http://localhost:3001/api/webhooks/inbound \\
  -H "Content-Type: application/json" \\
  -H "x-frontdesk-secret: frontdesk-dev-secret" \\
  -d '{
    "businessSlug": "${businessSlug}",
    "channel": "telegram",
    "customerName": "Jerald Reyes",
    "customerEmail": "jerald@example.com",
    "serviceName": "${data?.services[0]?.name ?? "Teeth Cleaning"}",
    "bookingDate": "${data?.tomorrow ?? "2026-12-13"}",
    "startTime": "16:00"
  }'`;

  if (loading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F7F5] text-sm text-[#5C5C57]">
        Loading FrontDesk...
      </div>
    );
  }

  const bookedCountTodayView = data.scheduleSlots.filter((s) => !s.available).length;
  const openCountTodayView = data.scheduleSlots.length - bookedCountTodayView;
  const cancelledBookings = data.bookings.filter((b) => b.status === "cancelled");

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-[#141413]">
      {/* Minimal Editorial Header */}
      <header className="sticky top-0 z-30 border-b border-[#E5E5E0] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-4 px-5">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#141413] text-white">
                <span className="flex items-end gap-[2px]">
                  <span className="h-1.5 w-[2px] rounded-full bg-white" />
                  <span className="h-3 w-[2px] rounded-full bg-white" />
                  <span className="h-2 w-[2px] rounded-full bg-white" />
                </span>
              </span>
              <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#141413]">
                FrontDesk
              </span>
            </div>

            <span className="text-[#D4D4CC]">/</span>

            <nav
              aria-label="Client workspaces"
              className="flex items-center gap-1 rounded-lg bg-[#F2F2EE] p-0.5"
            >
              {data.businesses.map((biz) => {
                const selected = biz.slug === businessSlug;
                const shortName =
                  biz.slug === "dental-clinic"
                    ? "Apex Dental"
                    : biz.slug === "auto-detailing"
                      ? "LuxeShield Auto"
                      : "Skyline Realty";
                return (
                  <button
                    key={biz.slug}
                    onClick={() => void handleSwitchBusiness(biz.slug)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      selected
                        ? "bg-white text-[#141413] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                        : "text-[#5C5C57] hover:text-[#141413]"
                    }`}
                  >
                    {shortName}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden items-center gap-2 text-xs text-[#5C5C57] sm:flex">
              <span
                className={`h-2 w-2 rounded-full ${
                  data.liveVoiceConfigured ? "bg-emerald-600" : "bg-amber-500"
                }`}
              />
              <span>
                {data.liveVoiceConfigured ? "AI Receptionist Online" : "Interactive Demo Mode"}
              </span>
            </div>

            <button
              onClick={() => setShowWebhookModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E2DC] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] hover:bg-[#F7F7F5]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#5C5C57]" />
              Integrations
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1360px] space-y-4 px-5 py-5">
        {/* Clean Dismissible 3-Step Viewer Orientation Strip */}
        {showGuide && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E5E0] bg-white px-4 py-2.5 text-xs text-[#5C5C57]">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
              <span className="font-semibold text-[#141413]">How it works:</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#141413] text-[10px] font-semibold text-white">
                  1
                </span>
                Talk live or click <strong className="text-[#141413]">Watch Demo</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#141413] text-[10px] font-semibold text-white">
                  2
                </span>
                AI checks open slots &amp; blocks double-bookings
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#141413] text-[10px] font-semibold text-white">
                  3
                </span>
                Schedule updates live + triggers Calendar &amp; 24h reminders
              </span>
            </div>
            <button
              onClick={() => setShowGuide(false)}
              aria-label="Dismiss guide"
              className="rounded-md p-1 text-[#8C8C85] hover:bg-[#F2F2EE] hover:text-[#141413]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Business Overview + Single-Row Metrics Ledger */}
        <section className="overflow-hidden rounded-xl border border-[#E5E5E0] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          <div className="flex flex-col justify-between gap-3 border-b border-[#EFEFEA] px-5 py-3.5 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-[-0.02em] text-[#141413]">
                  {data.activeBusiness.name}
                </h1>
                <span className="rounded-md bg-[#F2F2EE] px-2 py-0.5 text-[11px] font-medium text-[#5C5C57]">
                  {data.activeBusiness.industry}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#5C5C57]">
                {data.activeBusiness.location} · {data.activeBusiness.hoursLabel}
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs text-[#5C5C57]">
              <Calendar className="h-3.5 w-3.5 text-[#8C8C85]" />
              <span>Manila (UTC+8)</span>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-y divide-[#EFEFEA] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-5 py-3">
              <p className="text-[11px] font-medium text-[#8C8C85]">Confirmed bookings</p>
              <p className="mt-0.5 text-xl font-semibold tracking-tight text-[#141413] tabular-nums">
                {data.metrics.confirmedBookings}
              </p>
            </div>
            <div className="px-5 py-3">
              <p className="text-[11px] font-medium text-[#8C8C85]">Revenue captured</p>
              <p className="mt-0.5 text-xl font-semibold tracking-tight text-[#141413] tabular-nums">
                {data.metrics.revenueSecured > 0
                  ? formatMoney(data.metrics.revenueSecured, data.activeBusiness.currencySymbol)
                  : "Qualified tours"}
              </p>
            </div>
            <div className="px-5 py-3">
              <p className="text-[11px] font-medium text-[#8C8C85]">Calls handled</p>
              <p className="mt-0.5 text-xl font-semibold tracking-tight text-[#141413] tabular-nums">
                {data.metrics.callsHandled}
              </p>
            </div>
            <div className="px-5 py-3">
              <p className="text-[11px] font-medium text-[#8C8C85]">Connected channels</p>
              <p className="mt-1 text-sm font-semibold text-[#141413]">
                Voice · Telegram · Web
              </p>
            </div>
          </div>
        </section>

        {/* Balanced 2-Column Workspace */}
        <section className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
          {/* LEFT: Receptionist Voice & Chat Desk (5 cols) */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-[#E5E5E0] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)] lg:col-span-5">
            <div className="space-y-3 border-b border-[#EFEFEA] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#141413]">
                  AI Receptionist
                </span>
                {isCallActive ? (
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-teal-700 tabular-nums">
                    <span className="h-1.5 w-1.5 rounded-full bg-teal-600 animate-pulse" />
                    {formatTimer(voice.durationSecs)}
                  </span>
                ) : (
                  <span className="text-[11px] text-[#8C8C85]">English &amp; Taglish</span>
                )}
              </div>

              <VoiceOrb
                status={voice.status}
                isDemoRunning={isDemoRunning}
                isMuted={voice.isMuted}
                micLevel={voice.micLevel}
                aiLevel={voice.aiLevel}
                receptionistName={data.activeBusiness.receptionistName}
              />

              <div className="flex items-center gap-2">
                {!isCallActive ? (
                  <button
                    onClick={() => void voice.startCall()}
                    disabled={isDemoRunning}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#141413] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#2A2A28] disabled:opacity-45"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Start Voice Call
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => void voice.stopCall(true)}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      <PhoneOff className="h-3.5 w-3.5" />
                      End Call
                    </button>
                    <button
                      onClick={voice.toggleMute}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-medium ${
                        voice.isMuted
                          ? "border-amber-300 bg-amber-50 text-amber-800"
                          : "border-[#DFDFD8] bg-white text-[#141413] hover:bg-[#F7F7F5]"
                      }`}
                    >
                      {voice.isMuted ? (
                        <>
                          <MicOff className="h-3.5 w-3.5" /> Muted
                        </>
                      ) : (
                        <>
                          <Mic className="h-3.5 w-3.5" /> Mute
                        </>
                      )}
                    </button>
                  </>
                )}

                <button
                  onClick={() => void runGuidedDemo()}
                  disabled={isDemoRunning || isCallActive}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DFDFD8] bg-white px-3.5 py-2.5 text-xs font-medium text-[#141413] hover:bg-[#F7F7F5] disabled:opacity-45"
                >
                  <Play className="h-3 w-3 text-[#5C5C57]" />
                  {isDemoRunning ? "Running..." : "Watch Demo"}
                </button>
              </div>

              {voice.errorMessage && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
                  <p className="font-medium">{voice.errorMessage}</p>
                  <p className="mt-0.5 text-[11px] text-amber-800/80">
                    Click <strong>Watch Demo</strong> or type a message below to test live booking.
                  </p>
                </div>
              )}
            </div>

            {/* Conversation Transcript */}
            <div className="flex flex-1 flex-col p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#8C8C85]">
                  Live conversation
                </span>
                {voice.transcript.length > 0 && (
                  <button
                    onClick={() => voice.setTranscript([])}
                    className="text-[11px] text-[#8C8C85] hover:text-[#141413]"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="h-[296px] flex-1 space-y-2.5 overflow-y-auto rounded-lg border border-[#EFEFEA] bg-[#FAF9F6] p-3">
                {voice.transcript.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                    <p className="text-xs font-medium text-[#5C5C57]">
                      Ready when you are
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8C8C85]">
                      Click <strong>Start Voice Call</strong> to talk to{" "}
                      {data.activeBusiness.receptionistName} with your mic, click{" "}
                      <strong>Watch Demo</strong> for a 1-click walkthrough, or pick a quick test
                      below.
                    </p>
                  </div>
                ) : (
                  voice.transcript.map((entry, idx) => {
                    if (entry.role === "system") {
                      return (
                        <div key={idx} className="flex justify-center py-0.5">
                          <span className="rounded-md border border-[#E5E5E0] bg-white px-2.5 py-1 text-[11px] text-[#5C5C57]">
                            {entry.text}
                          </span>
                        </div>
                      );
                    }

                    const isCaller = entry.role === "caller";
                    return (
                      <div
                        key={idx}
                        className={`flex flex-col gap-1 ${isCaller ? "items-end" : "items-start"}`}
                      >
                        <div
                          className={`max-w-[86%] whitespace-pre-line rounded-xl px-3.5 py-2 text-[13px] leading-relaxed ${
                            isCaller
                              ? "rounded-br-sm bg-[#141413] text-white"
                              : "rounded-bl-sm border border-[#E5E5E0] bg-white text-[#141413]"
                          }`}
                        >
                          {entry.text}
                        </div>
                        <span className="px-1 font-mono text-[10px] text-[#8C8C85] tabular-nums">
                          {isCaller ? "Caller" : data.activeBusiness.receptionistName} · {entry.ts}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={transcriptEndRef} />
              </div>

              {/* Crisp 3-word Quick Test Chips */}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {quickChips.map((chip, idx) => (
                  <button
                    key={idx}
                    onClick={() => void handleSendText(chip.message)}
                    disabled={sendingText || isDemoRunning}
                    className="rounded-md border border-[#E5E5E0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#5C5C57] hover:border-[#C9C9C0] hover:text-[#141413] disabled:opacity-45"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {/* Minimal Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendText();
                }}
                className="mt-2.5 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder={
                    isCallActive
                      ? "Type a note into the live call..."
                      : `Type to ${data.activeBusiness.receptionistName} (English or Taglish)...`
                  }
                  className="flex-1 rounded-lg border border-[#DFDFD8] bg-white px-3 py-2 text-xs text-[#141413] placeholder:text-[#8C8C85] focus:border-[#141413] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sendingText || !textInput.trim()}
                  aria-label="Send message"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#141413] text-white hover:bg-[#2A2A28] disabled:opacity-35"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          </div>

          {/* RIGHT: Live Schedule, Rates, Automation & History (7 cols) */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-[#E5E5E0] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)] lg:col-span-7">
            {/* Underline Tabs + Date Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEFEA] px-5 pt-3">
              <div className="flex items-center gap-5">
                {[
                  { id: "schedule" as const, label: "Schedule" },
                  {
                    id: "cancelled" as const,
                    label: "Cancelled",
                    count: cancelledBookings.length,
                  },
                  { id: "rates" as const, label: "Services & Rates" },
                  {
                    id: "automation" as const,
                    label: "Live Automation",
                    count: toolTraces.length,
                  },
                  {
                    id: "history" as const,
                    label: "Call History",
                    count: data.sessions.length,
                  },
                ].map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative pb-3 text-xs font-medium transition-colors ${
                        active ? "text-[#141413]" : "text-[#8C8C85] hover:text-[#141413]"
                      }`}
                    >
                      <span>{tab.label}</span>
                      {typeof tab.count === "number" && tab.count > 0 && (
                        <span className="ml-1.5 rounded-full bg-[#F2F2EE] px-1.5 py-0.5 font-mono text-[10px] text-[#5C5C57] tabular-nums">
                          {tab.count}
                        </span>
                      )}
                      {active && (
                        <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#141413]" />
                      )}
                    </button>
                  );
                })}
              </div>

              {activeTab === "schedule" && (
                <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center rounded-lg bg-[#F2F2EE] p-0.5">
                    <button
                      onClick={() => setSelectedDate(data.today)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                        selectedDate === data.today
                          ? "bg-white text-[#141413] shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
                          : "text-[#5C5C57] hover:text-[#141413]"
                      }`}
                    >
                      Today
                    </button>
                    <button
                      onClick={() => setSelectedDate(data.tomorrow)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                        selectedDate === data.tomorrow
                          ? "bg-white text-[#141413] shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
                          : "text-[#5C5C57] hover:text-[#141413]"
                      }`}
                    >
                      Tomorrow
                    </button>
                  </div>

                  <div className="flex items-center rounded-lg border border-[#E5E5E0] bg-white">
                    <button
                      onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
                      aria-label="Previous day"
                      className="px-1.5 py-1 text-[#5C5C57] hover:bg-[#F7F7F5] hover:text-[#141413]"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => {
                        if (e.target.value) setSelectedDate(e.target.value);
                      }}
                      aria-label="Select schedule date"
                      className="border-x border-[#EFEFEA] bg-transparent px-2 py-1 font-mono text-[11px] text-[#141413] focus:outline-none"
                    />
                    <button
                      onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
                      aria-label="Next day"
                      className="px-1.5 py-1 text-[#5C5C57] hover:bg-[#F7F7F5] hover:text-[#141413]"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <button
                    onClick={() => void fetchDashboard(businessSlug, selectedDate)}
                    aria-label="Refresh schedule"
                    className="rounded-lg border border-[#E5E5E0] bg-white p-1.5 text-[#5C5C57] hover:bg-[#F7F7F5] hover:text-[#141413]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* TAB 1: CLEAN CAL.COM HOURLY SCHEDULE */}
            {activeTab === "schedule" && (
              <div className="flex flex-1 flex-col">
                <div className="flex items-center justify-between border-b border-[#F2F2EE] bg-[#FAF9F6] px-5 py-2 text-[11px] text-[#5C5C57]">
                  <span>
                    Showing{" "}
                    <strong className="font-semibold text-[#141413]">
                      {formatShortDate(selectedDate)}
                    </strong>
                  </span>
                  <span>
                    <strong className="font-semibold text-[#141413]">{bookedCountTodayView}</strong>{" "}
                    booked ·{" "}
                    <strong className="font-semibold text-emerald-700">{openCountTodayView}</strong>{" "}
                    open
                  </span>
                </div>

                <div className="flex-1 divide-y divide-[#F2F2EE]">
                  {data.scheduleSlots.map(({ time, booking }) => {
                    const isFresh = booking && booking.bookingCode === recentBookingCode;

                    return (
                      <div
                        key={time}
                        className={`group flex items-center justify-between gap-4 px-5 py-3.5 transition-colors ${
                          isFresh
                            ? "animate-slot-flash"
                            : booking
                              ? "bg-white hover:bg-[#FAF9F6]"
                              : "bg-[#FCFCFA] hover:bg-[#F7F7F4]"
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-4">
                          <span className="w-[74px] shrink-0 font-mono text-xs font-medium text-[#5C5C57] tabular-nums">
                            {formatSlot12h(time)}
                          </span>

                          {booking ? (
                            <div className="flex min-w-0 flex-1 items-center gap-3 border-l-2 border-teal-700 pl-3.5">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="truncate text-[13px] font-semibold text-[#141413]">
                                    {booking.customerName}
                                  </span>
                                  <span className="rounded bg-[#F2F2EE] px-1.5 py-0.5 text-[10px] font-medium text-[#5C5C57]">
                                    {channelLabel(booking.channel)}
                                  </span>
                                  <span className="font-mono text-[11px] text-[#8C8C85]">
                                    {booking.bookingCode}
                                  </span>
                                </div>
                                <p className="mt-0.5 truncate text-xs text-[#5C5C57]">
                                  {booking.serviceName}
                                </p>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 pl-3.5">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/70" />
                              <span className="text-xs text-[#8C8C85]">Available</span>
                            </div>
                          )}
                        </div>

                        {booking ? (
                          <div className="flex shrink-0 items-center gap-3">
                            <span className="font-mono text-xs font-medium text-[#141413] tabular-nums">
                              {formatMoney(booking.price, data.activeBusiness.currencySymbol)}
                            </span>
                            <button
                              onClick={() => void handleCancelBooking(booking.bookingCode)}
                              disabled={cancellingCode === booking.bookingCode}
                              className="rounded-md border border-transparent px-2 py-1 text-[11px] font-medium text-[#8C8C85] opacity-75 hover:border-red-200 hover:bg-red-50 hover:text-red-700 group-hover:opacity-100 disabled:opacity-35"
                            >
                              {cancellingCode === booking.bookingCode ? "..." : "Cancel"}
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() =>
                              void handleSendText(
                                `Book ${data.services[0]?.name ?? "Consultation"} on ${selectedDate} at ${formatSlot12h(time)} for Guest Caller (guest@example.com)`
                              )
                            }
                            disabled={sendingText || isDemoRunning}
                            className="rounded-md px-2 py-1 text-[11px] font-medium text-[#8C8C85] opacity-0 hover:bg-[#EFEFEA] hover:text-[#141413] group-hover:opacity-100 disabled:opacity-0"
                          >
                            Quick book
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 2: CANCELLED APPOINTMENTS LOG */}
            {activeTab === "cancelled" && (
              <div className="p-5">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-[#141413]">
                      Cancelled Appointments
                    </h2>
                    <p className="text-xs text-[#5C5C57]">
                      Every cancelled slot is released immediately and triggers a cancellation
                      confirmation email via n8n.
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[#8C8C85] tabular-nums">
                    {cancelledBookings.length} total
                  </span>
                </div>

                {cancelledBookings.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#DFDFD8] bg-[#FAF9F6] py-10 text-center text-xs text-[#8C8C85]">
                    No cancelled appointments yet. Cancel any slot from the Schedule or via
                    Telegram to see it tracked here.
                  </p>
                ) : (
                  <div className="divide-y divide-[#F2F2EE] rounded-lg border border-[#E5E5E0]">
                    {cancelledBookings.map((bk) => (
                      <div
                        key={bk.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[#FAF9F6]"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-semibold text-[#141413]">
                              {bk.customerName}
                            </span>
                            <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
                              Cancelled
                            </span>
                            <span className="rounded bg-[#F2F2EE] px-1.5 py-0.5 text-[10px] font-medium text-[#5C5C57]">
                              {channelLabel(bk.channel)}
                            </span>
                            <span className="font-mono text-[11px] text-[#8C8C85]">
                              {bk.bookingCode}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[#5C5C57]">
                            {bk.serviceName} · {formatShortDate(bk.bookingDate)} at{" "}
                            {formatSlot12h(bk.startTime)} · {bk.customerEmail}
                          </p>
                        </div>

                        <span className="shrink-0 font-mono text-xs text-[#8C8C85] line-through tabular-nums">
                          {formatMoney(bk.price, data.activeBusiness.currencySymbol)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: DEDICATED UNCLUTTERED SERVICES & RATES */}
            {activeTab === "rates" && (
              <div className="p-5">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-[#141413]">
                      Official Service Catalog
                    </h2>
                    <p className="text-xs text-[#5C5C57]">
                      {data.activeBusiness.receptionistName} quotes directly from this live rate
                      sheet — never guesses prices.
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-[#F2F2EE] rounded-lg border border-[#E5E5E0]">
                  {data.services.map((svc) => (
                    <div
                      key={svc.id}
                      className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-[#FAF9F6]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium text-[#141413]">{svc.name}</p>
                          <span className="rounded bg-[#F2F2EE] px-1.5 py-0.5 font-mono text-[10px] text-[#5C5C57]">
                            {svc.durationMins} min
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#5C5C57]">{svc.description}</p>
                      </div>
                      <span className="shrink-0 font-mono text-sm font-semibold text-[#141413] tabular-nums">
                        {formatMoney(svc.price, data.activeBusiness.currencySymbol)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 3: PLAIN-ENGLISH AUTOMATION & WEBHOOK LOG */}
            {activeTab === "automation" && (
              <div className="divide-y divide-[#EFEFEA]">
                <div className="p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#141413]">
                      Live AI Actions (This Session)
                    </h2>
                    <span className="text-[11px] text-[#8C8C85]">
                      Click any row for technical JSON
                    </span>
                  </div>

                  {toolTraces.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[#DFDFD8] bg-[#FAF9F6] py-6 text-center text-xs text-[#8C8C85]">
                      Start a call or click <strong>Watch Demo</strong> to watch live database checks
                      and conflict protection happen in real time.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#F2F2EE] rounded-lg border border-[#E5E5E0]">
                      {toolTraces.map((tr) => {
                        const rowId = `tool-${tr.id}`;
                        const open = expandedEventId === rowId;
                        const isConflict =
                          !tr.ok &&
                          Boolean((tr.result as { conflict?: boolean } | undefined)?.conflict);

                        return (
                          <div key={rowId}>
                            <button
                              onClick={() => setExpandedEventId(open ? null : rowId)}
                              className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[#FAF9F6]"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                {open ? (
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8C8C85]" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8C8C85]" />
                                )}
                                <span className="truncate text-xs font-medium text-[#141413]">
                                  {friendlyToolTitle(tr.name, tr.ok, isConflict)}
                                </span>
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                    isConflict
                                      ? "bg-amber-100 text-amber-800"
                                      : tr.ok
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-red-50 text-red-700"
                                  }`}
                                >
                                  {isConflict ? "Conflict Blocked" : tr.ok ? "Success" : "Error"}
                                </span>
                              </div>
                              <span className="shrink-0 font-mono text-[11px] text-[#8C8C85] tabular-nums">
                                {tr.latencyMs}ms
                              </span>
                            </button>
                            {open && (
                              <div className="border-t border-[#F2F2EE] bg-[#FAF9F6] px-4 py-3">
                                <p className="mb-1.5 font-mono text-[10px] text-[#8C8C85]">
                                  Function: {tr.name}() · {tr.ts}
                                </p>
                                <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-[#3F3F3B]">
                                  {JSON.stringify({ args: tr.args, result: tr.result }, null, 2)}
                                </pre>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#141413]">
                      Calendar, Email &amp; n8n Sync History
                    </h2>
                    <button
                      onClick={() => setShowWebhookModal(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5C5C57] hover:text-[#141413]"
                    >
                      Setup Integrations <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="divide-y divide-[#F2F2EE] rounded-lg border border-[#E5E5E0]">
                    {data.automationEvents.map((ev) => {
                      const rowId = `ev-${ev.id}`;
                      const open = expandedEventId === rowId;
                      return (
                        <div key={rowId}>
                          <button
                            onClick={() => setExpandedEventId(open ? null : rowId)}
                            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[#FAF9F6]"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              {open ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8C8C85]" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8C8C85]" />
                              )}
                              <span className="truncate text-xs font-medium text-[#141413]">
                                {friendlyEventTitle(ev.eventType)}
                              </span>
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                  ev.delivered
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-red-50 text-red-700"
                                }`}
                              >
                                {ev.statusCode}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-[11px] text-[#8C8C85] tabular-nums">
                              {ev.latencyMs}ms
                            </span>
                          </button>
                          {open && (
                            <div className="border-t border-[#F2F2EE] bg-[#FAF9F6] px-4 py-3">
                              <p className="mb-2 font-mono text-[10px] text-[#8C8C85]">
                                {ev.direction} → {ev.targetUrl}
                              </p>
                              <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-[#3F3F3B]">
                                {JSON.stringify(ev.payload, null, 2)}
                              </pre>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: CALL HISTORY ARCHIVE */}
            {activeTab === "history" && (
              <div className="p-5">
                {data.sessions.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#DFDFD8] bg-[#FAF9F6] py-10 text-center text-xs text-[#8C8C85]">
                    No saved call sessions yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[#F2F2EE] rounded-lg border border-[#E5E5E0]">
                    {data.sessions.map((session) => {
                      const open = expandedSessionId === session.id;
                      return (
                        <div key={session.id}>
                          <button
                            onClick={() => setExpandedSessionId(open ? null : session.id)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#FAF9F6]"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              {open ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8C8C85]" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8C8C85]" />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-[#141413]">
                                    {session.sessionCode}
                                  </span>
                                  <span className="rounded bg-[#F2F2EE] px-1.5 py-0.5 text-[10px] font-medium text-[#5C5C57]">
                                    {session.mode === "live_voice"
                                      ? "Voice Call"
                                      : session.mode === "guided_demo"
                                        ? "Guided Demo"
                                        : "Text Chat"}
                                  </span>
                                  {session.bookingCode && (
                                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700">
                                      {session.bookingCode}
                                    </span>
                                  )}
                                </div>
                                {session.transcript[0] && (
                                  <p className="mt-0.5 truncate text-xs text-[#5C5C57]">
                                    &ldquo;{session.transcript[0].text}&rdquo;
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-4 font-mono text-xs text-[#5C5C57] tabular-nums">
                              <span>{session.durationSecs}s</span>
                              {session.revenueCaptured > 0 && (
                                <span className="font-medium text-[#141413]">
                                  {formatMoney(
                                    session.revenueCaptured,
                                    data.activeBusiness.currencySymbol
                                  )}
                                </span>
                              )}
                            </div>
                          </button>

                          {open && (
                            <div className="space-y-2 border-t border-[#F2F2EE] bg-[#FAF9F6] px-5 py-3.5">
                              {session.transcript.map((line, i) => (
                                <div key={i} className="text-xs leading-relaxed">
                                  <span className="mr-2 font-mono text-[10px] uppercase text-[#8C8C85]">
                                    {line.role}
                                  </span>
                                  <span className="text-[#141413]">{line.text}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Integrations Modal */}
      {showWebhookModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141413]/35 p-4 backdrop-blur-[2px]"
          onClick={() => setShowWebhookModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-[#E5E5E0] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#141413]">
                  Connected Channels &amp; n8n Automation
                </h3>
                <p className="mt-1 text-xs text-[#5C5C57]">
                  Connect Telegram, WhatsApp, or Messenger from n8n into this live schedule via
                  webhook, or set <code className="font-mono">N8N_BOOKING_WEBHOOK_URL</code> to
                  trigger Google Calendar invites and 24-hour reminders on every call.
                </p>
              </div>
              <button
                onClick={() => setShowWebhookModal(false)}
                className="rounded-md p-1 text-[#8C8C85] hover:bg-[#F2F2EE] hover:text-[#141413]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono text-[11px] font-medium text-[#5C5C57]">
                  POST /api/webhooks/inbound
                </span>
                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(webhookCurl);
                    setCopiedWebhook(true);
                    setTimeout(() => setCopiedWebhook(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E5E0] px-2 py-1 text-[11px] font-medium text-[#141413] hover:bg-[#F7F7F5]"
                >
                  {copiedWebhook ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copy cURL
                    </>
                  )}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg border border-[#E5E5E0] bg-[#FAF9F6] p-3 font-mono text-[11px] leading-relaxed text-[#2A2A28]">
                {webhookCurl}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
