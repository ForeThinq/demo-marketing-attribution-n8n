# Marketing Attribution + Lead Engine

> A small business runs ads on three platforms and gets leads from everywhere — and nobody knows which platform the money is working on, or which rep is chasing the newest lead. This demo fixes both: one daily report, and every new lead assigned to a sales rep within minutes.

![n8n](assets/badges/n8n.svg)
![Gemini](assets/badges/gemini.svg)
![Google Sheets](assets/badges/sheets.svg)
![Gmail](assets/badges/gmail.svg)

## What this is

**What it is:** two n8n workflows (plus an error handler) that a small business runs every day — one turns the previous day's ad spend into a plain-English report, the other takes every new lead, checks it is real and new, assigns it to a sales rep by weighted round-robin, and alerts that rep.

**What problem it exists for:** ad money is spread across Google, Meta and LinkedIn with no single view of cost per lead, and new leads sit in an inbox until someone remembers to check. Both cost real money — wasted spend, and leads that go cold.

**What it does, start to finish:** every morning at 08:00 it pulls the previous day's spend, clicks and conversions from three ad platforms, computes totals and cost per lead in code, asks the AI for a short narrative summary (the AI never computes a number), and emails the report to the owner. Separately, every new lead from the form is validated, checked against the Leads sheet for a matching phone or email, assigned to the rep with the lowest assignments-to-weight ratio, given an AI note (intent + quality, validated field by field), logged, and the rep is emailed. Invalid, duplicate and failed leads each get a log row with a reason.

**Who it is for:** a small business owner with 2–3 sales reps who advertises on more than one platform and takes leads by form, phone or WhatsApp — and who wants the attribution view without buying an attribution platform or a CRM.

**What you get:** the two workflows, an error handler, sample data for all three platforms, a sample leads file and reps config, unit tests and a full in-n8n test record. Everything runs on test data; no real credentials are in the repo.

