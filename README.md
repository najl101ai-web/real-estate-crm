# Real Estate Sales Operations CRM

A full-stack, role-scoped **Real Estate Sales Operations CRM** pairing a **Next.js App Router** operations workspace with **Supabase (PostgreSQL + Auth + RLS + Transactional RPCs)** and **n8n automation workflows** for lead intake, 24-hour deduplication, rule-based qualification & priority scoring, SLA monitoring, Telegram/Gmail alerting, and advisory AI call-note analysis.

![Manager Operations Overview](screenshots/01-manager-dashboard.png)

*Manager Operations Overview (`Asia/Kolkata` IST): displays real-time scoped KPI cards (`Unassigned Leads`, `Pending First Contact`, `Due Follow-ups`, `Scheduled Visits`), separates `Recorded Activity Today` to prevent double counting site visits against interactions, and surfaces availability staleness (`Stale (>4h)`) in the header.*

---

## Business Problem & Solution

Small and mid-sized real estate sales teams often handle incoming property enquiries across disconnected forms, spreadsheets, and chat threads—causing delayed follow-ups, duplicate lead records, untracked site visits, and unclear accountability after lead reassignments.

This system separates deterministic operational control from AI and messaging automation:

- **Deterministic Lead Intake & Deduplication (`n8n`)**: Normalizes incoming phone numbers (`+91` 10-digit Indian mobile & `+E.164`), deduplicates repeat enquiries from the same customer within 24 hours without inflating lead counts, evaluates qualification completeness, and scores priority strictly from purchase timeline rules.
- **Human-Controlled CRM Workspace (`Next.js` + `Supabase`)**: Managers assign/reassign leads explicitly, track team availability, manage INR property inventory, review notification delivery errors, and monitor daily recorded activity—while salespersons work strictly within their assigned scope.
- **Advisory-Only AI Assist (`Gemini via n8n`)**: Extracts requirements, concise summaries, and suggested next actions from synthetic call notes, requiring explicit salesperson review and confirmation before any interaction or follow-up is written to PostgreSQL.
- **Database-Enforced Integrity (`Supabase RLS` + `SECURITY DEFINER` RPCs)**: Every business mutation passes through authenticated, same-origin API routes into row-locked PostgreSQL functions (`FOR UPDATE`) with column-level restrictions protecting private fields such as `telegram_chat_id` and `auth_user_id`.

---

## Key Features & Business Value

| Capability | Implementation Highlights | Operational Value |
| --- | --- | --- |
| **Role-Based Workspaces** | Manager & Salesperson roles enforced via `crm_staff_id()`, `crm_is_manager()`, and `crm_can_access_lead(uuid)` RLS policies | Strict tenant/staff data isolation and safe least-privilege access |
| **Automated Lead Intake** | `POST /api/leads/intake` (Manager only) -> `03_lead_intake.json` | Eliminates duplicate 24h entries while logging `repeat_enquiry` signals |
| **Qualification & Priority Scoring** | Deterministic rules (`high`: 100, `medium`: 60, `low`: 30/10, or manual review) | Transparent SLA prioritization without black-box lead scoring |
| **Atomic Lead Assignment** | `crm_assign_lead` + partial unique index `one_active_assignment_per_lead` | Preserves full assignment history; flags prior-owner visits for manager review instead of silent transfer |
| **Advisory AI Call Analysis** | `POST /api/ai/analyze` -> `05_ai_interaction.json` (`gemini-3.5-flash-lite`) | Accelerates note capture without autonomous status changes or outreach |
| **Site Visits & Follow-Ups** | Custom IST (`Asia/Kolkata`) picker (`IstDateTimePicker.tsx`), Zod + SQL future-date enforcement | Prevents past scheduling across browsers/servers; keeps completed visits and pending follow-ups independent |
| **Customer Activity Timeline** | `CustomerActivityTimeline.tsx` + `src/lib/timeline.ts` | Unifies interactions, AI-assisted notes, repeat enquiries, and site visit lifecycle events newest-first without double counting |
| **Activity & SLA Monitoring** | `04_operations_monitor.json` (Mon–Sat 09:00–17:55 IST) & `06_daily_activity_report.json` (18:05 IST) | Tracks overdue SLAs, availability freshness (`>4h` stale flag), and separated daily work counts |

