# API Stack Strategy

This document defines **which data and AI providers to use, when, and why** for the Financial Health / Counterparty Risk tool. It is the operating guide for cost, coverage, accuracy, and commercial readiness.

**Principles (in priority order for a commercial risk product):**

1. **Credibility** — audited filings over vendor-normalized scrapes; never silent mock data in production.
2. **Accuracy** — one currency per company; disclosed caveats; golden tests on pinned filers.
3. **Cost** — public-domain regulators first; paid vendors only where regulators cannot reach.
4. **Coverage** — expand when a paying customer needs it, not speculatively.

---

## What the product actually needs

| Need | Priority | Used for |
|------|----------|----------|
| **Audited financial statements** (up to 5 annual years) | **Must have** | Altman, Ohlson, ratios, trends |
| **Correct ticker resolution** (exchange, not OTC pink sheet) | **Must have** | e.g. Lonza → `LON.SW`, not `LZAGF` |
| **Price / market cap** | Secondary | Market ratios; market-equity Altman (manufacturers) |
| **AI narrative** (optional polish) | Nice to have | Executive steering, mitigations, diligence questions |
| **Commercial redistribution license** | **Must have** before charging customers | Legal display of third-party data to end users |

**Important:** All financial **math** (ratios, Z-Score, Ohlson, trends) is **deterministic** in code. LLMs only generate the **narrative layer** from pre-computed numbers.

---

## Current architecture (as implemented)

### Data flow by layer

```
FUNDAMENTALS (statements, 5-year trends)     PRICE / MARKET CAP        GLOBAL (Lonza-type)
─────────────────────────────────────────     ─────────────────────     ───────────────────
① SEC EDGAR  ← PRIMARY (free, audit-grade)    ① FMP (optional)          ① EODHD (when token set)
   US 10-K + foreign 20-F/40-F                    profile/quote             LON.SW, VOD.LSE, etc.
② FMP        ← fallback (if key valid)          ② Yahoo (unreliable)      → clear error if missing
③ Alpha Vantage ← statement fallback             ③ Alpha Vantage ← typical US path
```

### Company resolution flow

```
        User input: "Apple" / AAPL / TM / VOD.LSE / Lonza
                    │
                    ▼
     ┌ Non-US exchange suffix? (.LSE, .XETRA, .SW, .TSE) ┐
     │                                                    │
    yes                                                  no
     │                                                    ▼
     ▼                                        ① SEC EDGAR filer list (free)
  EODHD (needs token)                              │
  else → clear error                         found──┴──not found
                                                    ▼
                                               ② FMP search (optional)
                                                    ▼
                                               ③ EODHD name search (optional)
                                                    ▼
                                               ④ Alpha Vantage search
                                                    ▼
                                               ⑤ Direct ticker lookup (1–4 letters)
                                                    ▼
                                               ⑥ "Company not found"
```

### Statement fetch flow

```
              Resolved ticker?
                    │
      ┌─────────────┴──────────────┐
   US / ADR on SEC              Non-US local listing
   (AAPL, TM, SAP)              (VOD.LSE, LON.SW)
      │                             │
      ▼                             ▼
① SEC EDGAR ────────── ~95%+ ────► EODHD (token required)
   audited XBRL, free               │
      │                         no token → error
   EDGAR fails?                   (ALLOW_MOCK_DATA=false)
      ▼
② FMP statements (optional)
      ▼
③ Alpha Vantage statements (optional)
      ▼
④ Error (never mock in production)
```

### Price / market cap flow (US)

```
                 US ticker?
                       │
                       ▼
        ① FMP profile (optional, if key valid)
                       ▼
        ② Yahoo Finance (often 401 — skip)
                       ▼
        ③ Alpha Vantage GLOBAL_QUOTE
                       ▼
        market cap = EDGAR shares outstanding × price
        (refused for 20-F ADR filers — book-equity Altman instead)
```

### Guardrails in production

- `ALLOW_MOCK_DATA=false` — no synthetic scores when providers fail.
- Non-SEC filers without EODHD fail fast with an actionable message (e.g. Lonza).
- Lineage on every result: `dataSource`, filing form, currency, caveats.

---

## Provider reference

### SEC EDGAR (primary — US + global ADRs)

| Attribute | Detail |
|-----------|--------|
| **Cost** | **$0** |
| **License** | US government public domain — no redistribution fee for fundamentals |
| **Coverage** | ~10,400 US filers + foreign issuers filing 20-F/40-F (Toyota, SAP, Shell, Sony, …) |
| **Provides** | Income statement, balance sheet, cash flow (5 annual periods), SIC industry, shares outstanding (10-K only) |
| **Does not provide** | Live prices; locally-listed-only companies (e.g. Lonza on SIX only) |
| **Config** | `SEC_EDGAR_USER_AGENT=AppName contact@yourdomain.com` |

**Verdict:** **Always keep as primary for fundamentals.** Do not pay a vendor to replace US statement data.

---

### Alpha Vantage

