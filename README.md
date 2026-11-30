# Cue – Voice-First Business Operating System

> Manage your kirana, retail store, or wholesale shop simply by speaking in **Hindi, Hinglish, or English**.

---

## What's Inside Cue (Key Features)

- **Voice-First Operations Console:** Speak naturally in **Hindi, Hinglish, or English** (or type `/` commands) to run daily shop operations with `"Suno Cue"` hands-free mode and instant neural voice replies.
- **Inventory & Variant Control:** Receive stock, record damage or expiry, adjust quantities, track low-stock alerts, and resolve multi-variant SKUs (e.g., *70g vs 250g*, or *₹10 wali Maggi*) without guessing.
- **Sales, Returns & Combined Bills:** Log cash, online (UPI/GPay/PhonePe), split, or *udhaar* sales, handle customer returns, and undo or correct recent transactions by voice.
- **Customer & Supplier Khata:** Track customer credit (*udhaar*) balances, record repayments, and manage wholesale supplier payables separately.
- **Expenses & Real-Time Reports:** Record shop expenses and view live daily/weekly summaries, revenue, profit insights, and 30-day rolling conversation history.
- **Safety Guardrails & Offline Resilience:** AI acts strictly as a read-only JSON intent parser; negative stock is blocked, transactions ≥ ₹5,000 require explicit confirmation, and offline commands queue in browser `IndexedDB` for FIFO sync.

---

## Architecture Highlights

- **Frontend:** Next.js 15 (App Router), React, TypeScript, Tailwind CSS, `MediaRecorder` + Web Audio `AnalyserNode`, `SpeechSynthesis` TTS (with instant voice barge-in), `IndexedDB` FIFO offline queue.
- **Backend:** Python FastAPI, Pydantic v2 (`extra="forbid"`), Supabase JWT verification (JWKS + Auth fallback), `SecurityPolicyEngine`, 30-Day rolling daily memory (`Asia/Kolkata`), `EntityResolver`, and atomic PostgreSQL RPCs.
- **AI & Speech (100% Free Cloud Split, Zero Local PC Load):**
  - **Speech-to-Text:** Groq Free Whisper (`whisper-large-v3-turbo`) primary + modular adapters (`faster_whisper`, `gemini_audio`, `indic_conformer`).
  - **AI Parser:** Google Gemini Free Tier (`gemini-3.5-flash-lite` + resilient fallback) acting strictly as an **untrusted read-only JSON parser** (zero DB/SQL/destructive permissions) + optional `ollama` adapter.
- **Database & Auth:** Supabase Free Tier (PostgreSQL, Row Level Security across 19 tables, Email/Password + Google OAuth, `Free / Growth / Pro` subscription tiers).

---

## Docker Quick Start (No `.env` or Secret Keys Required)

Run the full application with a single command:

```bash
docker compose up --build
```

Then open **http://localhost:3000** (and backend health at **http://localhost:8000/api/v1/health**).

- Works out of the box **without** creating a `.env` file or setting any API/database keys.
- Use **Sign In → 1-Click Evaluator Login** to explore the pre-seeded store with live Supabase, Gemini, and Groq integration.
- Optional: Copy `.env.example` to `.env` and fill in your Supabase, Gemini, and Groq keys before running `docker compose up --build` to connect your own cloud instances.
