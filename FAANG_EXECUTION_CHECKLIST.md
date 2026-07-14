# FAANG-level execution checklist

This document translates **institutional finance discipline** (what a credit committee or CFO office would demand) and **consumer-grade product craft** (clarity, speed, trust, completeness) into a single backlog. Use it to **sequence work**, not to imply every box ships at once.

**How to read phases**
- **P0 — Trust & defendability:** Without these, outputs are easy to dismiss in a real meeting.
- **P1 — Methodology & corporate fit:** Closes the gap between “demo” and “vendor / subsidiary / M&A” workflows in `scope.md`.
- **P2 — Depth & differentiation:** Secures “why this vs a spreadsheet + ChatGPT.”
- **P3 — Enterprise & scale:** What banks and large corporates expect for production rollout.

Check items as you complete them (`[ ]` → `[x]`).

**Track in GitHub:** Label taxonomy, milestones, and issue template → [`.github/LABELS.md`](.github/LABELS.md). One-time setup: `./scripts/github-labels.sh` and `./scripts/github-labels.sh milestones` (requires [GitHub CLI](https://cli.github.com/) with `gh auth login`).

---

## P0 — Trust, governance, and labeling

- [x] **Prominent disclosure** in UI and PDF: decision-support only; not legal, tax, accounting, or investment advice; data from third parties; user responsible for confirming figures.
- [x] **Default corporate steer** (per `scope.md`): replace or demote **Buy/Hold/Sell/Avoid** with **risk tier + monitor/escalate/diligence** copy; keep allocator-style labels behind an explicit mode flag. *(Persona-aware steering; Buy/Hold/Sell only in explicit `investor` mode.)*
- [x] **Data lineage block** on every company result: **fiscal period end** (or “TTM” where used), **as-of** timestamp for market data, **primary data source** (e.g., FMP/AV), **Altman formula variant** (manufacturing vs non-manufacturing). *(Now includes ownership and data-mode flags.)*
- [x] **“Mixed vintage” warning** when annual statements are paired with same-day market cap / price (explain in one line; optional link to methodology note).
- [x] **Separate “deterministic metrics” vs “AI narrative”** in UI/PDF so reviewers know what is calculated vs generated. *(Narrative badges: “AI-generated” vs “Rules-based”; PDF sections labeled Calculated vs Narrative.)*
- [x] **Data quality / confidence** surfaced above the fold when `assessDataQuality` is low or balance sheet does not tie. *(Balance-sheet tie now uses 2% tolerance; private-input caveats surfaced inline.)*

---

## P0 — Product truthfulness (fix misleading analytics)

- [x] **Portfolio analytics:** Remove or replace **simple average Altman Z** across names that may use **different formulas**; instead show **distribution**, **worst N**, **by-cohort averages**, or **percentile within formula type**. *(Cohort median/min/max per formula + worst-5 watchlist; methodology note printed.)*
- [x] **Interest coverage:** Replace sentinel **`999`** with **`N/A`** (or “immaterial interest”) when interest expense is zero or missing; footnote the rule.
- [x] **Receivables turnover:** Fix key typo (`receivablesTournover`), wire **AR** when available from statements, else show **N/A** not **0**.
- [x] **ROI vs ROA:** Either define **ROI** properly (e.g., invested capital) or **rename** to avoid duplicate-of-ROA confusion. *(Now ROIC: EBIT / (equity + debt).)*

---

## P1 — Corporate personas (`useCase`)

- [x] **API + UI:** Accept `useCase`: `vendor` | `subsidiary` | `ma_private` (+ optional metadata: spend tier, geography, entity note). *(Lens selector in UI; `useCase` on both analyze endpoints.)*
- [x] **Prompt + PDF sections** adjust **headline framing** and **mitigation examples** by `useCase` (supplier continuity vs board summary vs diligence questions).
- [x] **AI output schema** includes structured **mitigations**: liquidity, leverage, earnings/ops, **next steps** / owners (functions), aligned with corporate buyer—not only strengths/concerns.
- [x] **M&A mode:** Default narrative emphasizes **normalization**, **debt-like items**, **related-party**, and **diligence questions**; suppress trade-style calls unless mode allows.

---

## P1 — Methodology and institutional credibility

- [x] **Historical trend (multi-period):** At least **3–5 annual** snapshots (or TTM vs prior years) for **key ratios and Z-score**; flag **deterioration vs improvement** explicitly (critical for suppliers and subsidiaries). *(Up to 5 annual periods from FMP/Alpha Vantage; book-equity Z used consistently across years for comparability; Improving/Stable/Deteriorating banner + per-year table in UI and PDF; private companies can supply prior years to unlock the same. Prior-year data also upgrades Ohlson INTWO/CHIN to the full specification.)*
- [x] **Second distress read:** Implement **Ohlson O-Score** (or agreed alternative) and **surface agreement/disagreement** with Altman in UI + PDF. *(Single-period adaptation with disclosed caveats; agreement banding drives the conservative composite rating.)*
- [x] **Sector / regime qualifiers:** Short **“when this score is weak”** callouts (e.g., financial institutions, REITs, highly acquisitive names)—even static copy improves trust. *(In PDF methodology appendix.)*
- [ ] **Peer / cohort context:** Minimum viable: **industry median or quartile bands** for 3–5 ratios from same data provider; label sample and limitations.

---

## P1 — AI reliability (engineering)

- [x] **Model policy:** Move off deprecated names; pin **production model**; document **temperature** and **max tokens** rationale. *(`OPENAI_MODEL` env, default gpt-4o; temp 0.2.)*
- [x] **Structured output:** Enforce **JSON schema** (or tool/function calling) with **retry** on parse failure; retire **regex-only** JSON extraction for production paths. *(`response_format: json_object` + schema validation + one retry + deterministic fallback.)*
- [x] **Grounding:** Require AI bullets to reference **specific numbers** from payload when making quantitative claims (reduce hallucination risk). *(System-prompt rule; N/A metrics explicitly marked non-inventable.)*
- [x] **Fallback path** clearly labeled when OpenAI fails or key missing. *(`isAIGenerated: false` + “Rules-based narrative” badge.)*

---

## P2 — FAANG-level experience (UX/UI)

- [ ] **Empty, loading, and error states** that explain *what happened* and *what to do next* (including rate limits and missing API keys).
- [ ] **Complete or remove** non-functional UI (e.g., company **drill-down** stub, **favorites** that do nothing).
- [ ] **Onboarding:** One-screen explanation of **ports** (API vs UI in dev), **persona**, and **data limitations**.
- [ ] **Accessibility & readability:** Contrast, focus states, chart labels readable when exported.
- [ ] **Performance budget:** Perceived speed for batch runs (progress, partial results, cancel) — align with `scope.md` targets.

---

## P2 — Reporting (PDF and exports)

- [ ] **PDF:** Same **disclaimer + lineage** as UI; **persona-specific** executive summary template.
- [ ] **Appendix:** Raw **ratio table** + **Z components** for audit trail.
- [ ] **Export:** CSV/Excel of **portfolio summary** and **per-entity metrics** for committee packs.

---

## P2 — Data coverage (corporate reality)

- [x] **Uploaded financials path** (CSV/Excel first): map columns to **income / balance / cash flow** for **private suppliers and targets** when ticker coverage is insufficient. *(Structured manual-entry form + `POST /api/analysis/analyze-private` with validation; CSV/Excel bulk mapping still open.)*
- [x] **Explicit “shallow data” mode** when only partial lines exist; restrict AI claims accordingly. *(`limited` data mode with inline caveats; derivations disclosed per field.)*

---

## P3 — Enterprise readiness

- [ ] **Audit trail:** Who ran analysis, when, tickers, `useCase`, model version, **prompt/schema version**.
- [ ] **Authentication / tenancy** (if multi-entity customers): org boundaries, optional SSO.
- [ ] **Secrets & config:** Environment separation; no secrets in client bundles; **rate limiting** tuned per deployment.
- [ ] **Operational monitoring:** Log aggregation, alerts on analysis failure spikes, data provider outage handling.

---

## Quality gates (define “done” for a release)

- [ ] **Committee test:** A finance lead can answer **“what period, what source, what formula?”** for every number on screen in **30 seconds**.
- [ ] **Persona test:** Vendor, subsidiary, and M&A users each get **appropriate language and next steps** without manual rewrites.
- [ ] **Failure test:** Missing data, API errors, and **private names** degrade gracefully with **clear limitations**, not silent wrong metrics.
- [ ] **Regression checklist:** Spot-check names in **safe / grey / distress** zones against known public filings annually.

---

## Suggested sequencing (opinionated)

1. P0 trust + labeling + **fix misleading portfolio/averages** and ratio sentinels.  
2. P1 **lineage + mitigations schema + useCase** wiring (backend + PDF + UI copy).  
3. P1 **multi-period trends** + **second distress score**.  
4. P2 **UX completion** (remove stubs, polish states) + **uploaded financials MVP**.  
5. P3 **audit trail + enterprise** as revenue motion demands.

---

*Maintainers: keep this list aligned with `scope.md` corporate personas. Trim or phase items if scope shrinks; do not ship “allocator” language as default for corporate buyers.*
