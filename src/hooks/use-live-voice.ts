"use client";

import { GoogleGenAI, type LiveServerMessage, type Session } from "@google/genai";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ToolTraceEntry, TranscriptEntry } from "@/db/schema";
import { MicCapture, PcmSpeaker } from "@/lib/audio-engine";

export type VoiceStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "tool_running"
  | "error";

interface UseLiveVoiceOptions {
  businessSlug: string;
  onToolCompleted: (entry: ToolTraceEntry) => void;
  onBookingMutated: () => void;
}

function nowTime() {
  return new Date().toLocaleTimeString("en-GB", { hour12: false });
}

export function useLiveVoice({
  businessSlug,
  onToolCompleted,
  onBookingMutated,
}: UseLiveVoiceOptions) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [aiLevel, setAiLevel] = useState(0);
  const [durationSecs, setDurationSecs] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);

  const sessionRef = useRef<Session | null>(null);
  const micRef = useRef<MicCapture | null>(null);
  const speakerRef = useRef<PcmSpeaker | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);
  const transcriptRef = useRef<TranscriptEntry[]>([]);
  const toolTraceRef = useRef<ToolTraceEntry[]>([]);
  const bookedRef = useRef<{ code: string; price: number } | null>(null);
  const businessSlugRef = useRef(businessSlug);
  businessSlugRef.current = businessSlug;

  const appendTranscript = useCallback((role: TranscriptEntry["role"], text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      let next: TranscriptEntry[];
      if (last && last.role === role && role !== "system") {
        next = [
          ...prev.slice(0, -1),
          { ...last, text: `${last.text} ${clean}`.replace(/\s+/g, " ").trim() },
        ];
      } else {
        next = [...prev, { role, text: clean, ts: nowTime() }];
      }
      transcriptRef.current = next;
      return next;
    });
  }, []);

  const stopCall = useCallback(
    async (persist = true) => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      try {
        sessionRef.current?.close();
      } catch {
        // ignore
      }
      sessionRef.current = null;

      await micRef.current?.stop();
      micRef.current = null;

      await speakerRef.current?.close();
      speakerRef.current = null;

      setMicLevel(0);
      setAiLevel(0);
      setIsMuted(false);

      const elapsed =
        startedAtRef.current > 0
          ? Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))
          : 0;
      startedAtRef.current = 0;

      if (persist && transcriptRef.current.length > 0) {
        const traces = toolTraceRef.current;
        const avgLatency =
          traces.length > 0
            ? Math.round(traces.reduce((s, t) => s + t.latencyMs, 0) / traces.length)
            : 0;
        void fetch("/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            businessSlug: businessSlugRef.current,
            channel: "voice_call",
            mode: "live_voice",
            durationSecs: elapsed,
            outcome: bookedRef.current ? "booked" : "inquiry",
            bookingCode: bookedRef.current?.code ?? null,
            revenueCaptured: bookedRef.current?.price ?? 0,
            avgToolLatencyMs: avgLatency,
            transcript: transcriptRef.current,
            toolTrace: traces,
          }),
        }).then(() => onBookingMutated());
      }

      setStatus("idle");
    },
    [onBookingMutated]
  );

  const startCall = useCallback(async () => {
    setErrorMessage(null);
    setStatus("connecting");
    setDurationSecs(0);
    setTranscript([]);
    transcriptRef.current = [];
    toolTraceRef.current = [];
    bookedRef.current = null;

    try {
      const tokenRes = await fetch("/api/live/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessSlug: businessSlugRef.current }),
      });

      const tokenJson = await tokenRes.json();
      if (!tokenRes.ok || !tokenJson.ok || !tokenJson.token) {
        setErrorMessage(
          tokenJson.error || "Unable to mint Gemini Live ephemeral token."
        );
        setStatus("error");
        return false;
      }

      const speaker = new PcmSpeaker((lvl) => {
        setAiLevel(lvl);
        if (lvl > 0.04) {
          setStatus((cur) => (cur === "listening" ? "speaking" : cur));
        } else {
          setStatus((cur) => (cur === "speaking" ? "listening" : cur));
        }
      });
      speakerRef.current = speaker;

      const ai = new GoogleGenAI({
        apiKey: tokenJson.token,
        apiVersion: "v1alpha",
      });

      const session = await ai.live.connect({
        model: tokenJson.model,
        config: tokenJson.liveConfig,
        callbacks: {
          onopen: () => {
            startedAtRef.current = Date.now();
            setStatus("listening");
            appendTranscript(
              "system",
              `Connected to ${tokenJson.business.receptionistName} via ${tokenJson.model} (single-use Ephemeral Token).`
            );
            timerRef.current = setInterval(() => {
              if (startedAtRef.current > 0) {
                setDurationSecs(Math.floor((Date.now() - startedAtRef.current) / 1000));
              }
            }, 1000);
          },
          onmessage: async (message: LiveServerMessage) => {
            const content = message.serverContent;

            if (content?.interrupted) {
              speaker.clear();
              setStatus("listening");
            }

            if (content?.modelTurn?.parts) {
              for (const part of content.modelTurn.parts) {
                if (part.inlineData?.data) {
                  speaker.enqueue(part.inlineData.data);
                }
              }
            }

            if (content?.inputTranscription?.text) {
              appendTranscript("caller", content.inputTranscription.text);
            }
            if (content?.outputTranscription?.text) {
              appendTranscript("ai", content.outputTranscription.text);
            }

            if (message.toolCall?.functionCalls?.length) {
              setStatus("tool_running");
              const responses = [];

              for (const call of message.toolCall.functionCalls) {
                const toolName = call.name ?? "get_services_and_slots";
                const args = (call.args ?? {}) as Record<string, unknown>;
                appendTranscript("system", `Executing ${toolName}(${JSON.stringify(args)})`);

                const execRes = await fetch("/api/tools/execute", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    businessSlug: businessSlugRef.current,
                    toolName,
                    args,
                    channel: "voice_call",
                  }),
                });
                const execJson = await execRes.json();

                const traceEntry: ToolTraceEntry = {
                  id: call.id ?? `call-${Date.now()}`,
                  name: toolName,
                  args,
                  result: execJson.result ?? execJson,
                  ok: Boolean(execJson.ok),
                  latencyMs: execJson.latencyMs ?? 0,
                  ts: nowTime(),
                };
                toolTraceRef.current = [...toolTraceRef.current, traceEntry];
                onToolCompleted(traceEntry);

                if (
                  toolName === "create_booking" &&
                  execJson.ok &&
                  execJson.result?.bookingCode
                ) {
                  bookedRef.current = {
                    code: String(execJson.result.bookingCode),
                    price: Number(execJson.result.price ?? 0),
                  };
                  onBookingMutated();
                } else if (toolName === "manage_booking" && execJson.ok) {
                  onBookingMutated();
                }

                responses.push({
                  id: call.id,
                  name: toolName,
                  response: (execJson.result ?? execJson) as Record<string, unknown>,
                });
              }

              session.sendToolResponse({ functionResponses: responses });
              setStatus("listening");
            }
          },
          onerror: (err) => {
            setErrorMessage(err.message || "Live WebSocket connection error.");
            setStatus("error");
          },
          onclose: () => {
            void stopCall(true);
          },
        },
      });

      sessionRef.current = session;

      const mic = new MicCapture();
      micRef.current = mic;
      await mic.start(
        (base64Pcm) => {
          session.sendRealtimeInput({
            audio: { data: base64Pcm, mimeType: "audio/pcm;rate=16000" },
          });
        },
        (rms) => setMicLevel(rms)
      );

      // Greet caller immediately so the receptionist speaks first like a real front desk
      session.sendRealtimeInput({
        text: "A new caller just connected. Greet them warmly in 1 short sentence.",
      });

      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Microphone or connection failed";
      setErrorMessage(msg);
      setStatus("error");
      await stopCall(false);
      return false;
    }
  }, [appendTranscript, onBookingMutated, onToolCompleted, stopCall]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      micRef.current?.setMuted(next);
      if (next) {
        sessionRef.current?.sendRealtimeInput({ audioStreamEnd: true });
      }
      return next;
    });
  }, []);

  const sendLiveText = useCallback(
    (text: string) => {
      if (!sessionRef.current || !text.trim()) return false;
      appendTranscript("caller", text.trim());
      sessionRef.current.sendRealtimeInput({ text: text.trim() });
      return true;
    },
    [appendTranscript]
  );

  useEffect(() => {
    return () => {
      void stopCall(false);
    };
  }, [stopCall]);

  return {
    status,
    errorMessage,
    isMuted,
    micLevel,
    aiLevel,
    durationSecs,
    transcript,
    setTranscript,
    appendTranscript,
    startCall,
    stopCall,
    toggleMute,
    sendLiveText,
    setErrorMessage,
  };
}