---

## Technology Stack

- **Frontend & Server Routes**: Next.js 16 (`App Router`), React 19, TypeScript, Tailwind CSS v4, `lucide-react`
- **Database & Auth**: Supabase (`PostgreSQL`, Supabase Auth cookie sessions via `@supabase/ssr`, `@supabase/supabase-js`, Row-Level Security, PL/pgSQL `SECURITY DEFINER` RPCs)
- **Validation & Security**: Zod (`src/lib/validation.ts`), same-origin CSRF validation (`src/lib/security.ts`), allowlisted RPC error mapping
- **Workflow Automation & AI**: n8n (Webhook, Schedule Trigger, Code, Supabase, Telegram, Gmail, HTTP Request) + Google Gemini (`gemini-3.5-flash-lite` via n8n)
- **Testing & Quality**: Vitest, React Testing Library, `jsdom`, ESLint, `tsc --noEmit`

---

## System Architecture

```mermaid
flowchart LR
    User["Staff Browser (Manager / Salesperson)"] -->|"HTTPS + Auth Cookies"| NextApp["Next.js App Router (UI + API Routes)"]
    NextApp -->|"Session Check + Scoped Queries (RLS)"| SupaAuth["Supabase Auth & PostgREST"]
    NextApp -->|"POST /api/rpc/* -> RPCs"| SupaDB["PostgreSQL (SECURITY DEFINER RPCs)"]
    NextApp -->|"POST + x-crm-secret (Manager Intake)"| N8nIntake["n8n: 03_lead_intake.json"]
    NextApp -->|"POST + x-crm-secret (Advisory AI)"| N8nAI["n8n: 05_ai_interaction.json"]
    N8nAI -->|"generateContent"| Gemini["Google Gemini API"]
    N8nIntake -->|"Customer/Lead CRUD + Failures"| SupaDB
    N8nIntake -->|"Alerts"| Channels["Telegram & Gmail"]
    N8nCron["n8n Cron: 04_operations_monitor.json & 06_daily_activity_report.json"] -->|"Read Scoped State + Log Reminders"| SupaDB
    N8nCron -->|"SLA Reminders & Daily Summary"| Channels
```

---

## Workflow Orchestration & Integration Architecture

Four n8n workflow blueprints are included in the repository root (sanitized copies of the live exports with credential bindings, webhook IDs, pinned execution data, instance metadata, personal email addresses, and Telegram chat IDs stripped or replaced by placeholders, and `"active": false` set for safe import):

| File | Workflow Name | Trigger | Purpose & Key Guarantees |
| --- | --- | --- | --- |
| `03_lead_intake.json` | Real Estate CRM – Intelligent Lead Management | Webhook `POST /webhook/real-estate-lead-intake` (`headerAuth`) | Normalizes phone (`+91`/E.164), finds/creates customer, checks 24h duplicates (logs `repeat_enquiry`), scores qualification & priority, notifies Manager via Telegram + Gmail (for `high` priority), logs delivery errors to `notification_failures`. |
| `04_operations_monitor.json` | CRM – Consolidated Operations Monitor | Cron `*/5 9-17 * * 1-6` (instance/workflow TZ `Asia/Kolkata`) | Evaluates active leads outside terminal/`do_not_contact` status for overdue assignment, first contact, follow-ups, and upcoming/overdue site visits; sends batched Telegram reminders only to available staff (`<= 4h` freshness) or Manager fallback; deduplicates via `reminder_logs`. |
| `05_ai_interaction.json` | CRM – AI Interaction Analysis | Webhook `POST /webhook/crm-analyze-interaction` (`headerAuth`, `lastNode` response) | Validates synthetic notes (`1–8000` chars), queries `gemini-3.5-flash-lite` with strict JSON output schema, and returns advisory-only response (`ok: false` fallback on failure). |
| `06_daily_activity_report.json` | CRM – Daily Recorded Activity Report | Cron `5 18 * * 1-6` (instance/workflow TZ `Asia/Kolkata`) | Aggregates daily recorded completed lead interactions, general staff work, site visits, and ongoing tasks per active staff member; reports recorded facts only without inferring absence. |

