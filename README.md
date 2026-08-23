# Masareef (مصاريف) — Budget Voice

A mobile-first PWA for recording daily expenses using **Egyptian Arabic voice memos**.
Speak an expense ("خمسين جنيه غدا النهاردة"), get it transcribed and parsed by AI
(Whisper + Llama via [Groq](https://groq.com)), review it, and save. Track spending
against a per-month fluctuating income, see category breakdowns, pacing and daily
trends, and sweep leftover allowance into gamified savings goals.

Built with Next.js 16, Tailwind CSS 4, Recharts, and Serwist (PWA).

## Getting started

```bash
npm install
npm run dev      # http://localhost:3000
```

> `dev` and `build` intentionally use the `--webpack` flag — `@serwist/next` does
> not support Turbopack, and the service worker is required for the PWA offline shell.

## Configuration

Each user brings their own API keys — there is no shared server key.

1. Get a free Groq key from <https://console.groq.com/keys> and paste it into
   **Settings → Integrations** (required for voice input and AI extraction).
2. Optionally add a free Gemini key from <https://aistudio.google.com/apikey>
   under **Backup AI Key** — it is used automatically when no Groq key is set.

## Using the app

- **Add**: tap the center **+** FAB, hold the mic and speak in Egyptian Arabic, or
  switch to manual entry. Review the parsed amount/description/category/date and save.
- **Settings**: set a monthly income (salary fluctuates month to month), a budget,
  a Sadqa goal, your Groq key, and create savings goals. Sweep unspent allowance
  into any goal in one tap.
- **History**: filter by category or month, delete transactions.
- **Dashboard**: income / spent / remaining cards, category donut, budget pacing
  vs. ideal line, daily spending bars, and savings goal rings. Confetti fires at
  50%, 75%, and 100% of each goal.

All data is stored in `localStorage` on your device (key: `masareef-store-v1`),
so the app works offline. A Supabase backend can be swapped in later behind the
store API in `src/lib/store.tsx`.

## Categories (strict, per PRD)

Food · Transportation · Lifestyle · Not a necessity · Sadqa · Not Settled

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server (webpack, HMR) |
| `npm run build` | Production build (generates `public/sw.js`) |
| `npm run start` | Serve production build |
| `npm run lint` | ESLint (Next.js + React hooks) |
