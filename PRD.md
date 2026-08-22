# Product Requirements Document (PRD)

**Project Name:** Masareef (مصاريف) / Budget Voice
**Document Version:** 1.1
**Date:** August 19, 2026
**Platform:** Progressive Web App (Mobile-first, Desktop compatible)

## 1. Product Vision & Objective

To build a frictionless, fast, and mobile-responsive personal finance web app that replaces a manual Excel spreadsheet. The core value proposition is the ability to record daily expenses using **Egyptian Arabic voice memos**, parsed automatically into structured data via OpenAI's Whisper model (via a free Groq API key), and synced to the cloud for real-time tracking across all devices. The app will feature gamified savings goals and visual dashboards to encourage healthy financial habits.

## 2. Target Audience

* **Primary User:** Single-user application tailored to personal financial tracking.
* **Language:** UI in English (or Arabic), Voice Input specifically in Egyptian Arabic.

## 3. Tech Stack Requirements (Free Tiers)

| Component | Technology | Rationale |
| --- | --- | --- |
| **Frontend** | React (Next.js) or Vue.js + TailwindCSS | Rapid, mobile-first styling; excellent PWA support. |
| **Backend/DB** | Supabase (PostgreSQL) | Generous free tier for cloud sync, Auth, and database hosting. |
| **Hosting** | Vercel or Netlify | Free, seamless CI/CD integration with GitHub. |
| **Voice / AI** | Groq API (Whisper & Llama-3) | Ultra-fast inference with a generous free tier for STT and NLP. |
| **Charts** | Chart.js or Recharts | Lightweight, open-source libraries for interactive dashboards. |

---

## 4. Core Features & Functional Requirements

### 4.1. Progressive Web App (PWA) Capabilities

* **Installability:** Must include a `manifest.json` for the app icon, short name, and theme colors, prompting the user to "Add to Home Screen".
* **Offline Resilience:** Must utilize a Service Worker to load the app shell instantly on weak connections.

### 4.2. Voice Input & AI Processing Pipeline

1. **Audio Capture:** Use the browser's `MediaRecorder` API triggered by a prominent microphone button.
2. **Transcription:** Send the audio blob to the Groq API (Whisper model) to transcribe the Egyptian Arabic.
3. **Data Extraction:** Send the transcribed text to an LLM via Groq to extract a strict JSON format containing `Amount`, `Description`, and `Category`.
4. **User Confirmation:** Display the extracted data in a modal for user review/editing before saving to the cloud database.

### 4.3. Usage & Spending Dashboards

The dashboard must provide actionable visual insights using charting libraries:

* **Category Breakdown (Donut Chart):** Visualizes spending across categories. Clicking a segment filters recent transactions.
* **Pacing / Burn-down (Line Chart):** Displays the Monthly Budget on Day 1, with a line trending downwards as money is spent, compared against an "Ideal Pacing" line.
* **Daily Spending Trends (Bar Chart):** Highlights total spending per day for the current week to easily spot anomalies.
* **Summary Cards:** Real-time calculation of *Month's Income*, *Total Spent*, and *Remaining Allowance*. Must support **Variable Monthly Income**, meaning the user's salary differs each month and is configured per month rather than a fixed global value.

### 4.4. Interactive Savings Goals

* **Visual Trackers:** Circular progress rings or a "filling jar" UI for specific goals (e.g., "Ace's Monitor").
* **Manual Sweep Button:** A feature to manually sweep unspent "Remaining Allowance" into a selected savings goal at any time.
* **Gamification:** Trigger a confetti animation (`react-confetti`) when a goal reaches 50%, 75%, and 100%.

### 4.5. Categorization Strictness

Categories must strictly map to the user's legacy spreadsheet to maintain historical integrity:

* Food
* Transportation
* Lifestyle
* Not a necessity
* Sadqa
* Not Settled

---

## 5. Database Schema (Supabase PostgreSQL)

### Table: `Transactions`

| Column Name | Data Type | Description |
| --- | --- | --- |
| `id` | UUID | Primary Key |
| `created_at` | Timestamp | Date and time of entry creation |
| `date` | Date | Date the transaction occurred |
| `amount` | Decimal | Expense cost (EGP) |
| `description` | Text | E.g., "Uber to khotowah" |
| `category` | Enum / String | Restricted to the 6 approved categories |
| `month_year` | String | Format: "MM-YYYY" for rapid filtering |

### Table: `Savings_Goals`

| Column Name | Data Type | Description |
| --- | --- | --- |
| `id` | UUID | Primary Key |
| `title` | String | E.g., "Ace's Monitor" |
| `target_amount` | Decimal | Total amount needed |
| `current_amount` | Decimal | Amount saved so far |
| `target_date` | Date | Desired completion date |

### Table: `Monthly_Settings`

| Column Name | Data Type | Description |
| --- | --- | --- |
| `month_year` | String | Primary Key (e.g., "08-2026") |
| `income` | Decimal | Total income for the month |
| `budget` | Decimal | Allocated spending limit |
| `sadqa_goal` | Decimal | Target for charitable giving |

---

## 6. UI/UX & Navigation Flow

* **Bottom Navigation Bar (Mobile View):**
1. **Dashboard:** Charts, summary cards, and savings rings.
2. **Add (+):** Floating Action Button (FAB). Opens the Voice/Manual entry modal.
3. **History (Master Sheet):** Filterable list of all transactions and historical months.
4. **Settings:** Profile management, Groq API key input, and **Monthly Setup** (ability to select a month and input the specific fluctuating salary/income for that month).



---

## 7. Non-Functional Requirements

* **Performance:** App shell must load in < 2 seconds. Voice-to-JSON pipeline must complete in < 4 seconds.
* **Responsiveness:** Grid layout must adapt seamlessly from a 6-inch mobile screen to a desktop monitor.
* **Security:** Enforce Row Level Security (RLS) in Supabase so the user can only read/write their own authenticated data. API keys should be handled securely (e.g., stored locally on the device or via secure backend functions).