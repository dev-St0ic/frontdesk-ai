import { sql } from "drizzle-orm";
import { db, pool } from "./index";
import {
  automationEvents,
  bookings,
  businesses,
  callSessions,
  services,
} from "./schema";

function getManilaDateOffset(daysOffset: number): string {
  const nowManila = new Date(Date.now() + 8 * 60 * 60 * 1000);
  nowManila.setUTCDate(nowManila.getUTCDate() + daysOffset);
  return nowManila.toISOString().slice(0, 10);
}

async function seed() {
  try {
    process.loadEnvFile(".env");
  } catch {
    // ignore
  }

  const today = getManilaDateOffset(0);
  const tomorrow = getManilaDateOffset(1);

  console.log(`Seeding FrontDesk AI (today=${today}, tomorrow=${tomorrow})...`);

  const businessSeed = [
    {
      slug: "dental-clinic",
      name: "Apex Wellness & Dental Clinic",
      industry: "Healthcare & Dental",
      tagline: "24/7 Bilingual English & Taglish Patient Concierge",
      location: "4F Bonifacio High Street, BGC, Taguig",
      timezone: "Asia/Manila",
      currency: "PHP",
      currencySymbol: "₱",
      receptionistName: "Mia",
      voiceName: "Aoede",
      hoursLabel: "Mon–Sat, 09:00–18:00 (UTC+8)",
      slotTimes: ["09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00", "17:00"],
      greetingScript:
        "Hello! Welcome to Apex Wellness & Dental Clinic. I'm Mia, your AI concierge. Would you like to check our services or book an appointment?",
      samplePrompts: [
        "Magkano teeth whitening at open ba kayo bukas ng 2pm?",
        "Book Teeth Cleaning tomorrow at 11:00 for Marco Santos, marco@example.com",
        "Try booking an already taken slot (tomorrow at 14:00) to test conflict protection",
        "Check booking FD-4012 or cancel it",
      ],
    },
    {
      slug: "auto-detailing",
      name: "LuxeShield Auto Detailing Studio",
      industry: "Automotive & Ceramic PPF",
      tagline: "Instant Bay Scheduling & Ceramic Coating Estimator",
      location: "28 Pasong Tamo Ext., Makati City",
      timezone: "Asia/Manila",
      currency: "PHP",
      currencySymbol: "₱",
      receptionistName: "Leo",
      voiceName: "Puck",
      hoursLabel: "Mon–Sat, 09:00–18:00 (UTC+8)",
      slotTimes: ["09:00", "11:00", "13:00", "15:00", "17:00"],
      greetingScript:
        "Hey there! Welcome to LuxeShield Auto Detailing Studio. I'm Leo — tell me your car model and service, and I'll lock in a bay for you.",
      samplePrompts: [
        "How much is 9H Ceramic Coating and do you have a bay open tomorrow?",
        "Book Full Interior Steam Detail tomorrow at 13:00 for Carlo Lim, carlo@example.com",
        "Look up booking FD-5104",
      ],
    },
    {
      slug: "real-estate",
      name: "Skyline Realty — BGC & Makati",
      industry: "Real Estate & Property Viewings",
      tagline: "24/7 Lead Qualification & Private Viewing Scheduler",
      location: "High Street South Corporate Plaza, BGC",
      timezone: "Asia/Manila",
      currency: "PHP",
      currencySymbol: "₱",
      receptionistName: "Sofia",
      voiceName: "Kore",
      hoursLabel: "Daily, 10:00–18:00 (UTC+8)",
      slotTimes: ["10:00", "11:00", "13:00", "14:00", "15:00", "16:00", "17:00"],
      greetingScript:
        "Good day! This is Sofia from Skyline Realty. Looking to schedule a private condo viewing or investment walkthrough in BGC or Makati?",
      samplePrompts: [
        "What properties are available for private viewing tomorrow afternoon?",
        "Schedule a BGC 2BR Luxury Condo Viewing tomorrow at 15:00 for Anna Cruz, anna@example.com",
        "Check booking FD-6201",
      ],
    },
  ];

  for (const b of businessSeed) {
    await db
      .insert(businesses)
      .values(b)
      .onConflictDoUpdate({
        target: businesses.slug,
        set: {
          name: b.name,
          industry: b.industry,
          tagline: b.tagline,
          location: b.location,
          receptionistName: b.receptionistName,
          voiceName: b.voiceName,
          hoursLabel: b.hoursLabel,
          slotTimes: b.slotTimes,
          greetingScript: b.greetingScript,
          samplePrompts: b.samplePrompts,
        },
      });
  }

  const serviceSeed = [
    // Dental Clinic
    { businessSlug: "dental-clinic", name: "General Consultation", durationMins: 30, price: 800, description: "Comprehensive oral checkup and digital treatment plan" },
    { businessSlug: "dental-clinic", name: "Teeth Cleaning", durationMins: 60, price: 1500, description: "Ultrasonic oral prophylaxis and stain polishing" },
    { businessSlug: "dental-clinic", name: "Teeth Whitening", durationMins: 60, price: 4500, description: "In-clinic LED laser whitening session (up to 4 shades)" },
    { businessSlug: "dental-clinic", name: "Dental Filling", durationMins: 45, price: 1800, description: "Tooth-colored composite restoration" },
    { businessSlug: "dental-clinic", name: "Braces Assessment", durationMins: 45, price: 1000, description: "Orthodontic evaluation and panoramic X-ray review" },
    // Auto Detailing
    { businessSlug: "auto-detailing", name: "Express Wash & Wax", durationMins: 60, price: 1200, description: "pH-neutral foam wash, clay bar decontamination & carnauba wax" },
    { businessSlug: "auto-detailing", name: "Full Interior Steam Detail", durationMins: 120, price: 3800, description: "Deep leather conditioning, antibacterial steam & odor elimination" },
    { businessSlug: "auto-detailing", name: "2-Step Paint Correction", durationMins: 180, price: 9500, description: "Swirl & scratch removal machine polish for mirror gloss" },
    { businessSlug: "auto-detailing", name: "9H Ceramic Coating", durationMins: 240, price: 18500, description: "3-year hydrophobic nano-ceramic paint & glass protection" },
    // Real Estate
    { businessSlug: "real-estate", name: "BGC 2BR Luxury Condo Viewing", durationMins: 60, price: 0, description: "Private guided tour at The Suites & High Street South (120 sqm)" },
    { businessSlug: "real-estate", name: "Makati Penthouse Walkthrough", durationMins: 60, price: 0, description: "Exclusive Ayala Triangle & Rockwell viewing with ROI deck" },
    { businessSlug: "real-estate", name: "Pre-Selling Investment Briefing", durationMins: 45, price: 0, description: "1-on-1 payment terms, yield forecast & developer promos" },
    { businessSlug: "real-estate", name: "Commercial Office Site Tour", durationMins: 60, price: 0, description: "PEZA-accredited BGC/Ortigas office spaces (200–1,000 sqm)" },
  ];

  for (const s of serviceSeed) {
    await db
      .insert(services)
      .values(s)
      .onConflictDoUpdate({
        target: [services.businessSlug, services.name],
        set: {
          durationMins: s.durationMins,
          price: s.price,
          description: s.description,
        },
      });
  }

  const bookingSeed = [
    {
      bookingCode: "FD-4012",
      businessSlug: "dental-clinic",
      customerName: "Camille Mendoza",
      customerEmail: "camille.mendoza@example.com",
      customerPhone: "+63 917 555 0142",
      channel: "voice_call",
      serviceName: "Teeth Whitening",
      price: 4500,
      bookingDate: tomorrow,
      startTime: "14:00",
      endTime: "15:00",
      status: "confirmed",
      notes: "Booked via Gemini 3.8 Live Taglish voice call",
      reminderSent: false,
    },
    {
      bookingCode: "FD-4015",
      businessSlug: "dental-clinic",
      customerName: "Rafael Tan",
      customerEmail: "rafael.tan@example.com",
      customerPhone: "+63 917 555 0188",
      channel: "telegram",
      serviceName: "Teeth Cleaning",
      price: 1500,
      bookingDate: tomorrow,
      startTime: "10:00",
      endTime: "11:00",
      status: "confirmed",
      notes: "Synced from n8n Telegram Voice Note Concierge",
      reminderSent: true,
    },
    {
      bookingCode: "FD-4019",
      businessSlug: "dental-clinic",
      customerName: "Bianca Villanueva",
      customerEmail: "bianca.v@example.com",
      customerPhone: "+63 917 555 0199",
      channel: "web_chat",
      serviceName: "Braces Assessment",
      price: 1000,
      bookingDate: today,
      startTime: "16:00",
      endTime: "17:00",
      status: "confirmed",
      notes: "Requested installment plan details",
      reminderSent: true,
    },
    {
      bookingCode: "FD-5104",
      businessSlug: "auto-detailing",
      customerName: "Miguel Soriano",
      customerEmail: "miguel.s@example.com",
      customerPhone: "+63 918 555 0211",
      channel: "voice_call",
      serviceName: "9H Ceramic Coating",
      price: 18500,
      bookingDate: tomorrow,
      startTime: "09:00",
      endTime: "13:00",
      status: "confirmed",
      notes: "2026 Mazda CX-60 — Soul Red Crystal",
      reminderSent: false,
    },
    {
      bookingCode: "FD-6201",
      businessSlug: "real-estate",
      customerName: "David Alcantara",
      customerEmail: "david.alcantara@example.com",
      customerPhone: "+63 917 555 0305",
      channel: "voice_call",
      serviceName: "BGC 2BR Luxury Condo Viewing",
      price: 0,
      bookingDate: tomorrow,
      startTime: "11:00",
      endTime: "12:00",
      status: "confirmed",
      notes: "Cash buyer — budget PHP 32M–40M, interested in High Street South",
      reminderSent: false,
    },
  ];

  for (const bk of bookingSeed) {
    await db
      .insert(bookings)
      .values(bk)
      .onConflictDoNothing();
  }

  const sessionSeed = [
    {
      sessionCode: "CALL-8821",
      businessSlug: "dental-clinic",
      channel: "voice_call",
      mode: "live_voice",
      durationSecs: 46,
      outcome: "booked",
      bookingCode: "FD-4012",
      revenueCaptured: 4500,
      avgToolLatencyMs: 38,
      transcript: [
        { role: "caller" as const, text: "Hi! Magkano po teeth whitening at open ba kayo bukas ng 2pm?", ts: "14:02:11" },
        { role: "ai" as const, text: "Hello po! Teeth Whitening is ₱4,500 for 60 minutes, and yes, 2:00 PM tomorrow is completely open! Would you like me to reserve it?", ts: "14:02:13" },
        { role: "caller" as const, text: "Yes please, Camille Mendoza, camille.mendoza@example.com.", ts: "14:02:34" },
        { role: "ai" as const, text: "All set, Ms. Camille! You're booked for Teeth Whitening tomorrow at 2:00 PM under code FD-4012. Your Google Calendar invite and 24-hour reminder are queued.", ts: "14:02:38" },
      ],
      toolTrace: [
        {
          id: "tr-1",
          name: "get_services_and_slots",
          args: { date: tomorrow },
          result: { availableCount: 6, price: 4500 },
          ok: true,
          latencyMs: 24,
          ts: "14:02:12",
        },
        {
          id: "tr-2",
          name: "create_booking",
          args: { serviceName: "Teeth Whitening", bookingDate: tomorrow, startTime: "14:00", customerName: "Camille Mendoza" },
          result: { bookingCode: "FD-4012", status: "confirmed" },
          ok: true,
          latencyMs: 52,
          ts: "14:02:36",
        },
      ],
    },
    {
      sessionCode: "CALL-8822",
      businessSlug: "auto-detailing",
      channel: "voice_call",
      mode: "live_voice",
      durationSecs: 54,
      outcome: "booked",
      bookingCode: "FD-5104",
      revenueCaptured: 18500,
      avgToolLatencyMs: 41,
      transcript: [
        { role: "caller" as const, text: "Hey, how much is your 9H Ceramic Coating and can I drop off my CX-60 tomorrow morning?", ts: "15:10:04" },
        { role: "ai" as const, text: "Our 9H Ceramic Coating is ₱18,500 with 3-year hydrophobic protection, and our 9:00 AM detailing bay is open tomorrow. Want me to lock it in?", ts: "15:10:07" },
      ],
      toolTrace: [
        {
          id: "tr-3",
          name: "create_booking",
          args: { serviceName: "9H Ceramic Coating", bookingDate: tomorrow, startTime: "09:00" },
          result: { bookingCode: "FD-5104", status: "confirmed" },
          ok: true,
          latencyMs: 41,
          ts: "15:10:42",
        },
      ],
    },
  ];

  for (const s of sessionSeed) {
    await db.insert(callSessions).values(s).onConflictDoNothing();
  }

  const existingEvents = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(automationEvents);

  if ((existingEvents[0]?.count ?? 0) === 0) {
    await db.insert(automationEvents).values([
      {
        businessSlug: "dental-clinic",
        direction: "outbound_n8n",
        eventType: "booking.confirmed",
        targetUrl: "n8n://04a-calendar-gmail-sync",
        statusCode: 200,
        delivered: true,
        latencyMs: 118,
        payload: {
          bookingCode: "FD-4012",
          service: "Teeth Whitening",
          pricePhp: 4500,
          actions: ["google_calendar.create", "gmail.confirmation", "cron_24h_reminder.queued"],
        },
      },
      {
        businessSlug: "dental-clinic",
        direction: "inbound_channel",
        eventType: "telegram.voice_booking_synced",
        targetUrl: "/api/webhooks/inbound",
        statusCode: 201,
        delivered: true,
        latencyMs: 34,
        payload: {
          bookingCode: "FD-4015",
          channel: "telegram",
          inputType: "voice_note",
          service: "Teeth Cleaning",
        },
      },
    ]);
  }

  console.log("FrontDesk AI seed completed cleanly.");
  await pool.end();
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
