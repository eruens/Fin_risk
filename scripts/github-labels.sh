#!/usr/bin/env bash
# Create GitHub labels and milestones for FAANG_EXECUTION_CHECKLIST.md backlog.
# Usage: ./scripts/github-labels.sh          # labels only
#        ./scripts/github-labels.sh milestones

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v gh >/dev/null 2>&1; then
  echo "Install GitHub CLI: https://cli.github.com/ — then run: gh auth login"
  exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "Run: gh auth login"
  exit 1
fi

# --- labels: name|color|description
LABELS=(
  'priority:P0|d73a49|Trust, defendability, misleading analytics — blockers for corporate credibility'
  'priority:P1|fb8500|Personas, methodology, AI reliability — corporate MVP completeness'
  'priority:P2|0ea5e9|UX, reporting, data ingestion — depth and polish'
  'priority:P3|6b7280|Enterprise: audit, auth, operations — production scale'
  'area:trust-governance|1d4ed8|Disclaimers, lineage, corporate steer, mixed-vintage warnings'
  'area:analytics-truthfulness|dc2626|Portfolio Z, interest coverage 999, AR turnover, ROI/ROA'
  'area:persona|7c3aed|useCase vendor / subsidiary / ma_private, mitigations schema'
  'area:methodology|059669|Multi-period trends, Ohlson, sector caveats, peer bands'
  'area:ai-reliability|ca8a04|Model policy, JSON schema, grounding, fallbacks'
  'area:ux|2563eb|Empty/error states, onboarding, a11y, performance UX'
  'area:reporting|9333ea|PDF disclaimers, appendix, CSV/Excel exports'
  'area:data-coverage|db2777|Uploaded financials, shallow-data mode'
  'area:enterprise|4b5563|Audit trail, tenancy/SSO, secrets, monitoring'
  'area:quality-gates|10b981|Committee / persona / failure / regression release tests'
  'blocked:needs-spec|fef3c7|Requirements unclear — document before build'
  'blocked:needs-data|fef3c7|Depends on vendor/API or sample files'
  'good-first-issue|7057ff|Small, scoped, good for new contributors'
)

upsert_label() {
  local name="$1" color="$2" desc="$3"
  # gh label list paginates at 30 by default — fetch enough to detect existing labels.
  if gh label list --limit 100 --json name --jq '.[].name' | grep -Fxq "$name"; then
    gh label edit "$name" --color "$color" --description "$desc"
    echo "  updated: $name"
  elif gh label create "$name" --color "$color" --description "$desc" 2>/dev/null; then
    echo "  created: $name"
  else
    gh label edit "$name" --color "$color" --description "$desc"
    echo "  updated: $name"
  fi
}

create_milestone() {
  local title="$1"
  local desc="$2"
  if gh api "repos/{owner}/{repo}/milestones?state=all&per_page=100" --jq '.[].title' | grep -Fxq "$title"; then
    echo "  milestone exists: $title"
    return 0
  fi
  gh api "repos/{owner}/{repo}/milestones" -f title="$title" -f description="$desc" >/dev/null
  echo "  created milestone: $title"
}

main() {
  if [[ "${1:-}" == "milestones" ]]; then
    echo "Creating milestones..."
    create_milestone "Wave 1 — P0 trust & truth" "Disclaimers, lineage, corporate steer, portfolio analytics, ratio truthfulness (see FAANG_EXECUTION_CHECKLIST)"
    create_milestone "Wave 2 — P1 corporate core" "useCase, mitigations, trends, second distress score, AI reliability"
    create_milestone "Wave 3 — P2 product polish" "UX completion, PDF parity, exports, uploaded financials MVP"
    create_milestone "Wave 4 — P3 enterprise" "Audit trail, auth/tenancy, ops monitoring"
    create_milestone "Release gate — Quality" "Committee, persona, failure, regression gates"
    echo "Done."
    exit 0
  fi

  echo "Upserting labels..."
  for row in "${LABELS[@]}"; do
    IFS='|' read -r name color desc <<< "$row"
    upsert_label "$name" "$color" "$desc"
  done
  echo "Done. Run: $0 milestones  (to create milestones)"
}

main "$@"
