import { Behavior, Type, type FunctionDeclaration } from "@google/genai";
import { getManilaDate } from "./booking-engine";

export interface BusinessPromptProfile {
  slug: string;
  name: string;
  industry: string;
  location: string;
  hoursLabel: string;
  currency: string;
  currencySymbol: string;
  receptionistName: string;
  voiceName: string;
  slotTimes: string[];
}

export function buildReceptionistSystemInstruction(business: BusinessPromptProfile): string {
  const today = getManilaDate(0);
  const tomorrow = getManilaDate(1);

  return `You are ${business.receptionistName}, the warm, fast, professional AI Front Desk Receptionist for ${business.name} (${business.industry}).
Location: ${business.location}
Business Hours: ${business.hoursLabel}
Standard Slots: ${business.slotTimes.join(", ")}
Today (Manila UTC+8): ${today.dayName}, ${today.date}
Tomorrow (Manila UTC+8): ${tomorrow.dayName}, ${tomorrow.date}

Strict Operating Rules:
1. Respond naturally in English or Taglish matching the caller's language. Keep spoken replies concise (1 to 3 short sentences) so the conversation feels snappy and human.
2. ALWAYS call get_services_and_slots before quoting prices or confirming open times for any date. Never guess prices or open slots.
3. Before calling create_booking, make sure you have: customer full name, customer email address, service name, date (YYYY-MM-DD), and start time (HH:MM 24h format). If speaking over voice, briefly confirm the email spelling if unclear.
4. STRICT ANTI-HALLUCINATION: NEVER invent a booking code. Only read back the exact bookingCode returned by create_booking.
5. If create_booking returns ok=false with SLOT_ALREADY_TAKEN, apologize warmly and immediately suggest the suggestedOpenSlots returned by the tool.
6. Use manage_booking to look up or cancel an appointment by booking code (e.g. FD-4012) or customer email.`;
}

export function buildLiveToolDeclarations(): FunctionDeclaration[] {
  return [
    {
      name: "get_services_and_slots",
      description:
        "Fetch authoritative service catalog, pricing, durations, already-booked slots, and open time slots for a specific date (YYYY-MM-DD).",
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties: {
          date: {
            type: Type.STRING,
            description: "Target date to check in YYYY-MM-DD format.",
          },
        },
        required: ["date"],
      },
    },
    {
      name: "create_booking",
      description:
        "Create a confirmed appointment in PostgreSQL (with unique active slot double-booking protection) and dispatch downstream n8n Calendar/Gmail/Reminder automation.",
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties: {
          customerName: {
            type: Type.STRING,
            description: "Caller full name.",
          },
          customerEmail: {
            type: Type.STRING,
            description: "Caller email address for confirmation and 24h reminder.",
          },
          customerPhone: {
            type: Type.STRING,
            description: "Optional caller phone number.",
          },
          serviceName: {
            type: Type.STRING,
            description: "Exact service name from the business catalog.",
          },
          bookingDate: {
            type: Type.STRING,
            description: "Appointment date in YYYY-MM-DD format.",
          },
          startTime: {
            type: Type.STRING,
            description: "Start time in 24h HH:MM format, e.g. 14:00.",
          },
          notes: {
            type: Type.STRING,
            description: "Optional notes (e.g. car model, budget, dental concern).",
          },
        },
        required: ["customerName", "customerEmail", "serviceName", "bookingDate", "startTime"],
      },
    },
    {
      name: "manage_booking",
      description:
        "Look up an existing appointment or cancel a confirmed appointment using booking code (e.g. FD-4012) or customer email.",
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            description: "Either 'lookup' or 'cancel'.",
          },
          lookupValue: {
            type: Type.STRING,
            description: "Booking code (FD-XXXX) or customer email address.",
          },
        },
        required: ["action", "lookupValue"],
      },
    },
  ];
}
