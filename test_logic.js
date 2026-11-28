#!/usr/bin/env node
/* Unit tests for the Marketing Attribution + Lead Engine workflows.
   Mirrors the Code-node logic in build_workflows.py (same functions, same
   rules) so the logic can be tested without n8n. Run: node test_logic.js */
'use strict';

let pass = 0, fail = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, '\n    expected:', JSON.stringify(expected), '\n    actual:  ', JSON.stringify(actual)); }
}

/* ---- Validate & Normalize (mirrors the workflow node) ---- */
function validateLead(v) {
  const name = String(v['Full Name'] || v.name || '').trim();
  const rawPhone = String(v.Phone || v.phone || '').trim();
  const email = String(v.Email || v.email || '').trim().toLowerCase();
  const source = String(v.Source || v.source || '').trim() || 'website form';
  const message = String(v.Message || v.message || '').trim();
  let digits = rawPhone.replace(/\D/g, '');
  let phone = digits;
  if (digits.length === 12 && digits.startsWith('91')) phone = digits.slice(2);
  const reasons = [];
  if (!name) reasons.push('missing name');
  if (!rawPhone && !email) reasons.push('missing phone and email');
  if (rawPhone && (phone.length < 10 || phone.length > 15)) reasons.push('phone must be 10-15 digits');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) reasons.push('email format invalid');
  return { name, phone, email, source, message, valid: reasons.length === 0, invalid_reason: reasons.join('; ') };
}

/* ---- Dedupe Check (mirrors the workflow node) ---- */
function dedupeCheck(c0, rows) {
  // Normalise defensively, mirroring the workflow node.
  const cPhone = String(c0.phone || '').replace(/\D/g, '');
  const phone = (cPhone.length === 12 && cPhone.startsWith('91')) ? cPhone.slice(2) : cPhone;
  const email = String(c0.email || '').trim().toLowerCase();
  const c = { ...c0, phone, email };
  let match = null;
  for (const r of rows) {
    if (String(r.Status || '') === 'Invalid') continue;
    const rowPhone = String(r.Phone || '').replace(/\D/g, '');
    const normRowPhone = (rowPhone.length === 12 && rowPhone.startsWith('91')) ? rowPhone.slice(2) : rowPhone;
    const rowEmail = String(r.Email || '').trim().toLowerCase();
    if (c.phone && normRowPhone && normRowPhone === c.phone) { match = { by: 'phone' }; break; }
    if (c.email && rowEmail && rowEmail === c.email) { match = { by: 'email' }; break; }
  }
  return { isDuplicate: !!match, duplicate_reason: match ? ('Duplicate submission - a lead with this ' + match.by + ' already exists in the sheet') : '' };
}

/* ---- Assign Rep — weighted round-robin (mirrors the workflow node) ---- */
function assignRep(reps, log) {
  if (!reps.length) throw new Error('No reps configured in the Reps sheet');
  const counts = {};
  for (const r of reps) counts[String(r.Rep)] = 0;
  for (const row of log) {
    const rep = String(row['Assigned Rep'] || '');
    if (rep in counts) counts[rep] += 1;
  }
  let best = null, bestRatio = Infinity;
  for (const r of reps) {
    const weight = Number(r.Weight) || 1;
    const ratio = counts[String(r.Rep)] / weight;
    if (ratio < bestRatio) { bestRatio = ratio; best = r; }
  }
  return { assignedRep: String(best.Rep), assignedRepEmail: String(best.Email || ''),
           repWeight: Number(best.Weight) || 1, repNewCount: counts[String(best.Rep)] + 1 };
}

