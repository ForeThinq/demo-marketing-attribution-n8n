# Sample report — expected output for the stub figures

The workflow's stub fetch nodes return these figures for one day:

| Platform | Spend | Clicks | Conversions | Cost per lead |
| --- | --- | --- | --- | --- |
| Google Ads | ₹1240.50 | 312 | 18 | ₹68.92 |
| Meta Ads | ₹860.00 | 540 | 22 | ₹39.09 |
| LinkedIn Ads | ₹430.00 | 96 | 5 | ₹86.00 |

Totals: spend ₹2530.50, clicks 948, conversions 45, cost per lead ₹56.23.

Expected report text (date = the run date; the AI summary line below is a
placeholder — the live run's summary comes from the model and is validated
against the figures above):

```text
Daily ad report - <run date>

<AI summary, 3-5 sentences, using only the figures above>

Totals: spend ₹2530.50, clicks 948, conversions 45, cost per lead ₹56.23.

| Platform | Spend | Clicks | Conversions | Cost per lead |
| --- | --- | --- | --- | --- |
| Google Ads | ₹1240.50 | 312 | 18 | ₹68.92 |
| Meta Ads | ₹860.00 | 540 | 22 | ₹39.09 |
| LinkedIn Ads | ₹430.00 | 96 | 5 | ₹86.00 |
```

Checks the unit tests assert: total spend 2530.50, total clicks 948, total
conversions 45, total CPL 56.23, per-platform CPLs 68.92 / 39.09 / 86.00.