**Status:** built and tested 2026-11-12 (see [Tested on](#tested-on)). Not yet run on a real ad account, a real inbox, or a real WhatsApp number — see [what still needs a live test](#tested-on).

## How it works

```mermaid
flowchart LR
    A["Daily 08:00"] --> B["Fetch Google / Meta / LinkedIn<br/>(stub nodes)"]
    B --> C["Compute Totals<br/>in code"]
    C --> D{"Already sent today?"}
    D -- yes --> E["Log skipped"]
    D -- no --> F["AI summary<br/>validated"]
    F --> G["Send report + log"]
    H["New lead form"] --> I["Validate + normalise"]
    I --> J{"Dedupe on<br/>phone / email"}
    J -- duplicate --> K["Log duplicate"]
    J -- new --> L["Weighted round-robin<br/>assign rep"]
    L --> M["AI note<br/>validated"]
    M --> N["Log lead + alert rep"]
```

### Workflow 1 — Lead Intake + Round-Robin Assignment (`workflow-lead-intake.json`, 26 nodes)
Form Trigger → Validate & Normalize (name + phone or email required; +91 numbers normalised) → Read Existing Leads → Dedupe Check (phone or email match) → Read Reps + Read Assignment Log → Assign Rep (lowest assignments ÷ weight wins; ties go to the first rep in sheet order) → Build AI Prompt (message inside `LEAD_MESSAGE_START` / `END` markers, data-not-commands rule) → AI Classify — Gemini → Parse AI Result (intent, quality and summary validated field by field) → Log - New Lead → Log - Assignment → Alert Assigned Rep (Gmail). A bad AI call or a bad AI result logs the lead as Needs Review and alerts the owner — the lead is never given a made-up category.

### Workflow 2 — Daily Ad Report (`workflow-daily-ad-report.json`, 21 nodes)
Schedule Trigger (daily 08:00 Asia/Kolkata) → three Fetch nodes (Google Ads, Meta Ads, LinkedIn Ads — stubs with fake figures) → Compute Totals (spend, clicks, conversions and cost per lead, all in code) → Check Already Sent (run-twice guard on the Reports sheet) → Build Report Prompt → AI Summary — Gemini → Parse AI Summary (every money figure and every number above 10 must match a computed figure) → Build Report → Send Report (Gmail) → Log - Report Sent. A platform that fails to report is excluded from the totals and named in the report. A failed or invented AI summary is replaced by a plain fallback line — the figures are unaffected.

### Error handler (`workflow-error-handler.json`)
Error Trigger → Failure Alert (Gmail). Linked from both workflows' settings; replace `REPLACE_WITH_ERROR_WORKFLOW_ID` with the imported handler's ID (the sticky note in each workflow says how).

## Real results

Sample day (stub figures): spend **₹2,530.50**, clicks **948**, conversions **45**, cost per lead **₹56.23** — Meta cheapest at ₹39.09, LinkedIn dearest at ₹86.00. With Meta down: spend ₹1,670.50, 23 conversions, cost per lead ₹72.63, Meta named as not reported.

| Test | Result |
| --- | --- |
| Unit tests (`node test_logic.js`) | 32/32 passed |
| In-n8n stub run, lead intake (7 cases) | 7/7 clean, no execution errors |
| In-n8n stub run, daily report (5 cases) | 5/5 clean, no execution errors |

Full record, including the exact log rows and the full R1 report text: [`TEST-RESULTS.md`](TEST-RESULTS.md).

## Sample input and output

Lead in (form): Priya Sharma, +91 98765 43210, priya@example.com, Website, "we need help automating follow-ups for our clinic. What does it cost and when can we start?" → assigned to Ananya Rao, intent `buying`, quality `hot`, rep alerted.

Report out (see `sample-report.md` for the expected figures):

```text
Daily ad report - 2026-11-12

Yesterday you spent ₹2530.50 across 3 platforms for 45 leads at ₹56.23 per lead. Meta Ads was cheapest at ₹39.09 per lead.

Totals: spend ₹2530.50, clicks 948, conversions 45, cost per lead ₹56.23.
```

## Failure handling

- **Invalid lead** (no name, no contact, bad email/phone): logged Invalid with the reason; nothing else runs.
- **Duplicate lead** (same phone or email already in the sheet): logged Duplicate with the key named; the AI and the assignment never run.
- **AI call fails** (placeholder key returns 400): lead → Needs Review, owner alerted, no category invented; report → fallback summary, figures intact, report still sent.
- **AI output fails validation** (intent outside the allowed list, summary inventing ₹9,999): rejected, Needs Review / fallback summary, reason logged.
- **A platform is down**: excluded from totals, named in the report.
- **Second run the same day**: report is not sent twice — the run is logged as skipped.
- **A Sheets log or Gmail alert fails after retries**: the run stops loudly (Stop node + error workflow) instead of dropping the item.

## Setup

Prerequisites: n8n (self-hosted or Cloud), a Google account, a free Gemini API key from Google AI Studio.

1. Create a Google Sheet with tabs `Leads`, `Reps`, `Reports`, `Assignments` (columns are in the sticky note of each workflow). Put your reps in `Reps` — see `reps-config.csv` for the shape.
2. In n8n, import `workflow-error-handler.json` first, then the two main workflows. Copy the error handler's workflow ID into each main workflow's Settings → Error Workflow, replacing `REPLACE_WITH_ERROR_WORKFLOW_ID`.
3. Replace `YOUR_GOOGLE_SHEET_ID` in every Sheets node and `YOUR_EMAIL@example.com` in the Gmail nodes. In both AI nodes, replace `YOUR_GEMINI_API_KEY` in the **x-goog-api-key header** — never in the URL.
4. Publish the form (Form Trigger node) and use its production URL as the lead form. The daily report runs at 08:00 Asia/Kolkata.
5. Check it worked: submit the sample lead from `sample-leads.csv` (Priya Sharma) and look for a row in the Leads sheet with Status `Assigned` and rep Ananya Rao.

To run the tests yourself: `node test_logic.js` (32 assertions) and `python3 run_stub.py` (imports the shipped JSONs as-is into a local n8n and runs 12 stubbed cases).

## Wiring in real data

- **Ad platforms:** each `Fetch — <platform> (stub)` Code node returns fake figures. Replace it with an HTTP Request node to that platform's reporting API (with its own credential) returning the same shape: `{ platform, spend, clicks, conversions, available }`. Keep the `available: false` shape for a platform that fails.
- **WhatsApp rep alert:** replace the `Alert Assigned Rep — Gmail` node with a WhatsApp Cloud API send node (same fields: rep phone instead of rep email). The lead-intake flow is otherwise unchanged.
- **Model:** `gemini-3.1-flash-lite`. If it is unavailable, swap the model name in the AI nodes' URLs — first `gemini-3.5-flash-lite`.

## Tech stack

n8n 2.46.6 · Google Sheets · Gmail · Gemini API (`gemini-3.1-flash-lite`) · Node.js (unit tests)

## Files

| File | What it is |
| --- | --- |
| `PLAN.md` | Problem, scope, design (node lists) |
| `workflow-lead-intake.json` | Lead intake + round-robin assignment (26 nodes) |
| `workflow-daily-ad-report.json` | Daily ad report (21 nodes) |
| `workflow-error-handler.json` | Shared error handler |
| `build_workflows.py` | Generator that builds the three workflow JSONs |
| `test_logic.js` | Unit tests mirroring the workflow logic (32 assertions) |
| `run_stub.py` | In-n8n stub-run driver (12 cases) |
| `TEST-RESULTS.md` | Unit results + the in-n8n stub run record |
| `sample-ad-metrics.csv` | 7 days × 3 platforms of fake ad metrics |
| `sample-leads.csv` | Fake leads, including a duplicate pair, an invalid row and an injection test |
| `reps-config.csv` | 3 fake sales reps with weights |
| `sample-report.md` | Expected report for the stub figures |
| `stub-runs-2026-11-12-lead.log` | Raw log, lead stub run |
| `stub-runs-2026-11-12-report.log` | Raw log, report stub run |
| `assets/badges/` | Self-hosted README badges (n8n, Gemini, Google Sheets, Gmail) |

## Tested on

**2026-11-12, model `gemini-3.1-flash-lite`** (verified against Google's model docs the same day; shutdown scheduled 7 May 2027, replacement `gemini-3.5-flash-lite`).

- **Tested live:** nothing against a real Google Sheet, Gmail account, ad platform or Gemini key.
- **Tested with stubbed nodes in n8n 2.46.6:** the full lead path (happy, invalid, duplicate, AI failure, bad AI output, injection prompt structure, weighted round-robin — 7 cases) and the full report path (happy, one platform down, AI failure, already-sent, bad AI summary — 5 cases). All 12 clean, no execution errors. The AI-failure paths ran against the real Gemini endpoint with the placeholder key and got the expected 400.
- **Still needs a live test:** a real Gemini key and Google Sheet; a real ad-platform API in the three fetch nodes; a real WhatsApp send in place of the Gmail rep alert; the 08:00 schedule firing on its own.

## Known limits

- The three fetch nodes are stubs with fake figures — the report is a demo until real platform APIs are wired in.
- Dedupe reads the whole Leads sheet and matches in code, so it slows down as the sheet grows past a few thousand rows. Split it into a phone lookup and an email lookup if that matters.
- Two leads arriving at the same second can both read the same assignment counts and land on the same rep. The Assignments log shows it.
- Cost per lead is spend ÷ conversions; a platform with zero conversions shows `n/a`.
- The rep alert is email in this demo; WhatsApp sending is the documented swap, not yet wired.
- No BigQuery, Looker Studio or CRM is involved — deliberately. This is the cut-down version.

## Who built it

Built by [Forethinq Labs](https://github.com/ForeThinq) as a demo of the kind of automation we sell to small businesses: lead pipelines and daily reporting that run without a CRM. Questions or a build like this for your business: forethinq@gmail.com.