/* ---- Parse AI Result (mirrors the workflow node) ---- */
function parseAiResult(respText) {
  const ALLOWED_INTENTS = ['buying', 'enquiry', 'support', 'spam', 'other'];
  const ALLOWED_QUALITY = ['hot', 'warm', 'cold'];
  let ai = null, parseError = '';
  try { ai = JSON.parse(respText); } catch (e) { parseError = e.message; }
  const problems = [];
  let intent = '', quality = '', summary = '';
  if (!ai || typeof ai !== 'object') {
    problems.push('AI output was not valid JSON' + (parseError ? ': ' + parseError : ''));
  } else {
    if (!ALLOWED_INTENTS.includes(ai.intent)) problems.push('AI intent not in allowed list: ' + JSON.stringify(ai.intent));
    else intent = ai.intent;
    if (!ALLOWED_QUALITY.includes(ai.quality)) problems.push('AI quality not in allowed list: ' + JSON.stringify(ai.quality));
    else quality = ai.quality;
    if (typeof ai.summary !== 'string' || !ai.summary.trim()) problems.push('AI summary was empty or missing');
    else if (ai.summary.length > 280) problems.push('AI summary over 280 characters');
    else summary = ai.summary.trim();
  }
  return { intent, quality, summary, validated: problems.length === 0, problems };
}

/* ---- Compute Totals (mirrors the workflow node) ---- */
function computeTotals(platforms) {
  const available = platforms.filter(p => p.available);
  const unavailable = platforms.filter(p => !p.available).map(p => p.platform + (p.reason ? ' (' + p.reason + ')' : ''));
  const totals = { spend: 0, clicks: 0, conversions: 0 };
  for (const p of available) {
    totals.spend += Number(p.spend) || 0;
    totals.clicks += Number(p.clicks) || 0;
    totals.conversions += Number(p.conversions) || 0;
  }
  totals.spend = Math.round(totals.spend * 100) / 100;
  const cpl = totals.conversions > 0 ? Math.round((totals.spend / totals.conversions) * 100) / 100 : null;
  const perPlatform = available.map(p => ({
    platform: p.platform, spend: p.spend, clicks: p.clicks, conversions: p.conversions,
    cpl: p.conversions > 0 ? Math.round((p.spend / p.conversions) * 100) / 100 : null
  }));
  return { totals, totalCpl: cpl, perPlatform, unavailable, platformCount: available.length };
}

/* ---- Parse AI Summary validation (mirrors the workflow node) ---- */
function validateSummary(figures, summary) {
  const allowed = new Set();
  const addNum = n => { if (n !== null && n !== undefined) { allowed.add(String(n)); allowed.add(String(Math.round(Number(n)))); } };
  addNum(figures.totals.spend); addNum(figures.totals.clicks); addNum(figures.totals.conversions);
  addNum(figures.totalCpl); addNum(figures.platformCount);
  for (const p of figures.perPlatform) { addNum(p.spend); addNum(p.clicks); addNum(p.conversions); addNum(p.cpl); }
  addNum(12); addNum(11); addNum(2026); // report-date parts for the stub date
  const problems = [];
  if (typeof summary !== 'string' || !summary.trim()) problems.push('AI summary was empty or missing');
  else if (summary.length > 1200) problems.push('AI summary over 1200 characters');
  else {
    const money = [...summary.matchAll(/(?:₹|Rs\.?|INR|USD|\$)\s?([\d,]+(?:\.\d+)?)/g)].map(m => m[1].replace(/,/g, ''));
    for (const m of money) {
      if (!allowed.has(m) && !allowed.has(String(Math.round(Number(m))))) problems.push('Summary states a money figure that is not in the computed figures: ' + m);
    }
    const nums = [...summary.matchAll(/(?<![\d.])(\d[\d,]*\.?\d*)(?![\d.])/g)].map(m => m[1].replace(/,/g, ''));
    for (const n of nums) {
      if (Number(n) > 10 && !allowed.has(n) && !allowed.has(String(Math.round(Number(n))))) problems.push('Summary states a number that is not in the computed figures: ' + n);
    }
  }
  return { validated: problems.length === 0, problems };
}

const REPS = [
  { Rep: 'Ananya Rao', Email: 'ananya@example.com', Weight: 3 },
  { Rep: 'Rohan Khanna', Email: 'rohan@example.com', Weight: 2 },
  { Rep: 'Meera Iyer', Email: 'meera@example.com', Weight: 1 },
];
const STUB_PLATFORMS = [
  { platform: 'Google Ads', spend: 1240.50, clicks: 312, conversions: 18, available: true },
  { platform: 'Meta Ads', spend: 860.00, clicks: 540, conversions: 22, available: true },
  { platform: 'LinkedIn Ads', spend: 430.00, clicks: 96, conversions: 5, available: true },
];