| Attribute | Detail |
|-----------|--------|
| **Cost** | Free: 25 requests/day, 5/min · Premium 75: **$49.99/mo** (75/min) |
| **License** | Personal self-serve; **commercial display requires business agreement** |
| **Role in app today** | US **price quotes**; company **search** fallback; **statement** fallback if EDGAR fails |
| **Weakness** | Free tier breaks 50-company batches; weak global fundamentals; maps "Lonza" → `LZAGF` OTC |

| Plan | Price | Best for |
|------|-------|----------|
| Free | $0 | Demos, &lt;25 companies/day |
| Premium 75 | $49.99/mo | Higher US quote volume |

---

### Financial Modeling Prep (FMP)

| Attribute | Detail |
|-----------|--------|
| **Cost** | Starter **$22/mo** · Premium **$59/mo** · Ultimate **$149/mo** |
| **License** | Personal self-serve; **Data Display Agreement required** for commercial redistribution |
| **Role if enabled** | Rich company profile; US quotes + market cap; statement backup; search |
| **Global** | Premium: US + UK + Canada · Ultimate: broader global (verify per ticker) |
| **Note** | Legacy API keys return 403 — must be on current plan |

| Plan | Price | Statements | Geography | Rate limit |
|------|-------|------------|-----------|------------|
| Starter | $22/mo | 5 yr annual | US | 300/min |
| Premium | $59/mo | 30 yr | US, UK, Canada | 750/min |
| Ultimate | $149/mo | 30 yr | Global (claimed) | 3,000/min |

**Verdict:** Optional. Can **replace Alpha for US prices** at Starter ($22) if you outgrow 25/day. **Cannot replace EDGAR** (worse + costs money). **Poor substitute for EODHD** on global breadth/cost.

---

### EODHD

| Attribute | Detail |
|-----------|--------|
| **Cost** | Fundamentals **€59.99/mo** · All-In-One **€99.99/mo** (fundamentals + prices) |
| **License** | Personal self-serve; **commercial license** required to show data to paying end users |
| **Role** | **Global fundamentals + search** for non-US exchange symbols (`LON.SW`, `VOD.LSE`, `SAP.XETRA`) |
| **Coverage** | 60+ exchanges, 30+ years |
| **Config** | `EODHD_API_TOKEN=...` |

**Verdict:** Add **only when** pilot customers need locally-listed names (Lonza, EU mid-caps, etc.). Best global fundamentals value vs FMP Ultimate.

---

### OpenAI (narrative only)

| Attribute | Detail |
|-----------|--------|
| **Role** | Persona-aware JSON narrative: steering, strengths, concerns, mitigations, diligence questions |
| **Does not do** | Ratios, Z-Score, Ohlson, trends — all computed in `ratioCalculatorService` |
| **Fallback** | Rules-based narrative (`isAIGenerated: false`) — production-ready without OpenAI |
| **Config** | `OPENAI_API_KEY`, `OPENAI_MODEL` (default `gpt-4o` in code) |

| Option | Rough cost / company | Quality | When to use |
|--------|----------------------|---------|-------------|
| **Rules-based only** | **$0** | Templated, auditable | Pilots, cost-sensitive, quota issues |
| **gpt-4o-mini** | **~$0.001–0.003** | Very good for structured JSON | **Recommended default for production** |
| **gpt-4o** | **~$0.01–0.05** | Richest prose | Premium tier / design partners who want polish |

**Verdict:** OpenAI is for **narrative polish**, not accuracy. Use **gpt-4o-mini** or rules-based for best cost/value.

---

## Can one vendor replace everything?

| Question | Answer |
|----------|--------|
| Can **FMP replace EDGAR** for US fundamentals? | **No** — EDGAR is free, audit-grade, license-clean. |
| Can **FMP replace Alpha** for US prices? | **Yes** — Starter ($22) if you need &gt;25 quotes/day. |
| Can **FMP replace EODHD** for global? | **No** — Ultimate ($149) is costlier and narrower than EODHD (~€60) for 60+ exchanges. |
| Can **FMP alone** solve Alpha + EODHD? | Only at **Ultimate ($149/mo)** — still worse than **EDGAR ($0) + EODHD (€60)**. |

---

## Recommended stacks

### Stack A — Pilot / US + ADRs only (lowest cost)

| Component | Cost/mo | Value |
|-----------|---------|-------|
| SEC EDGAR | **$0** | US + ADR fundamentals (AAPL, CAT, JPM, TM, SAP) |
| Alpha Vantage (free) | **$0** | US prices (≤25 companies/day) |
| Rules-based narrative | **$0** | No OpenAI quota issues |
| **Total** | **~$0** | |

**Best for:** Phase 1 design partners analyzing US suppliers and large global ADRs.

---

### Stack B — Pilot with AI polish (best AI value)

| Component | Cost/mo |
|-----------|---------|
| Stack A | $0 |
| OpenAI **gpt-4o-mini** | ~$5–20 (usage) |
| **Total** | **~$5–20** |

**Env:** `OPENAI_MODEL=gpt-4o-mini`

