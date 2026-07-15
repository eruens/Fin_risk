#!/usr/bin/env bash
# Create GitHub issues for pilot-readiness Tier 1–2 backlog.
# Usage: ./scripts/create-pilot-issues.sh

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v gh >/dev/null 2>&1; then
  echo "Install GitHub CLI: https://cli.github.com/"
  exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "Run: gh auth login"
  exit 1
fi

# Ensure labels exist
"$ROOT/scripts/github-labels.sh" >/dev/null 2>&1 || true

MILESTONE="Release gate — Quality"

create_issue() {
  local title="$1"
  local labels="$2"
  local body="$3"

  if gh issue list --state all --search "$title in:title" --json title --jq '.[].title' | grep -Fxq "$title"; then
    echo "  skip (exists): $title"
    return 0
  fi

  gh issue create \
    --title "$title" \
    --label "$labels" \
    --milestone "$MILESTONE" \
    --body "$body"
  echo "  created: $title"
}

echo "Creating pilot-readiness issues (milestone: $MILESTONE)..."

create_issue \
  "Commercial data licensing review before first customer invoice" \
  "priority:P0,area:trust-governance,blocked:needs-spec" \
  "$(cat <<'EOF'
## Summary
Confirm redistribution rights for every third-party data source shown to end users before invoicing a pilot customer.

## Context
- **SEC EDGAR** fundamentals: public domain — no extra license required.
- **Alpha Vantage** (market prices): self-serve may not cover commercial display — contact AV for business terms.
- **FMP / EODHD** (if used in production): require commercial/display agreements.

See [API_STACK_STRATEGY.md](../blob/main/API_STACK_STRATEGY.md#commercial-licensing-before-charging-customers).

## Acceptance criteria
- [ ] Document which sources are shown in UI/PDF for the pilot SKU
- [ ] Written confirmation or contract path for non-EDGAR sources
- [ ] Customer-facing materials state data provenance accurately

## Reference
[PILOT_READINESS.md](../blob/main/PILOT_READINESS.md) — Tier 1 #1
EOF
)"

create_issue \
  "Legal review: Terms of Service and decision-support disclaimer" \
  "priority:P0,area:trust-governance,blocked:needs-spec" \
  "$(cat <<'EOF'
## Summary
One-page legal review of in-product disclaimer and customer Terms of Service before first paid pilot.

## Already in product
- UI disclaimer (decision-support only; not legal/tax/accounting/investment advice)
- PDF disclaimer + methodology appendix
- Data lineage and formula disclosure

## Acceptance criteria
- [ ] Counsel review of UI + PDF disclaimer copy
- [ ] Draft or finalize customer ToS / acceptable use for pilot contract
- [ ] Confirm no implied credit rating or regulated advisory claims

## Reference
[PILOT_READINESS.md](../blob/main/PILOT_READINESS.md) — Tier 1 #2
EOF
)"

create_issue \
  "Production smoke test: Vercel deploy + analyze + PDF end-to-end" \
  "priority:P0,area:quality-gates" \
  "$(cat <<'EOF'
## Summary
Verify the deployed app completes analysis and PDF generation in production.

**Railway (recommended):** persistent Node + Chromium via repo `Dockerfile`.  
**Vercel (alternative):** serverless; PDF may hit time/size limits.

## How to run
```bash
BASE_URL=https://your-app.up.railway.app npm run smoke:pilot
```

Checks: health, AAPL+TM analyze, Toyota book-equity label, PDF bytes, section markers, no SVG chart.

## Acceptance criteria
- [ ] Deploy to Vercel (or target hosting)
- [ ] `npm run smoke:pilot` passes against production URL
- [ ] Document any env vars required in production (SEC_EDGAR_USER_AGENT, OPENAI_API_KEY, etc.)

## Reference
[PILOT_READINESS.md](../blob/main/PILOT_READINESS.md) — Tier 1 #3
EOF
)"

create_issue \
  "Configure SEC_EDGAR_USER_AGENT secret for live golden CI" \
  "priority:P0,area:quality-gates" \
  "$(cat <<'EOF'
## Summary
Live golden tests (SEC EDGAR pins) run on push to `main` via `.github/workflows/ci.yml`. They require the `SEC_EDGAR_USER_AGENT` repository secret.

## Steps
1. Repo → Settings → Secrets and variables → Actions
2. New secret: `SEC_EDGAR_USER_AGENT` = `AppName contact@yourdomain.com`
3. Push to `main` and confirm **Golden tests (live EDGAR)** job passes

## Reference
[PILOT_READINESS.md](../blob/main/PILOT_READINESS.md) — Tier 1 #4
EOF
)"

create_issue \
  "Peer / industry context MVP — ratio bands vs cohort" \
  "priority:P1,area:methodology,blocked:needs-data" \
  "$(cat <<'EOF'
## Summary
Add minimum viable peer context: industry median or quartile bands for 3–5 key ratios (current ratio, D/E, net margin, Z-score proxy). Label sample size and limitations.

## Why
Biggest remaining product gap vs spreadsheet + consultant deck. Internal trend exists; buyers still ask "vs peers?"

## Acceptance criteria
- [ ] Backend computes or fetches cohort stats for resolved industry/SIC
- [ ] UI + PDF show bands with clear "sample / limitations" note
- [ ] Graceful absence when cohort too small — no misleading placeholders

## Reference
[FAANG_EXECUTION_CHECKLIST.md](../blob/main/FAANG_EXECUTION_CHECKLIST.md) — P1 peer context
[PILOT_READINESS.md](../blob/main/PILOT_READINESS.md) — Tier 2 #5
EOF
)"

create_issue \
  "User-supplied supplier concentration metadata (spend tier / criticality)" \
  "priority:P2,area:persona" \
  "$(cat <<'EOF'
## Summary
Allow optional metadata on upload: spend concentration tier, criticality flag, geography. Surface in portfolio panel (e.g. "3 critical suppliers in Grey Zone").

## Acceptance criteria
- [ ] CSV/manual input accepts optional concentration fields
- [ ] Portfolio summary highlights critical + deteriorating overlap
- [ ] PDF portfolio section reflects metadata when present

## Reference
[PILOT_READINESS.md](../blob/main/PILOT_READINESS.md) — Tier 2 #6
EOF
)"

create_issue \
  "PDF appendix: Altman Z components (A–E) for audit trail" \
  "priority:P2,area:reporting" \
  "$(cat <<'EOF'
## Summary
Add raw Altman component terms (working capital/assets, retained earnings/assets, etc.) to PDF methodology appendix or per-company audit block.

## Acceptance criteria
- [ ] Components printed with same formula variant as headline score
- [ ] Book vs market equity basis disclosed per component D
- [ ] Committee test: reviewer can reconcile headline Z from printed components

## Reference
[FAANG_EXECUTION_CHECKLIST.md](../blob/main/FAANG_EXECUTION_CHECKLIST.md) — P2 reporting appendix
EOF
)"

create_issue \
  "Remove or implement non-functional UI stubs (favorites, drill-down)" \
  "priority:P2,area:ux,good-first-issue" \
  "$(cat <<'EOF'
## Summary
Remove or wire up UI elements that do nothing today (e.g. favorites button on company cards).

## Acceptance criteria
- [ ] No clickable controls that silently no-op
- [ ] If favorites deferred, button removed until feature exists

## Reference
[FAANG_EXECUTION_CHECKLIST.md](../blob/main/FAANG_EXECUTION_CHECKLIST.md) — P2 UX completion
EOF
)"

echo "Done."