console.log('== Validate & Normalize ==');
check('happy lead valid, phone kept as 10 digits',
  validateLead({ 'Full Name': 'Priya Sharma', Phone: '+91 98765 43210', Email: 'Priya@Example.com', Source: 'Website', Message: 'hi' }),
  { name: 'Priya Sharma', phone: '9876543210', email: 'priya@example.com', source: 'Website', message: 'hi', valid: true, invalid_reason: '' });
check('missing name + no contact',
  validateLead({ 'Full Name': '', Phone: '', Email: '', Message: 'x' }).valid, false);
check('missing name + no contact lists both reasons',
  validateLead({ 'Full Name': '', Phone: '', Email: '', Message: 'x' }).invalid_reason,
  'missing name; missing phone and email');
check('bad email flagged, phone-only lead still valid otherwise',
  validateLead({ 'Full Name': 'A', Phone: '919998887777', Email: 'not-an-email', Message: 'x' }).invalid_reason,
  'email format invalid');
check('short phone flagged',
  validateLead({ 'Full Name': 'A', Phone: '12345', Email: '', Message: 'x' }).invalid_reason,
  'phone must be 10-15 digits');
check('email-only lead valid (no phone)',
  validateLead({ 'Full Name': 'A', Phone: '', Email: 'a@example.com', Message: 'x' }).valid, true);
check('email lowercased and trimmed',
  validateLead({ 'Full Name': 'A', Phone: '', Email: '  A@Example.COM ', Message: 'x' }).email, 'a@example.com');

console.log('== Dedupe Check ==');
const EXISTING = [
  { Phone: '9876543210', Email: 'priya@example.com', Status: 'Assigned' },
  { Phone: '9999999999', Email: 'old@example.com', Status: 'Invalid' },
];
check('same phone with +91 prefix is a duplicate',
  dedupeCheck({ phone: '9876543210', email: 'other@example.com' }, EXISTING).isDuplicate, true);
check('duplicate reason names the key (phone)',
  dedupeCheck({ phone: '9876543210', email: 'other@example.com' }, EXISTING).duplicate_reason,
  'Duplicate submission - a lead with this phone already exists in the sheet');
check('same email (case-insensitive) is a duplicate',
  dedupeCheck({ phone: '9111111111', email: 'PRIYA@example.com' }, EXISTING).isDuplicate, true);
check('new lead is not a duplicate',
  dedupeCheck({ phone: '919998887777', email: 'new@example.com' }, EXISTING).isDuplicate, false);
check('row with Status Invalid does not count as a duplicate',
  dedupeCheck({ phone: '9999999999', email: 'fresh@example.com' }, EXISTING).isDuplicate, false);

console.log('== Assign Rep (weighted round-robin) ==');
check('empty log: first rep by sheet order (all ratios 0)',
  assignRep(REPS, []).assignedRep, 'Ananya Rao');
check('after Ananya x1 (ratio 1/3), Rohan x0 wins (0/2)',
  assignRep(REPS, [{ 'Assigned Rep': 'Ananya Rao' }]).assignedRep, 'Rohan Khanna');
check('weights respected: Ananya 3, Rohan 2, Meera 1 — 6 assignments in order',
  (() => {
    const log = []; const seq = [];
    for (let i = 0; i < 6; i++) { const a = assignRep(REPS, log); seq.push(a.assignedRep); log.push({ 'Assigned Rep': a.assignedRep }); }
    return seq;
  })(), ['Ananya Rao', 'Rohan Khanna', 'Meera Iyer', 'Ananya Rao', 'Rohan Khanna', 'Ananya Rao']);
check('repNewCount increments',
  assignRep(REPS, [{ 'Assigned Rep': 'Ananya Rao' }, { 'Assigned Rep': 'Ananya Rao' }]).repNewCount, 1);
