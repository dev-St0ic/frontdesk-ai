# FrontDesk AI — Live Voice + Omnichannel AI Receptionist & Booking Command Center

**Live Demo:** https://frontdesk-ai-woad.vercel.app/

> **Real-time bidirectional Voice AI (`Gemini 3.8 Live`) + PostgreSQL Double-Booking Protection + n8n Automation Bridge** — built for service businesses (Clinics, Auto Detailing Studios, Real Estate) that lose 30–60% of leads from missed calls and slow DM replies.

## Key Engineering Highlights

- **Real-Time Bidirectional Voice (`@google/genai` + `gemini-3.8-live`):** Sub-second English & Taglish voice dialogue over WebSockets with custom Web Audio `16kHz PCM` `AudioWorklet` mic capture, `24kHz PCM` speaker queue, and instant barge-in interruption clearing.
- **Zero-Key-Leak Security (Server-Side Ephemeral Tokens):** `POST /api/live/token` mints single-use `v1alpha` ephemeral tokens (`client.authTokens.create`) with strict `liveConnectConstraints` — the Gemini API key is never exposed to the browser.
- **Asynchronous Non-Blocking Function Calling (`Behavior.NON_BLOCKING`):** Live tool execution (`get_services_and_slots`, `create_booking`, `manage_booking`) streams millisecond latency traces onto the Operations Dashboard while the AI receptionist continues speaking.
- **Database-Level Double-Booking Guard:** PostgreSQL partial unique index (`UNIQUE (business_slug, booking_date, start_time) WHERE status = 'confirmed'`) physically prevents concurrent double-bookings across Voice, Telegram, and Web Chat.
- **Omnichannel n8n Automation Bridge:** Dispatches outbound booking/cancellation webhooks (`N8N_BOOKING_WEBHOOK_URL`) to trigger Google Calendar sync, Gmail confirmations, and idempotent 24h Cron reminders, and exposes `POST /api/webhooks/inbound` for syncing Telegram/Messenger/WhatsApp bookings.
- **3-Industry Live Switcher + Zero-Mic Guided Demo:** Switch live between **Dental Clinic**, **Auto Detailing Studio**, and **Real Estate Viewings** — complete with a 1-click Live Call Simulation & Text Agent fallback so anyone can test real PostgreSQL slot flipping & conflict blocking without a mic.

## Quick Start

```powershell
# 1. Configure environment variables
Copy-Item .env.example .env
# Add your GEMINI_API_KEY in .env to enable live Gemini 3.8 Voice

# 2. Install dependencies, push schema & seed 3 industries
npm install
npm run db:push
npm run db:seed

# 3. Start Command Center on http://localhost:3001
npm run dev
```

## Verification

```powershell
npm run typecheck
npm run test
npm run build
```