### Post-Import n8n Credential & Activation Checklist

Because instance credentials, webhook IDs, and private addresses are stripped from the exported JSON files (and all workflows ship with `"active": false`), complete these steps after importing into n8n:

1. **Webhook Header Authentication (`03_lead_intake.json` & `05_ai_interaction.json`)**:
   - Create an n8n **Header Auth** (`httpHeaderAuth`) credential named e.g. `CRM Webhook Auth` with header name `x-crm-secret` and value matching `N8N_WEBHOOK_SECRET`.
   - Attach it to the Webhook trigger node in both `03_lead_intake.json` (`Receive Incoming Lead`) and `05_ai_interaction.json` (`Receive notes`).
2. **Supabase API Credential (`03_lead_intake.json`, `04_operations_monitor.json`, `06_daily_activity_report.json`)**:
   - Create a **Supabase API** (`supabaseApi`) credential pointing to your Supabase Host (`https://<project-ref>.supabase.co`) and server/service API key, and link it to every Supabase node across workflows `03`, `04`, and `06`. *(Live exports use `supabaseApi` rather than `supabaseOAuth2Api`, so no hardcoded `projectRef` parameter exists in nodes.)*
3. **Gemini API Credential (`05_ai_interaction.json`)**:
   - Create an **HTTP Header Auth** (`httpHeaderAuth`) credential containing your Gemini API key (`x-goog-api-key`) and attach it to the `Gemini analysis` HTTP Request node. Confirm the target Gemini model (`gemini-3.5-flash-lite:generateContent` in the live export) is enabled for your key, or update the model path if your account targets another Gemini Flash Lite version.
4. **Telegram & Gmail Credentials (`03`, `04`, `06`)**:
   - Create and attach your **Telegram Bot** (`telegramApi`) and **Gmail OAuth2** (`gmailOAuth2`) credentials.
   - Replace `<MANAGER_NOTIFICATION_EMAIL>` in `03_lead_intake.json` (`Notify Manager - Gmail`), `<TELEGRAM_MANAGER_GROUP_CHAT_ID>` in `03_lead_intake.json` (`Notify Manager - Telegram`), and `<TELEGRAM_MANAGER_CHAT_ID>` in both `04_operations_monitor.json` (`const manager='<TELEGRAM_MANAGER_CHAT_ID>'` inside `Build consolidated reminders`) and `06_daily_activity_report.json` (`Send manager daily report`).
5. **Timezone, Activation & Webhook URLs**:
   - Set `GENERIC_TIMEZONE=Asia/Kolkata` on your n8n server (or set **Workflow Settings → Timezone** to `Asia/Kolkata` on `04` and `06`), since the live exported `settings` use `{ "executionOrder": "v1", "binaryMode": "separate" }` without a per-workflow `timezone` override.
   - Toggle all 4 workflows **Active** in n8n and configure your Next.js environment variables (`N8N_LEAD_INTAKE_URL` and `N8N_AI_ANALYSIS_URL`) with the production HTTPS webhook URLs.
   - *Reproducibility note*: If deploying n8n to a free cloud host that sleeps during idle periods, non-hibernating execution is required so scheduled crons (`04` & `06`) do not skip runs and webhooks do not suffer cold-start timeouts.

---

## Core Business Operations & Rules

