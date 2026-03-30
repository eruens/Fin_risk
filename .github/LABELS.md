# GitHub labels & milestones (FAANG execution backlog)

Use this scheme when filing work from [`FAANG_EXECUTION_CHECKLIST.md`](../FAANG_EXECUTION_CHECKLIST.md). It keeps **priority**, **workstream**, and **release phase** visible simultaneously.

## Quick start

```bash
# From repo root; requires [GitHub CLI](https://cli.github.com/) + auth (`gh auth login`)
./scripts/github-labels.sh

# Create milestones (one-time per repo)
./scripts/github-labels.sh milestones
```

Then open an issue with **Template → FAANG checklist item**, or label manually using the tables below.

---

## Priority labels (exactly one per issue)

| Label | Meaning |
|--------|--------|
| `priority:P0` | Trust, defendability, misleading analytics — ship before broad corporate use |
| `priority:P1` | Personas, methodology, AI reliability — corporate MVP completeness |
| `priority:P2` | UX depth, reporting, data ingestion — differentiation |
| `priority:P3` | Enterprise (audit, auth, ops) — production at scale |

**Filter examples**

- All open P0: `is:open label:priority:P0`
- P1 methodology only: `is:open label:priority:P1 label:area:methodology`

---

## Area / workstream labels (one or two per issue)

| Label | Checklist section |
|--------|-------------------|
| `area:trust-governance` | P0 — Trust, governance, and labeling |
| `area:analytics-truthfulness` | P0 — Product truthfulness |
| `area:persona` | P1 — Corporate personas (`useCase`) |
| `area:methodology` | P1 — Methodology and institutional credibility |
| `area:ai-reliability` | P1 — AI reliability (engineering) |
| `area:ux` | P2 — FAANG-level experience (UX/UI) |
| `area:reporting` | P2 — Reporting (PDF and exports) |
| `area:data-coverage` | P2 — Data coverage (uploads, shallow data) |
| `area:enterprise` | P3 — Enterprise readiness |
| `area:quality-gates` | Quality gates (release definition of done) |

---

## Optional modifiers

| Label | Use when |
|--------|-----------|
| `blocked:needs-spec` | Requirements unclear — document before build |
| `blocked:needs-data` | Depends on vendor/API or sample files |
| `good-first-issue` | Small, scoped, good for new contributors |

Add these manually if useful; they are **not** created by the default script (uncomment in script to enable).

---

## Milestones (recommended)

Map milestones to **execution waves** from the checklist (not every P* item need belong to the same milestone).

| Milestone | Typical contents |
|-----------|------------------|
| `Wave 1 — P0 trust & truth` | Disclaimers, lineage, corporate steer, portfolio Z, ratio sentinels, AR/ROI fixes |
| `Wave 2 — P1 corporate core` | `useCase`, mitigations schema, multi-period + Ohlson, AI schema |
| `Wave 3 — P2 product polish` | UX states, PDF parity, CSV export, uploaded financials MVP |
| `Wave 4 — P3 enterprise` | Audit trail, auth/tenancy, monitoring |
| `Release gate — Quality` | Committee / persona / failure / regression checks |

Create with:

```bash
./scripts/github-labels.sh milestones
```

Edit descriptions in `scripts/github-labels.sh` if your sequencing differs.

---

## Title convention (optional)

```
[P0][trust-governance] Short imperative description
```

Example: `[P0][analytics-truthfulness] Replace portfolio average Z with cohort-safe summary`

---

## Bulk issue creation (optional)

1. Pick a checklist line in `FAANG_EXECUTION_CHECKLIST.md`.
2. File **New issue → FAANG checklist item**; paste the bullet as **Acceptance criteria** in the body.
3. Set **Priority** and **Workstream** in the form; apply matching `priority:*` and `area:*` labels.
4. Assign **Milestone** to the wave you expect it to ship.