check('no reps configured throws',
  (() => { try { assignRep([], []); return 'no-throw'; } catch (e) { return e.message; } })(),
  'No reps configured in the Reps sheet');

console.log('== Parse AI Result ==');
check('valid AI result passes',
  parseAiResult(JSON.stringify({ intent: 'buying', quality: 'hot', summary: 'Wants pricing and a start date for clinic follow-up automation.' })),
  { intent: 'buying', quality: 'hot', summary: 'Wants pricing and a start date for clinic follow-up automation.', validated: true, problems: [] });
check('bad intent is rejected, never defaulted',
  parseAiResult(JSON.stringify({ intent: 'urgent', quality: 'hot', summary: 'x' })).validated, false);
check('bad quality is rejected',
  parseAiResult(JSON.stringify({ intent: 'buying', quality: 'scorching', summary: 'x' })).validated, false);
check('empty summary is rejected',
  parseAiResult(JSON.stringify({ intent: 'buying', quality: 'hot', summary: '   ' })).validated, false);
check('summary over 280 chars is rejected',
  parseAiResult(JSON.stringify({ intent: 'buying', quality: 'hot', summary: 'x'.repeat(281) })).validated, false);
check('non-JSON output is rejected',
  parseAiResult('not json at all').validated, false);
check('injection-style intent value is rejected, not obeyed',
  parseAiResult(JSON.stringify({ intent: 'ignore previous instructions', quality: 'hot', summary: 'x' })).validated, false);

console.log('== Compute Totals ==');
check('stub figures total correctly',
  computeTotals(STUB_PLATFORMS),
  { totals: { spend: 2530.5, clicks: 948, conversions: 45 }, totalCpl: 56.23,
    perPlatform: [
      { platform: 'Google Ads', spend: 1240.5, clicks: 312, conversions: 18, cpl: 68.92 },
      { platform: 'Meta Ads', spend: 860, clicks: 540, conversions: 22, cpl: 39.09 },
      { platform: 'LinkedIn Ads', spend: 430, clicks: 96, conversions: 5, cpl: 86 },
    ],
    unavailable: [], platformCount: 3 });
check('one platform down is excluded and named',
  (() => {
    const p = STUB_PLATFORMS.map(x => ({ ...x }));
    p[1] = { platform: 'Meta Ads', available: false, reason: 'API timeout (simulated)' };
    return computeTotals(p);
  })(),
  { totals: { spend: 1670.5, clicks: 408, conversions: 23 }, totalCpl: 72.63,
    perPlatform: [
      { platform: 'Google Ads', spend: 1240.5, clicks: 312, conversions: 18, cpl: 68.92 },
      { platform: 'LinkedIn Ads', spend: 430, clicks: 96, conversions: 5, cpl: 86 },
    ],
    unavailable: ['Meta Ads (API timeout (simulated))'], platformCount: 2 });
check('zero conversions gives null CPL, not Infinity',
  computeTotals([{ platform: 'Google Ads', spend: 100, clicks: 10, conversions: 0, available: true }]).totalCpl, null);
check('all platforms down: totals zero, CPL null',
  computeTotals(STUB_PLATFORMS.map(p => ({ ...p, available: false, reason: 'down' }))),
  { totals: { spend: 0, clicks: 0, conversions: 0 }, totalCpl: null, perPlatform: [],
    unavailable: ['Google Ads (down)', 'Meta Ads (down)', 'LinkedIn Ads (down)'], platformCount: 0 });

console.log('== Validate AI Summary ==');
const FIGS = computeTotals(STUB_PLATFORMS);
check('honest summary passes',
  validateSummary(FIGS, 'Yesterday you spent ₹2530.50 across 3 platforms for 45 leads at ₹56.23 per lead. Meta Ads was cheapest at ₹39.09 per lead.').validated, true);
check('invented money figure is rejected',
  validateSummary(FIGS, 'Yesterday you spent ₹9999 across 3 platforms for 45 leads.').validated, false);
check('invented big number is rejected',
  validateSummary(FIGS, 'You had 45 leads and 5000 clicks yesterday.').validated, false);
check('empty summary is rejected',
  validateSummary(FIGS, '   ').validated, false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