### Lead Intake, Deduplication, Qualification & Prioritization
- **Phone Normalization**: Standard 10-digit Indian mobile numbers starting with `6–9` normalize to `+91 <10 digits>`, and international `+E.164` numbers are validated in both `src/lib/validation.ts` and `03_lead_intake.json`.
- **24-Hour Deduplication**: Enquiries with matching customer phone and matching normalized requirements (`property_type`, `preferred_location`, `budget_min`, `budget_max`, `purchase_timeline`, `requirements_notes`) within 24 hours insert a `repeat_enquiry` record in `lead_activities` instead of creating a duplicate lead. Repeat enquiries never satisfy first-contact SLAs.
- **Qualification & Priority**:
  - `qualified` requires `property_type`, `preferred_location`, `purchase_timeline`, and a valid budget (`budget_min` or `budget_max`).
  - Priority scores are mapped deterministically from `purchase_timeline`: `within_1_month` (`high` / `100`), `within_3_months` (`medium` / `60`), `within_6_months` (`low` / `30`), `more_than_6_months` (`low` / `10`), or left unclassified for manual manager review.

### Manager-Controlled Lead Assignment
- `POST /api/rpc/assign` (`crm_assign_lead`) enforces manager-only execution, locks the `leads` row (`FOR UPDATE`), closes any previous open `lead_assignments` row atomically, and optionally creates a new active assignment.
- Existing scheduled or ongoing site visits belonging to a previous salesperson are flagged as **Owner Review Needed** via `isVisitNeedingReview` rather than silently reassigned; non-managers cannot mutate another salesperson's visit.
- Previous owners may finalize (`Complete` / `Cancel`) their own historical ongoing interactions without gaining access to create new interactions or follow-ups on reassigned leads.

### AI-Powered Lead Analysis
- `POST /api/ai/analyze` (`maxDuration = 60`, `AbortSignal.timeout(30000)`) verifies active staff session + lead read access, sends synthetic notes to `05_ai_interaction.json`, and validates the structured JSON output with `aiAnalysisResponseSchema`.
- In `LeadInteractionPanel.tsx`, staff must explicitly click **Copy to Manual Form**, review/adjust notes, pick a future IST follow-up slot if needed, and click **Save Interaction**. If n8n/Gemini is unavailable, the endpoint degrades gracefully (`ok: false, advisory_only: true`) without interrupting manual work.

### Site Visit Scheduling, Follow-Ups & Customer Activity Timeline
- **IST (`Asia/Kolkata`) Enforcement**: `IstDateTimePicker.tsx` and `src/lib/format.ts` interpret dates and 15-minute slots in IST regardless of browser or server timezone, disabling past dates and elapsed slots for today IST and converting selections to UTC ISO (`fromDatetimeLocalISTToUTC`).
- **Server & Database Validation**: Both Zod schemas (`scheduleSiteVisitSchema`, `updateSiteVisitSchema`, `recordInteractionSchema`, `updateOngoingActivitySchema`) and SQL migrations (`08_site_visit_datetime_validation.sql`, `09_followup_datetime_validation.sql`) enforce future timestamps for new schedules/reschedules/pending follow-ups while keeping historical completion, cancellation, and overdue follow-up resolution intact.
- **Do Not Contact & Terminal Statuses**: Setting `do_not_contact = true` or moving a lead to `won`, `lost`, `dormant`, or `closed` blocks new outreach scheduling without altering historical logs.
- **Unified Customer Activity Timeline**: `CustomerActivityTimeline.tsx` merges `lead_activities` and `site_visits` in memory (newest-first using recorded timestamps—never future `scheduled_at` for booking timestamps) while keeping both tables strictly separated in activity metrics to prevent double counting.

---

## Database Structure & Setup

The PostgreSQL schema (documented in `database_schema.csv`) spans 10 tables:

`customers` · `leads` · `salespersons` · `lead_assignments` · `lead_activities` · `staff_activities` · `properties` · `site_visits` · `reminder_logs` · `notification_failures`

### Manual Migration Sequence (Supabase SQL Editor)

Review and execute the SQL files in exact order as the database owner in Supabase:

