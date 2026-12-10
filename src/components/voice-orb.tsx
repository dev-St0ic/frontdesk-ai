"use client";

import { Mic, MicOff, Sparkles, Terminal } from "lucide-react";
import type { VoiceStatus } from "@/hooks/use-live-voice";

interface VoiceOrbProps {
  status: VoiceStatus;
  isDemoRunning: boolean;
  isMuted: boolean;
  micLevel: number;
  aiLevel: number;
  receptionistName: string;
}

export function VoiceOrb({
  status,
  isDemoRunning,
  isMuted,
  micLevel,
  aiLevel,
  receptionistName,
}: VoiceOrbProps) {
  const effectiveStatus = isDemoRunning ? "speaking" : status;
  const activeLevel = Math.max(micLevel, aiLevel, isDemoRunning ? 0.45 : 0);
  const scale = 1 + activeLevel * 0.14;

  const isLive =
    effectiveStatus === "listening" ||
    effectiveStatus === "speaking" ||
    effectiveStatus === "tool_running";

  const ringColor =
    effectiveStatus === "speaking"
      ? "border-emerald-400/50"
      : effectiveStatus === "tool_running"
        ? "border-amber-400/50"
        : effectiveStatus === "listening"
          ? "border-sky-400/50"
          : "border-slate-700/60";

  const coreGradient =
    effectiveStatus === "speaking"
      ? "from-emerald-400 via-teal-500 to-cyan-600 shadow-emerald-500/35"
      : effectiveStatus === "tool_running"
        ? "from-amber-400 via-orange-500 to-rose-500 shadow-amber-500/35"
        : effectiveStatus === "listening"
          ? "from-sky-400 via-cyan-500 to-emerald-500 shadow-sky-500/30"
          : "from-slate-700 via-slate-800 to-slate-900 shadow-slate-950/60";

  const statusLabel =
    isDemoRunning
      ? `${receptionistName} — Running Live Call Simulation...`
      : status === "connecting"
        ? "Minting Ephemeral Token & Connecting..."
        : status === "speaking"
          ? `${receptionistName} is speaking (24kHz PCM)...`
          : status === "tool_running"
            ? "Executing Async PostgreSQL Tool..."
            : status === "listening"
              ? isMuted
                ? "Microphone Muted"
                : "Listening live (English / Taglish)..."
              : status === "error"
                ? "Voice Standby — Use Text or Demo Mode"
                : `${receptionistName} is ready for your call`;

  const bars = [0.45, 0.8, 1, 0.65, 0.9, 0.55, 0.75];

  return (
    <div className="flex flex-col items-center justify-center py-4">
      <div className="relative flex h-32 w-32 items-center justify-center">
        {isLive && (
          <>
            <span
              className={`animate-voice-ring absolute inset-0 rounded-full border-2 ${ringColor}`}
            />
            <span
              className={`animate-voice-ring absolute inset-2 rounded-full border ${ringColor}`}
              style={{ animationDelay: "0.7s" }}
            />
          </>
        )}

        <div
          style={{ transform: `scale(${scale.toFixed(3)})` }}
          className={`relative flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br ${coreGradient} shadow-2xl transition-transform duration-100`}
        >
          <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full bg-slate-950/55 backdrop-blur-md border border-white/10">
            {effectiveStatus === "tool_running" ? (
              <Terminal className="h-7 w-7 text-amber-300 animate-pulse" />
            ) : isLive ? (
              <div className="flex items-end gap-1 h-7">
                {bars.map((mult, idx) => {
                  const h = Math.max(
                    6,
                    Math.round((0.25 + activeLevel * 0.75) * mult * 28)
                  );
                  return (
                    <span
                      key={idx}
                      style={{ height: `${h}px` }}
                      className={`w-1 rounded-full transition-all duration-75 ${
                        effectiveStatus === "speaking"
                          ? "bg-emerald-300"
                          : "bg-sky-300"
                      }`}
                    />
                  );
                })}
              </div>
            ) : isMuted ? (
              <MicOff className="h-7 w-7 text-slate-400" />
            ) : (
              <Sparkles className="h-7 w-7 text-emerald-300" />
            )}
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-300">
        <span
          className={`h-2 w-2 rounded-full ${
            effectiveStatus === "speaking"
              ? "bg-emerald-400 animate-pulse"
              : effectiveStatus === "tool_running"
                ? "bg-amber-400 animate-pulse"
                : effectiveStatus === "listening"
                  ? "bg-sky-400 animate-pulse"
                  : "bg-slate-500"
          }`}
        />
        <span>{statusLabel}</span>
        {isLive && !isDemoRunning && (
          <Mic className="h-3.5 w-3.5 text-slate-400" />
        )}
      </div>
    </div>
  );
}
