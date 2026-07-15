# Pilot readiness checklist

Gate for the first **$10–20K design-partner / paid pilot** sale. Complete Tier 1 before invoicing; Tier 2 closes the biggest product gap (peer context).

**Current readiness score:** ~87/100 (pilot) · ~68/100 (enterprise)

---

## Tier 1 — Before first invoice

| # | Item | Owner | Status | Notes |
|---|------|-------|--------|-------|
| 1 | **Commercial data licensing** | Legal / founder | ☐ | SEC EDGAR fundamentals = public domain ✅. Confirm redistribution terms for **market prices** (Alpha Vantage minimum) and any FMP/EODHD data shown to end users. See [API_STACK_STRATEGY.md](./API_STACK_STRATEGY.md#commercial-licensing-before-charging-customers). |
| 2 | **Legal review (ToS + disclaimer)** | Legal | ☐ | UI + PDF already carry decision-support language. Get one-page counsel review before customer contract. |
| 3 | **Production smoke test** | Engineering | ☐ | Run `npm run smoke:pilot` against deployed URL. Confirms analyze + PDF (Puppeteer). **Railway recommended**; Vercel also supported. |
| 4 | **CI golden gate** | Engineering | ☑ | `.github/workflows/ci.yml` — offline golden on every PR; live EDGAR pins on `main` push. Add repo secret `SEC_EDGAR_USER_AGENT`. |

### Tier 1 commands

```bash
# Offline scoring regression (no network)
npm run test:golden:offline

# Full golden suite including live SEC EDGAR pins
npm run test:golden

# End-to-end pilot smoke (server must be running)
npm run dev          # terminal 1
npm run smoke:pilot  # terminal 2

# Production URL (Railway, Vercel, or any host)
BASE_URL=https://your-app.up.railway.app npm run smoke:pilot
```

### Deploy to Railway (recommended)

Railway runs a persistent Node process — better fit for Puppeteer PDF generation than serverless.

1. [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub** → select `Fin_risk`
2. Railway detects `Dockerfile` + `railway.toml` (Chromium included for PDFs)
3. **Variables** (Settings → Variables):

| Variable | Value |
|----------|--------|
| `NODE_ENV` | `production` |
| `SEC_EDGAR_USER_AGENT` | `FinancialHealthAnalyzer you@yourdomain.com` |
| `OPENAI_API_KEY` | your key |
| `ALPHA_VANTAGE_API_KEY` | your key |
| `ALLOW_MOCK_DATA` | `false` |

`CORS_ORIGIN` is optional when API + React share one Railway URL (same-origin monolith).

4. **Settings → Networking → Generate domain**
5. Smoke test: `BASE_URL=https://<your-domain>.up.railway.app npm run smoke:pilot`

### Deploy to Vercel (alternative)

Uses `vercel.json` + serverless `api/index.js`. PDF generation can hit 30s/size limits on hobby plans.

```bash
npm i -g vercel && vercel --prod
BASE_URL=https://your-app.vercel.app npm run smoke:pilot
```

### GitHub secret (required for live golden CI)

| Secret | Example value |
|--------|----------------|
| `SEC_EDGAR_USER_AGENT` | `FinancialHealthAnalyzer you@yourdomain.com` |

Set at: **Repo → Settings → Secrets and variables → Actions → New repository secret**

---

## Tier 2 — Highest product ROI (2–4 weeks)

| # | Item | Priority | GitHub |
|---|------|----------|--------|
| 5 | **Peer / industry context MVP** — median or quartile bands for 3–5 ratios | P1 | `area:methodology` |
| 6 | **User-supplied concentration metadata** — spend tier / criticality on upload | P2 | `area:persona` |
| 7 | **PDF appendix — Z components (A–E)** for audit trail | P2 | `area:reporting` |
| 8 | **Remove UI stubs** — favorites button, dead drill-downs | P2 | `area:ux` |

---

## Tier 3 — Pilot → production (1–2 months)

| # | Item |
|---|------|
| 9 | Portfolio CSV/Excel export for committee packs |
| 10 | Bulk private supplier upload (CSV column mapping) |
| 11 | Error & onboarding UX (missing keys, rate limits, EODHD-required names) |
| 12 | Audit trail v1 (who / when / tickers / useCase / model version) |

---

## Tier 4 — Enterprise (revenue-gated)

Auth / SSO · org tenancy · ops monitoring · EODHD commercial license · optional historical market-equity Z for unambiguous US filers.

---

## Release quality gates

From [FAANG_EXECUTION_CHECKLIST.md](./FAANG_EXECUTION_CHECKLIST.md):

- [ ] **Committee test** — finance lead answers period / source / formula in 30s
- [ ] **Persona test** — vendor, subsidiary, M&A each get appropriate language
- [ ] **Failure test** — missing data degrades with clear limits, not silent wrong metrics
- [ ] **Regression test** — `npm run test:golden` green before each release

---

## Tracking

Create GitHub issues from Tier 1–2:

```bash
./scripts/create-pilot-issues.sh
```

Labels and milestones: [`.github/LABELS.md`](./.github/LABELS.md)