**Best for:** Demos where executive narrative quality matters at minimal cost.

---

### Stack C — US at volume + richer profiles

| Component | Cost/mo | Replaces |
|-----------|---------|----------|
| SEC EDGAR | $0 | — |
| FMP Starter | $22 | Alpha Vantage (prices + profile) |
| gpt-4o-mini | ~$5–20 | gpt-4o |
| **Total** | **~$27–42** | |

**Best for:** Batch runs &gt;25 companies/day without upgrading Alpha to $50/mo.

---

### Stack D — Global including Lonza / EU locals

| Component | Cost/mo | Replaces |
|-----------|---------|----------|
| SEC EDGAR | $0 | — |
| EODHD Fundamentals | ~€60 (~$65) | — (non-US gap) |
| FMP Starter *or* AV Premium | $22–50 | US prices (optional) |
| gpt-4o-mini | ~$5–20 | — |
| **Total** | **~$90–135** | |

**Env:** `EODHD_API_TOKEN=...` · Test with `LON.SW` or company name "Lonza"

**Best for:** Counterparty lists with Swiss/EU/Asia locally-listed names.

**Alternative without EODHD:** Private Company tab — manual financial entry (works today, $0).

---

### Stack E — Single vendor (FMP Ultimate) — not recommended

| Component | Cost/mo | Problem |
|-----------|---------|---------|
| FMP Ultimate | $149 | Duplicates EDGAR for US; global coverage unverified vs EODHD; commercial license still required |

---

## Phase-aligned recommendations

| Phase | Data stack | AI stack |
|-------|------------|----------|
| **Phase 0** (trustworthy local) | EDGAR + AV free · `ALLOW_MOCK_DATA=false` | Rules-based OK |
| **Phase 1** (design partners) | Stack A or B | gpt-4o-mini after billing fixed |
| **Phase 2** (paid pilot) | Stack C if volume; legal licenses in progress | gpt-4o-mini |
| **Phase 3** (global customers) | Stack D + EODHD commercial license | gpt-4o-mini or tiered gpt-4o |

---

## Commercial licensing (before charging customers)

| Source | Self-serve OK for pilot? | Before invoicing customers |
|--------|--------------------------|----------------------------|
| **SEC EDGAR** | ✅ Yes (public domain) | ✅ No extra license |
| **Alpha Vantage** | Internal/demo | Contact AV for business/commercial use if displaying prices |
| **FMP** | Internal/demo | **Data Display and Licensing Agreement** |
| **EODHD** | Internal/demo | Email support@eodhistoricaldata.com for **commercial license** |
| **OpenAI** | ✅ Standard API terms | Review ToS for your product category |

---

## Environment variables map

| Variable | Stack A | B | C | D |
|----------|---------|---|---|---|
| `SEC_EDGAR_USER_AGENT` | ✅ Required | ✅ | ✅ | ✅ |
| `ALLOW_MOCK_DATA=false` | ✅ Required | ✅ | ✅ | ✅ |
| `ALPHA_VANTAGE_API_KEY` | ✅ | ✅ | optional | optional |
| `FINANCIAL_MODELING_PREP_API_KEY` | — | — | ✅ | optional |
| `EODHD_API_TOKEN` | — | — | — | ✅ |
| `OPENAI_API_KEY` | — | ✅ | ✅ | ✅ |
| `OPENAI_MODEL=gpt-4o-mini` | — | ✅ recommended | ✅ | ✅ |

---

## Sources explicitly not recommended

| Source | Why skip |
|--------|----------|
| **SerpApi / Google Finance scrape** | Not audit-grade; scraped; fragile dates; poor commercial license story |
| **Polygon.io** | Prices only — no fundamentals for this product |
| **IEX Cloud** | Largely discontinued |
| **Yahoo Finance / yfinance** | Unofficial; 401 errors; not for commercial redistribution |
| **Quandl / Nasdaq Data Link** | Enterprise pricing; overkill for MVP |

---

## Operational checklist

- [ ] `npm run test:golden:offline` — passes on every PR (CI)
- [ ] `npm run test:golden:live` — passes on push to `main` (requires `SEC_EDGAR_USER_AGENT` GitHub secret)
- [ ] `npm run smoke:pilot` — passes against local or deployed URL before pilot invoice
- [ ] Startup log shows `mock fallback disabled` when `ALLOW_MOCK_DATA=false`
- [ ] Lonza (or non-US name) returns **error**, not a score, without EODHD
- [ ] Apple shows `secEdgar` in lineage; Toyota shows `secEdgar20F` + currency
- [ ] Revisit commercial licenses before first paid invoice (see reminder in project todos)

---

## Related docs

- [README.md](README.md) — setup and API overview
- [FAANG_EXECUTION_CHECKLIST.md](FAANG_EXECUTION_CHECKLIST.md) — product readiness backlog
- [.env.example](.env.example) — environment template

*Last updated: 2026-07-12 — aligned with SEC EDGAR + 20-F provider, EODHD integration, golden test suite, and mock kill-switch.*
