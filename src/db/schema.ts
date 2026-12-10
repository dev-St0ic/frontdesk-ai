import { sql } from "drizzle-orm";
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export interface TranscriptEntry {
  role: "caller" | "ai" | "system";
  text: string;
  ts: string;
}

export interface ToolTraceEntry {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  ok: boolean;
  latencyMs: number;
  ts: string;
}

export const businesses = pgTable("businesses", {
  slug: text("slug").primaryKey(),
  name: text("name").notNull(),
  industry: text("industry").notNull(),
  tagline: text("tagline").notNull(),
  location: text("location").notNull(),
  timezone: text("timezone").notNull().default("Asia/Manila"),
  currency: text("currency").notNull().default("PHP"),
  currencySymbol: text("currency_symbol").notNull().default("₱"),
  receptionistName: text("receptionist_name").notNull(),
  voiceName: text("voice_name").notNull().default("Aoede"),
  hoursLabel: text("hours_label").notNull(),
  slotTimes: jsonb("slot_times").$type<string[]>().notNull(),
  greetingScript: text("greeting_script").notNull(),
  samplePrompts: jsonb("sample_prompts").$type<string[]>().notNull(),
});

export const services = pgTable(
  "services",
  {
    id: serial("id").primaryKey(),
    businessSlug: text("business_slug")
      .notNull()
      .references(() => businesses.slug, { onDelete: "cascade" }),
    name: text("name").notNull(),
    durationMins: integer("duration_mins").notNull(),
    price: integer("price").notNull(),
    description: text("description").notNull(),
  },
  (table) => [
    uniqueIndex("idx_business_service_name").on(table.businessSlug, table.name),
  ]
);

export const bookings = pgTable(
  "bookings",
  {
    id: serial("id").primaryKey(),
    bookingCode: text("booking_code").notNull().unique(),
    businessSlug: text("business_slug")
      .notNull()
      .references(() => businesses.slug, { onDelete: "cascade" }),
    customerName: text("customer_name").notNull(),
    customerEmail: text("customer_email").notNull(),
    customerPhone: text("customer_phone").notNull().default(""),
    channel: text("channel").notNull().default("voice_call"),
    serviceName: text("service_name").notNull(),
    price: integer("price").notNull().default(0),
    bookingDate: text("booking_date").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    status: text("status").notNull().default("confirmed"),
    notes: text("notes").notNull().default(""),
    reminderSent: boolean("reminder_sent").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_unique_active_booking_slot")
      .on(table.businessSlug, table.bookingDate, table.startTime)
      .where(sql`${table.status} = 'confirmed'`),
  ]
);

export const callSessions = pgTable("call_sessions", {
  id: serial("id").primaryKey(),
  sessionCode: text("session_code").notNull().unique(),
  businessSlug: text("business_slug")
    .notNull()
    .references(() => businesses.slug, { onDelete: "cascade" }),
  channel: text("channel").notNull().default("voice_call"),
  mode: text("mode").notNull().default("live_voice"),
  durationSecs: integer("duration_secs").notNull().default(0),
  outcome: text("outcome").notNull().default("inquiry"),
  bookingCode: text("booking_code"),
  revenueCaptured: integer("revenue_captured").notNull().default(0),
  avgToolLatencyMs: integer("avg_tool_latency_ms").notNull().default(0),
  transcript: jsonb("transcript").$type<TranscriptEntry[]>().notNull().default([]),
  toolTrace: jsonb("tool_trace").$type<ToolTraceEntry[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const automationEvents = pgTable("automation_events", {
  id: serial("id").primaryKey(),
  businessSlug: text("business_slug")
    .notNull()
    .references(() => businesses.slug, { onDelete: "cascade" }),
  direction: text("direction").notNull().default("outbound_n8n"),
  eventType: text("event_type").notNull(),
  targetUrl: text("target_url").notNull().default(""),
  statusCode: integer("status_code").notNull().default(200),
  delivered: boolean("delivered").notNull().default(true),
  latencyMs: integer("latency_ms").notNull().default(0),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