1. `01_database_migration.sql` — Extends existing CRM tables (`salespersons`, `leads`, `lead_activities`, `notification_failures`), creates `staff_activities`, `properties`, `site_visits`, and adds partial unique/performance indexes.
2. `02_access_and_demo.sql` — Installs RLS helper functions (`crm_staff_id()`, `crm_is_manager()`, `crm_can_access_lead(uuid)`), revokes broad privileges, enables read/self-availability RLS policies across all 10 tables, and seeds demo manager/property records if empty.
3. `07a_business_operations.sql` — Hardens `salespersons` column-level `SELECT` (excluding `telegram_chat_id` and `auth_user_id`) and installs the 12 transactional `SECURITY DEFINER` RPCs.
4. `08_site_visit_datetime_validation.sql` — Enforces server-side future timestamp checks in `crm_schedule_site_visit` and `crm_update_site_visit` without affecting historical completion or cancellation.
5. `09_followup_datetime_validation.sql` — Enforces server-side future timestamp checks when confirming new pending follow-ups in `crm_record_lead_interaction` and `crm_update_own_ongoing_activity` while preserving overdue/historical records.

> After applying migrations, link your Supabase Auth users to rows in `public.salespersons` (`auth_user_id`, `role IN ('manager', 'salesperson')`, `is_active = true`).

---

## Environment Variables

Copy `.env.example` to `.env.local` for local development (`.env*` files are excluded from Git via `.gitignore`). Never commit real secrets or place private tokens into `NEXT_PUBLIC_*` variables.

