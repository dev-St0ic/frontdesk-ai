"use client";

import type { VoiceStatus } from "@/hooks/use-live-voice";

interface VoiceOrbProps {
  status: VoiceStatus;
  isDemoRunning: boolean;
  isMuted: boolean;
  micLevel: number;
  aiLevel: number;
  receptionistName: string;
}

const METER_PROFILE = [
  0.28, 0.46, 0.68, 0.9, 0.56, 1.0, 0.78, 0.94, 0.62, 0.88, 0.72, 0.96, 0.58, 0.82, 0.64, 0.44,
  0.54, 0.3,
];

/**
 * Precision Studio VU Meter & Receptionist Presence Strip
 * (Clean hardware/telephony aesthetic — zero glowing orb clichés)
 */
export function VoiceOrb({
  status,
  isDemoRunning,
  isMuted,
  micLevel,
  aiLevel,
  receptionistName,
}: VoiceOrbProps) {
  const effectiveStatus = isDemoRunning ? "speaking" : status;
  const isLive =
    effectiveStatus === "listening" ||
    effectiveStatus === "speaking" ||
    effectiveStatus === "tool_running";

  const activeLevel = Math.max(micLevel, aiLevel, isDemoRunning ? 0.55 : 0);

  const statusText = isDemoRunning
    ? "Running guided call simulation"
    : status === "connecting"
      ? "Connecting audio channel..."
      : status === "speaking"
        ? `${receptionistName} is speaking`
        : status === "tool_running"
          ? "Updating live schedule..."
          : status === "listening"
            ? isMuted
              ? "Microphone muted"
              : "Listening — speak in English or Taglish"
            : status === "error"
              ? "Audio standby — text & demo available"
              : "Standing by for incoming call";

  const dotClass =
    effectiveStatus === "speaking"
      ? "bg-teal-600"
      : effectiveStatus === "tool_running"
        ? "bg-amber-600"
        : effectiveStatus === "listening"
          ? isMuted
            ? "bg-stone-400"
            : "bg-emerald-600"
          : status === "connecting"
            ? "bg-amber-500 animate-pulse"
            : "bg-stone-300";

  return (
    <div className="rounded-xl border border-[#E5E5E0] bg-[#FAF9F6] px-4 py-3.5">
      <div className="flex items-center justify-between gap-3">
        {/* Receptionist Identity */}
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#DFDFD8] bg-white text-sm font-semibold text-[#141413] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            {receptionistName.charAt(0)}
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#FAF9F6] ${dotClass}`}
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-[#141413]">
                {receptionistName}
              </span>
              <span className="text-xs text-[#8C8C85]">Front Desk</span>
            </div>
            <p className="text-xs text-[#5C5C57]">{statusText}</p>
          </div>
        </div>

        {/* Precision VU Level Meter */}
        <div
          className="flex h-8 items-center gap-[3px]"
          aria-label="Live audio activity meter"
        >
          {METER_PROFILE.map((weight, idx) => {
            const pct = isLive
              ? Math.max(18, Math.min(100, Math.round((0.22 + activeLevel * 0.78) * weight * 100)))
              : Math.round(weight * 22);
            const barColor =
              effectiveStatus === "speaking"
                ? "bg-teal-700"
                : effectiveStatus === "tool_running"
                  ? "bg-amber-600"
                  : isLive && !isMuted
                    ? "bg-[#141413]"
                    : "bg-[#D8D8D1]";

            return (
              <span
                key={idx}
                style={{ height: `${pct}%` }}
                className={`w-[2.5px] rounded-full transition-all duration-100 ${barColor}`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
