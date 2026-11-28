# PLAN — Marketing Attribution + Lead Engine (cut-down demo)

## Problem
A small business runs ads on two or three platforms and gets its leads by phone,
email, form or WhatsApp. Two things go wrong every day: nobody knows which platform
the money is actually working on, and new leads sit unassigned until someone
remembers to check the inbox. The owner wants one daily report (spend, clicks, cost
per lead) and every new lead assigned to a sales rep within minutes, with an alert
to that rep — without buying an attribution platform or a CRM.

## Buyer cases named in the Queue row
- Akshay-named project (top Queued row, P5). No source post is named anywhere
  in this package or the README, per the Queue row's own rule.
- Queue row: "Marketing Attribution + Lead Engine (cut-down demo)", P5, Type
  `n8n/Make workflow`, Status Queued, Updated 2026-11-11.

## Scope
- Daily ad report: stubbed metrics from 3 platforms (Google Ads, Meta Ads,
  LinkedIn Ads), computed in code (spend, clicks, conversions, cost per lead per
  platform and total). The AI writes the narrative summary only — it never computes
  a number.
- Lead intake: form/webhook lead in → validate + normalise → dedupe on phone or
  email (lookup, not a full-sheet scan each time) → weighted round-robin assignment
  to sales reps → AI note (intent + quality, validated field by field) → log to
  Sheets → alert the assigned rep by email (WhatsApp send is the documented swap).
- Failure paths: invalid lead, duplicate lead, one ad platform down, empty data,
  AI call failure, AI output failing validation — every one ends in a log row with
  a reason, never a silent drop. A second run on the same day does not send the
  report twice.
- Test data only. No real credentials anywhere; the Gemini key is a placeholder in
  the `x-goog-api-key` header, never in a URL.
- Reuses Demo 1's hardened parts where they fit: validate-and-normalise, dedupe by
  lookup, needs-review record, stop-on-log-failure.

## Out of scope
- Real ad-platform API connections (the fetch nodes are clearly marked stubs; the
  README says exactly what to swap in).
- Real WhatsApp sending (the alert node is Gmail; WhatsApp Cloud API is the
  documented swap, same as Demo 2).
- BigQuery, Looker Studio, Mekari, WAHA — not used, not even as stubs.
- CRM writes, payment handling, lead scoring beyond the AI note.
- No demo video. Screenshots and test evidence in the README carry the proof.

## Design

### Workflow 1 — `workflow-lead-intake.json` (Lead Intake + Round-Robin Assignment)
Trigger: Form Trigger (name, phone, email, source, message).
Nodes, named by purpose:
1. Sticky — Start Here (setup steps)
2. New Lead — Form Trigger
3. Validate & Normalize (Code) — requires a name and at least one of phone/email;
   normalises phone to digits, lowercases/trims email; lists every invalid reason
4. Valid? (If)
5. Log - Invalid Lead (Sheets) — row with status Invalid + reason
6. Read Existing Leads (Sheets) — lookup of the Leads sheet
7. Dedupe Check (Code) — match on normalised phone OR lowercased email
8. Duplicate? (If)
9. Log - Duplicate Lead (Sheets) — row with status Duplicate + reason
10. Read Rep Assignments (Sheets) — reps sheet: name, email, weight, assigned count
11. Assign Rep (Code) — weighted round-robin: pick the rep with the lowest
    assigned_count / weight; ties go to the first row in sheet order; returns the
    rep and the new count
12. Build AI Prompt (Code) — lead message inside LEAD_MESSAGE_START / END markers,
    data-not-commands rule; asks for JSON {intent, quality, summary}
13. AI Classify — Gemini (HTTP, gemini-3.1-flash-lite, retries 3, error output on)
14. Parse AI Result (Code) — validates intent, quality, summary field by field;
    bad output is never turned into a category — it goes to needs review
15. AI OK? (If)
16. Mark Needs Review - AI Call Failed (Code) — HTTP error output path
17. Needs-Review Record (Code)
18. Log - Needs Review (Sheets)
19. Needs-Review Alert — Gmail
20. Log - New Lead (Sheets) — status Assigned, rep, intent, quality
21. Update Rep Count (Sheets) — writes the rep's new assigned count back
22. Alert Assigned Rep — Gmail — to the rep, lead name + quality + summary
23. Stop - Sheet Log Failed / Stop - Alert Send Failed (Stop nodes on error outputs)

### Workflow 2 — `workflow-daily-ad-report.json` (Daily Ad Report)
Trigger: Schedule Trigger, daily 08:00 Asia/Kolkata.
Nodes, named by purpose:
1. Sticky — Start Here (setup steps)
2. Daily 08:00 — Schedule Trigger
3. Fetch — Google Ads (stub) (Code) — fake metrics row, marked STUB
4. Fetch — Meta Ads (stub) (Code) — chained, appends its row
5. Fetch — LinkedIn Ads (stub) (Code) — chained, appends its row
6. Compute Totals (Code) — totals + per-platform CPL in code; a platform that
   reports available:false is excluded and named; zero conversions → CPL null
7. Read Reports Log (Sheets) — lookup of the Reports sheet
8. Already Sent Today? (If) — run-twice guard
9. Log - Skipped Duplicate Report (Sheets) — row with reason, no second send
10. Build Report Prompt (Code) — computed figures embedded as data; AI writes
    narrative only, must not invent numbers
11. AI Summary — Gemini (HTTP, gemini-3.1-flash-lite, retries 3, error output on)
12. Parse AI Summary (Code) — validates the summary is a non-empty string and
    that every currency figure in it appears in the computed figures; a bad
    summary is replaced by a plain fallback line, never sent as fact
13. AI OK? (If)
14. Mark Summary Failed (Code) — HTTP error output path, fallback summary
15. Build Report (Code) — assembles the report text: header, totals, per-platform
    table, AI narrative or fallback, unavailable-platforms note
16. Send Report — Gmail — to the owner
17. Log - Report Sent (Sheets) — date, totals, status Sent
18. Stop - Sheet Log Failed / Stop - Report Send Failed (Stop nodes on error outputs)

### Workflow 3 — `workflow-error-handler.json`
Error Trigger → Failure Alert — Gmail (retries 3). Linked from both workflows'
settings (placeholder ID, replaced on import — the sticky note says how).

### Files in the package
- `PLAN.md` (this file)
- `workflow-lead-intake.json`, `workflow-daily-ad-report.json`,
  `workflow-error-handler.json`
- `build_workflows.py` — the generator that builds the three JSONs
- `sample-ad-metrics.csv` — 7 days × 3 platforms of fake metrics
- `sample-leads.csv` — fake leads, including a duplicate pair and an invalid row
- `reps-config.csv` — 3 fake sales reps with weights
- `sample-report.md` — the expected report for the sample data
- `test_logic.js` — unit tests mirroring the workflow Code-node logic
- `run_stub.py` — in-n8n stub-run driver (imports the shipped JSONs as-is)
- `TEST-RESULTS.md` — unit results + the in-n8n stub run record
- `README.md` — draft per github_readme_pro