| Variable | Scope | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public (Client & SSR) | Supabase project URL (`https://<project-ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public (Client & SSR) | Supabase anonymous/publishable key paired with Auth cookies & RLS |
| `N8N_LEAD_INTAKE_URL` | Server-only (`POST /api/leads/intake`) | Live HTTPS n8n webhook URL for `03_lead_intake.json` |
| `N8N_AI_ANALYSIS_URL` | Server-only (`POST /api/ai/analyze`) | Live HTTPS n8n webhook URL for `05_ai_interaction.json` |
| `N8N_WEBHOOK_SECRET` | Server-only (`x-crm-secret` header) | Shared secret validated by n8n `headerAuth` triggers |

---

## Local Installation, Testing & Verification

```bash
# 1. Install dependencies
npm install

# 2. Configure local environment variables
cp .env.example .env.local
# Populate NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
# N8N_LEAD_INTAKE_URL, N8N_AI_ANALYSIS_URL, and N8N_WEBHOOK_SECRET in .env.local

# 3. Run development server
npm run dev

# 4. Run automated test suite (Vitest + React Testing Library + SQL contract tests)
npm test

# 5. Run TypeScript type check, ESLint, and production build
npm run typecheck
npm run lint
npm run build
```

All 11 UI pages (`/`, `/leads`, `/leads/[id]`, `/customers`, `/team`, `/properties`, `/visits`, `/followups`, `/activity`, `/notification-failures`, `/login`) and 11 API Route Handlers (`/api/ai/analyze`, `/api/auth/logout`, `/api/leads/intake`, and `/api/rpc/*`) are verified in `npm run build`. On Vercel Hobby, `maxDuration = 60` is configured on `/api/ai/analyze/route.ts` and `/api/leads/intake/route.ts` (verify project Function Max Duration / Fluid Compute settings match).

---

## Visual Walkthrough

### Manager Workspace

> See the **Manager Operations Overview** featured above ([screenshots/01-manager-dashboard.png](screenshots/01-manager-dashboard.png)) for the manager KPI dashboard, availability header controls, and separated daily activity metrics.

#### Leads Pipeline (`screenshots/02-leads-pipeline.png`)
![Leads Pipeline](screenshots/02-leads-pipeline.png)
*Newest-first pipeline table with multi-criteria search and filters (`Priority`, `Status`, `Owner`, `Location`), INR budget formatting, rule-derived priority scores, qualification badges, `Pending First Contact` flags, and quick manager intake access.*

#### Lead Intake Modal (`screenshots/03-lead-intake.png`)
![Submit New Lead Intake Modal](screenshots/03-lead-intake.png)
*Validated intake form (`full_name`, Indian 10-digit / `+E.164` phone validation, INR budgets, and purchase timeline) dispatched via `POST /api/leads/intake` to the n8n intake webhook without automatic retries.*

#### Lead Detail & Assignment (`screenshots/04-lead-assignment.png`)
![Lead Detail & Assignment](screenshots/04-lead-assignment.png)
*Centralized lead record displaying customer contact details, INR property requirements, qualification/priority status badges, and explicit manager-controlled assignment and pipeline status controls.*

#### AI Interaction Analysis Controls (`screenshots/05-ai-advisory-controls.png`)
![AI Interaction Analysis (Advisory) Controls](screenshots/05-ai-advisory-controls.png)
*Empty-state advisory panel (`Advisory Only • No Auto-Save`) showing the synthetic-notes privacy notice, notes input field, and `Analyze Notes` trigger; ensures human review is required before suggestions can be copied into the manual interaction form (no generated AI result is displayed here).*

#### Manual Interaction & Site Visit Scheduling (`screenshots/06-interaction-and-site-visit.png`)
![Manual Interaction & Site Visit Scheduling](screenshots/06-interaction-and-site-visit.png)
*Side-by-side manual interaction logger and `Schedule New Site Visit` form with available-inventory selection, explicit IST (`Asia/Kolkata`) date and 15-minute time-slot controls, salesperson assignment, and visit notes.*

#### Rule-Based Property Matching (`screenshots/07-property-matching.png`)
![Matching Available Properties](screenshots/07-property-matching.png)
*Deterministic matching of available property listings against customer type, location, and INR budget bounds with transparent active-filter indicators and manual filter-widening checkboxes.*

#### Unified Customer Activity Timeline (`screenshots/08-customer-timeline.png`)
![Customer Activity Timeline](screenshots/08-customer-timeline.png)
*Unified vertical timeline with `All` / `Interactions` / `Site Visits` filters and IST timestamps, clearly distinguishing non-contact `Inbound Repeat Enquiry` intake events from staff contact attempts and site visit milestones.*

#### Notification Failures Audit (`screenshots/09-notification-failures.png`)
![Notification Failures](screenshots/09-notification-failures.png)
*Manager-only read-only table of unresolved Telegram and Gmail delivery failures recorded by n8n workflows, complete with channel badges, error descriptions, IST failure timestamps, and direct `View Lead` links.*

#### Team Operations (`screenshots/10-team-operations.png`)
![Team Operations](screenshots/10-team-operations.png)
*Staff workload and availability tracker displaying current availability status, `>4h` staleness alerts, active lead counts, and IST daily recorded activity while explicitly marking `"No recorded activity"` instead of inferring absence.*

### Salesperson Workspace

#### Salesperson Operations Overview (`screenshots/11-salesperson-dashboard.png`)
![Salesperson Operations Overview](screenshots/11-salesperson-dashboard.png)
*Role-scoped salesperson home view highlighting `My Active Leads`, `Pending First Contact`, `Due Follow-ups`, `Scheduled Visits`, and `Recorded Activity Today` with restricted navigation.*

#### My Assigned Leads (`screenshots/12-salesperson-leads.png`)
![My Assigned Leads](screenshots/12-salesperson-leads.png)
*RLS-filtered lead pipeline restricted to the authenticated salesperson's active assignments, keeping priority scores, qualification badges, INR budgets, and IST timestamps visible without exposing manager-only queues.*

#### Confirmed Follow-ups (`screenshots/13-followup-management.png`)
![Confirmed Follow-ups](screenshots/13-followup-management.png)
*Prioritized follow-up queue showing overdue/pending commitments with IST due timestamps and explicit `Complete` / `Cancel` controls that preserve manual lead status rules.*

### n8n Automation Workflows

#### 03 — Intelligent Lead Management (`screenshots/14-n8n-lead-management.png`)
![n8n Workflow 03 — Lead Intake & Deduplication](screenshots/14-n8n-lead-management.png)
*23-node webhook workflow executing phone normalization, customer resolution, 24-hour duplicate enquiry detection, qualification checks, priority scoring, Telegram/Gmail notifications, and failure logging.*

#### 04 — Consolidated Operations Monitor (`screenshots/15-n8n-operations-monitor.png`)
![n8n Workflow 04 — Operations Monitor](screenshots/15-n8n-operations-monitor.png)
*13-node business-hours cron workflow monitoring unassigned leads, overdue first contacts, follow-ups, and upcoming site visits with availability-aware Telegram routing and `reminder_logs` deduplication.*

#### 05 — AI Interaction Analysis (`screenshots/16-n8n-ai-interaction.png`)
![n8n Workflow 05 — AI Interaction Analysis](screenshots/16-n8n-ai-interaction.png)
*4-node synchronous webhook pipeline (`Receive notes` → `Validate and prepare prompt` → `Gemini analysis` → `Return advisory result`) returning schema-validated JSON with graceful fallback on API errors.*

#### 06 — Daily Recorded Activity Report (`screenshots/17-n8n-daily-report.png`)
![n8n Workflow 06 — Daily Activity Report](screenshots/17-n8n-daily-report.png)
*7-node end-of-day IST schedule trigger summarizing recorded completed lead work, general staff activities, site visits, and ongoing tasks per active salesperson for Telegram delivery.*

---

## Project Limitations & Development Status

- **Portfolio & Pre-Deployment Status**: Built and validated in local development with synthetic test data; automated Vitest tests (10 test files / 58 tests), TypeScript, ESLint, and production Next.js build pass cleanly, while multi-browser live production telemetry and real customer outcomes are not claimed.
- **Workflow Reproducibility Notes**:
  - Exported workflows (`03`–`06`) are sanitized with `"active": false` and placeholders (`<MANAGER_NOTIFICATION_EMAIL>`, `<TELEGRAM_MANAGER_GROUP_CHAT_ID>`, `<TELEGRAM_MANAGER_CHAT_ID>`), and require manual credential re-binding (`supabaseApi`, `httpHeaderAuth`, `telegramApi`, `gmailOAuth2`) after import.
  - Live exports for `04_operations_monitor.json`, `05_ai_interaction.json`, and `06_daily_activity_report.json` rely on the n8n instance timezone (`GENERIC_TIMEZONE=Asia/Kolkata`) rather than a workflow-level `timezone` setting (`04`/`06` code expressions explicitly convert `$now` to `Asia/Kolkata`, while `Schedule Trigger` relies on instance/workflow timezone).
  - `05_ai_interaction.json` targets `gemini-3.5-flash-lite:generateContent` from the live n8n export; adjust the HTTP Request model name if your Gemini API key uses a different model alias.
- **Historical Site Visit Reschedules**: `site_visits` updates `scheduled_at` and `updated_at` in place without a separate reschedule audit table, so the `Customer Activity Timeline` intentionally does not fabricate intermediate reschedule timestamps.
- **Next.js Middleware Notice**: `src/middleware.ts` triggers Next.js 16's `"middleware" file convention is deprecated` build notice; preserved intentionally until scheduled migration to `proxy.ts`.
- **SQL Migration Execution**: Pending manual review/execution of `09_followup_datetime_validation.sql` (and `08_site_visit_datetime_validation.sql` if not yet executed) in the Supabase SQL Editor.

---

## AI-Assisted Implementation Disclosure

Portions of the Next.js frontend UI/UX refinement, TypeScript validation helpers, SQL RPC hardening (`07a`–`09`), and Vitest/React Testing Library regression suites were built and audited with AI coding assistance, with architecture, Supabase RLS/RPC rules, n8n workflow contracts, and verification commands reviewed and validated locally.
