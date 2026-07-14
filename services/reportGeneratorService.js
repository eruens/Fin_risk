const puppeteer = require('puppeteer');
const { formatSourcesLine } = require('./displaySourceLabels');

/** Null-safe formatter: renders N/A instead of throwing on missing metrics. */
function fmtNum(value, decimals = 2, suffix = '') {
  if (value === null || value === undefined || Number.isNaN(value)) return 'N/A';
  return `${Number(value).toFixed(decimals)}${suffix}`;
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function riskFromZone(riskZone) {
  switch (riskZone) {
    case 'Safe Zone':
      return { label: 'Low', tone: 'low' };
    case 'Grey Zone':
      return { label: 'Medium', tone: 'medium' };
    case 'Distress Zone':
      return { label: 'High', tone: 'high' };
    default:
      return { label: 'N/A', tone: 'neutral' };
  }
}

function cadenceFromZone(riskZone) {
  switch (riskZone) {
    case 'Safe Zone':
      return 'Semi-annual';
    case 'Grey Zone':
      return 'Quarterly';
    case 'Distress Zone':
      return 'Monthly';
    default:
      return 'Quarterly';
  }
}

const USE_CASE_LABELS = {
  vendor: 'Vendor / supplier risk',
  subsidiary: 'Subsidiary monitoring',
  ma_private: 'M&A / target triage',
  investor: 'Investor'
};

/**
 * Discrete business decision — presentation mapping from risk zone + lens.
 * Same logic as the frontend decisionMapping module (kept inline so PDF
 * generation has no React dependency).
 */
function businessDecision(riskZone, useCase = 'vendor', aiAnalysis = {}) {
  const lens = USE_CASE_LABELS[useCase] ? useCase : 'vendor';

  if (lens === 'investor') {
    if (aiAnalysis.recommendation) {
      const rec = aiAnalysis.recommendation;
      const tone = rec === 'Buy' ? 'low' : rec === 'Hold' ? 'medium' : 'high';
      return {
        label: rec,
        detail: aiAnalysis.recommendationReasoning || 'Investment framing from analysis lens.',
        tone,
        category: 'Investment view'
      };
    }
    const byZone = {
      'Safe Zone': { label: 'Hold / Monitor', tone: 'low' },
      'Grey Zone': { label: 'Hold — elevated watch', tone: 'medium' },
      'Distress Zone': { label: 'Reduce / Avoid', tone: 'high' }
    };
    const d = byZone[riskZone] || { label: 'Review required', tone: 'medium' };
    return { ...d, detail: 'Mapped from risk band under investor lens.', category: 'Investment view' };
  }

  if (lens === 'subsidiary') {
    const byZone = {
      'Safe Zone': {
        label: 'Standard oversight',
        detail: 'Entity within normal risk band — maintain standard group reporting cadence.',
        tone: 'low'
      },
      'Grey Zone': {
        label: 'Enhanced monitoring',
        detail: 'Elevate management attention; confirm intercompany support and reporting alignment.',
        tone: 'medium'
      },
      'Distress Zone': {
        label: 'Board escalation',
        detail: 'Require remediation plan and board-level review before further capital commitments.',
        tone: 'high'
      }
    };
    return {
      ...(byZone[riskZone] || { label: 'Review required', detail: '', tone: 'medium' }),
      category: 'Governance decision'
    };
  }

  if (lens === 'ma_private') {
    const byZone = {
      'Safe Zone': {
        label: 'Proceed to diligence',
        detail: 'Financial screen does not block progression; continue with standard QoE and legal diligence.',
        tone: 'low'
      },
      'Grey Zone': {
        label: 'Conditional — targeted diligence first',
        detail: 'Resolve liquidity, leverage, or trajectory concerns before committing deal resources.',
        tone: 'medium'
      },
      'Distress Zone': {
        label: 'High caution — restructuring expertise required',
        detail: 'Do not proceed without distress/restructuring specialists and revised valuation assumptions.',
        tone: 'high'
      }
    };
    return {
      ...(byZone[riskZone] || { label: 'Review required', detail: '', tone: 'medium' }),
      category: 'Deal gate'
    };
  }

  const byZone = {
    'Safe Zone': {
      label: 'Continue business',
      detail: 'Counterparty financial health supports normal commercial terms and relationship cadence.',
      tone: 'low'
    },
    'Grey Zone': {
      label: 'Continue with enhanced monitoring',
      detail: 'Maintain relationship; tighten review cadence and confirm contract early-warning rights.',
      tone: 'medium'
    },
    'Distress Zone': {
      label: 'Reduce exposure / do not onboard',
      detail: 'Limit new commitment; dual-source critical inputs; require financial review before renewal or onboarding.',
      tone: 'high'
    }
  };
  return {
    ...(byZone[riskZone] || { label: 'Review required', detail: '', tone: 'medium' }),
    category: 'Business decision'
  };
}

function primaryAction(riskZone, useCase, aiAnalysis = {}) {
  if (useCase === 'investor' && aiAnalysis.recommendation) {
    return {
      text: aiAnalysis.recommendation,
      reasoning: aiAnalysis.recommendationReasoning || ''
    };
  }
  if (aiAnalysis.steering) {
    return {
      text: aiAnalysis.steering,
      reasoning: aiAnalysis.steeringReasoning || ''
    };
  }
  const decision = businessDecision(riskZone, useCase, aiAnalysis);
  return { text: decision.label, reasoning: decision.detail };
}

function trendDriverNote(trend) {
  if (!trend || !trend.available || !trend.directions) return null;
  const d = trend.directions;
  const weak = [];
  const strong = [];
  if (d.liquidity === 'Deteriorating') weak.push('liquidity');
  if (d.leverage === 'Deteriorating') weak.push('leverage');
  if (d.netMargin === 'Deteriorating') weak.push('margins');
  if (d.zScore === 'Deteriorating') weak.push('distress score');
  if (d.liquidity === 'Improving') strong.push('liquidity');
  if (d.leverage === 'Improving') strong.push('leverage');
  if (d.netMargin === 'Improving') strong.push('margins');
  if (d.zScore === 'Improving') strong.push('distress score');
  if (trend.overall === 'Deteriorating' && weak.length > 0) {
    return `Internal trend deteriorated primarily because ${weak.join(', ')} weakened${
      strong.length ? ` while ${strong.join(', ')} held or improved` : ''
    }.`;
  }
  if (trend.overall === 'Improving' && strong.length > 0) {
    return `Internal trend improved primarily because ${strong.join(', ')} strengthened.`;
  }
  if (trend.overall === 'Stable') {
    return "Internal trend is stable versus this company's own reported history.";
  }
  return null;
}

function fiscalYearOf(dateLike) {
  return String(dateLike || '').slice(0, 4);
}

class ReportGeneratorService {
  constructor() {
    this.browserInstance = null;
  }

  resolveExecutablePath() {
    if (process.env.PUPPETEER_EXECUTABLE_PATH) {
      return process.env.PUPPETEER_EXECUTABLE_PATH;
    }
    try {
      const bundled = puppeteer.executablePath();
      if (bundled && require('fs').existsSync(bundled)) return bundled;
    } catch (_) {
      // fall through
    }
    const systemCandidates = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium-browser',
      '/usr/bin/chromium'
    ];
    for (const candidate of systemCandidates) {
      if (require('fs').existsSync(candidate)) return candidate;
    }
    return undefined;
  }

  async initializeBrowser() {
    if (!this.browserInstance) {
      const executablePath = this.resolveExecutablePath();
      this.browserInstance = await puppeteer.launch({
        headless: 'new',
        ...(executablePath ? { executablePath } : {}),
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--no-first-run',
          '--no-zygote',
          '--disable-gpu'
        ]
      });
    }
    return this.browserInstance;
  }

  async generateAnalysisReport(analysisData) {
    try {
      const browser = await this.initializeBrowser();
      const page = await browser.newPage();
      await page.setViewport({ width: 1200, height: 1600 });

      const htmlContent = this.generateReportHTML(analysisData);
      await page.setContent(htmlContent, { waitUntil: 'domcontentloaded', timeout: 20000 });

      const pdfBuffer = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '0.55in', right: '0.55in', bottom: '0.65in', left: '0.55in' },
        displayHeaderFooter: true,
        headerTemplate: this.getHeaderTemplate(),
        footerTemplate: this.getFooterTemplate()
      });

      await page.close();
      return pdfBuffer;
    } catch (error) {
      console.error('Error generating PDF report:', error);
      throw new Error(`PDF generation failed: ${error.message}`);
    }
  }

  generateReportHTML(analysisData) {
    const { companies, portfolioSummary, timestamp, useCase = 'vendor' } = analysisData;
    const multi = companies.length > 1;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Counterparty Risk Briefing</title>
  <style>${this.getReportCSS()}</style>
</head>
<body>
  <div class="report">
    ${this.generateCoverPage(companies, portfolioSummary, timestamp, useCase)}
    ${multi ? this.generatePortfolioPage(portfolioSummary, companies) : ''}
    ${companies.map((c, i) => this.generateCompanyBriefing(c, useCase, i > 0 || multi)).join('')}
    ${this.generateAppendix()}
  </div>
</body>
</html>`;
  }

  getReportCSS() {
    return `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
        color: #101623;
        font-size: 11pt;
        line-height: 1.45;
        background: #fff;
      }
      .page-break { page-break-before: always; }
      .section-block { page-break-before: always; }
      table.data { page-break-inside: avoid; }
      .label {
        font-size: 8pt;
        font-weight: 700;
        letter-spacing: 0.07em;
        text-transform: uppercase;
        color: #6b7484;
      }
      .tone-low { color: #0f7b52; }
      .tone-medium { color: #9a6700; }
      .tone-high { color: #b42318; }
      .tone-neutral { color: #6b7484; }
      .num { font-variant-numeric: tabular-nums; }

      .cover {
        min-height: 88vh;
        display: flex;
        flex-direction: column;
        justify-content: center;
        border-left: 6px solid #1f4e79;
        padding: 40px 36px;
      }
      .cover-kicker { color: #1f4e79; font-size: 10pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 14px; }
      .cover h1 { font-size: 28pt; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 10px; }
      .cover-sub { font-size: 12pt; color: #3d4657; margin-bottom: 28px; max-width: 520px; }
      .cover-meta { font-size: 10pt; color: #6b7484; }
      .cover-meta div { margin-bottom: 4px; }
      .cover-companies { margin-top: 28px; }
      .cover-companies li { list-style: none; padding: 4px 0; border-bottom: 1px solid #e4e7ec; font-size: 10.5pt; }

      .section { padding: 8px 0 18px; }
      .section-title { font-size: 14pt; font-weight: 700; margin-bottom: 14px; color: #101623; }

      .verdict {
        border: 1px solid #e4e7ec;
        border-radius: 6px;
        padding: 16px 18px;
        margin-bottom: 14px;
      }
      .identity { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 14px; gap: 12px; }
      .identity h2 { font-size: 14pt; font-weight: 700; }
      .identity-meta { font-size: 9.5pt; color: #6b7484; }
      .grid-6 {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 12px 16px;
        margin-bottom: 14px;
      }
      .stat-value { font-size: 13pt; font-weight: 700; margin-top: 2px; }
      .stat-sentence { font-size: 9.5pt; color: #3d4657; margin-top: 3px; line-height: 1.4; }
      .stat-sub { font-size: 8pt; color: #6b7484; margin-top: 2px; }

      .decision {
        border-top: 1px solid #e4e7ec;
        padding-top: 12px;
        display: grid;
        grid-template-columns: 1.4fr 1fr;
        gap: 16px;
      }
      .decision-label { font-size: 13pt; font-weight: 700; margin: 4px 0 6px; }
      .decision-detail { font-size: 9.5pt; color: #3d4657; line-height: 1.45; }
      .decision-side-row { font-size: 9pt; color: #6b7484; margin-top: 8px; display: flex; justify-content: space-between; gap: 10px; }
      .decision-side-row span:last-child { color: #3d4657; text-align: right; }

      .callouts { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
      .callout {
        border: 1px solid #e4e7ec;
        border-radius: 4px;
        padding: 5px 9px;
        font-size: 9pt;
        color: #3d4657;
        background: #f7f8fa;
      }

      .brief {
        display: grid;
        grid-template-columns: 1fr 1fr 1fr;
        gap: 0;
        border: 1px solid #e4e7ec;
        border-radius: 6px;
        margin-bottom: 14px;
        overflow: hidden;
      }
      .brief-col { padding: 12px 14px; }
      .brief-col + .brief-col { border-left: 1px solid #e4e7ec; }
      .brief-col h3 { font-size: 8pt; font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase; color: #6b7484; margin-bottom: 8px; }
      .brief-col p { font-size: 9.5pt; color: #3d4657; line-height: 1.5; }
      .brief-col ul { list-style: none; }
      .brief-col li { font-size: 9pt; color: #3d4657; padding: 4px 0; border-bottom: 1px solid #eef0f4; line-height: 1.4; }
      .brief-col li:last-child { border-bottom: none; }
      .subhead { font-size: 8pt; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; margin: 8px 0 2px; }
      .subhead.inc { color: #9a6700; }
      .subhead.red { color: #0f7b52; }
      .now-action { font-size: 11pt; font-weight: 700; color: #101623; margin-bottom: 6px; }
      .kv { display: flex; justify-content: space-between; gap: 8px; padding: 4px 0; border-top: 1px solid #eef0f4; font-size: 9pt; }
      .kv span:first-child { color: #6b7484; }
      .kv span:last-child { color: #3d4657; text-align: right; }

      table.data { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9.5pt; }
      table.data th {
        text-align: left;
        font-size: 8pt;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: #6b7484;
        border-bottom: 1px solid #d3d8e0;
        padding: 5px 6px 5px 0;
      }
      table.data td {
        border-bottom: 1px solid #eef0f4;
        padding: 5px 6px 5px 0;
        color: #3d4657;
      }
      table.data th.r, table.data td.r { text-align: right; font-variant-numeric: tabular-nums; }
      table.data td.strong { color: #101623; font-weight: 600; }

      .block-title { font-size: 11pt; font-weight: 700; margin: 0 0 10px; }
      .note { font-size: 8.5pt; color: #6b7484; line-height: 1.4; margin-top: 4px; }
      .caveat {
        margin: 6px 0;
        padding: 7px 10px;
        background: #fdf3dc;
        border-left: 3px solid #9a6700;
        border-radius: 3px;
        font-size: 9pt;
        color: #3d4657;
      }
      .stack {
        display: flex;
        height: 18px;
        border-radius: 3px;
        overflow: hidden;
        margin: 6px 0 8px;
      }
      .stack-seg { display: flex; align-items: center; justify-content: center; color: #fff; font-size: 8pt; font-weight: 700; }
      .seg-low { background: #0f7b52; }
      .seg-medium { background: #9a6700; }
      .seg-high { background: #b42318; }
      .legend { font-size: 8.5pt; color: #6b7484; margin-bottom: 12px; }
      .appendix p { font-size: 9.5pt; color: #3d4657; margin-bottom: 8px; line-height: 1.5; }
      .disclaimer {
        margin-top: 18px;
        padding-top: 12px;
        border-top: 1px solid #e4e7ec;
        font-size: 8.5pt;
        color: #6b7484;
        line-height: 1.45;
      }
    `;
  }

  generateCoverPage(companies, portfolioSummary, timestamp, useCase) {
    const date = new Date(timestamp).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
    const lens = USE_CASE_LABELS[useCase] || USE_CASE_LABELS.vendor;
    const risk = portfolioSummary?.portfolioRisk || 'N/A';
    const title =
      companies.length === 1
        ? esc(companies[0].company.name)
        : `${companies.length}-Counterparty Portfolio`;

    return `
      <div class="cover">
        <div class="cover-kicker">Counterparty Financial Risk Intelligence</div>
        <h1>${title}</h1>
        <p class="cover-sub">Executive risk briefing for procurement, treasury, and governance decisions. Absolute risk band with internal trend versus the company&rsquo;s own history.</p>
        <div class="cover-meta">
          <div><strong>Analysis lens:</strong> ${esc(lens)}</div>
          <div><strong>Generated:</strong> ${esc(date)}</div>
          <div><strong>Companies:</strong> ${companies.length}${portfolioSummary?.portfolioRisk ? ` &nbsp;|&nbsp; <strong>Portfolio risk:</strong> ${esc(risk)}` : ''}</div>
        </div>
        ${
          companies.length <= 12
            ? `<ul class="cover-companies">${companies
                .map((c) => {
                  const r = riskFromZone(c.analysis.distressScore.riskZone);
                  return `<li><span class="tone-${r.tone}">${esc(r.label)}</span> &nbsp; ${esc(c.company.name)}${c.company.ticker ? ` (${esc(c.company.ticker)})` : ''}</li>`;
                })
                .join('')}</ul>`
            : ''
        }
      </div>
    `;
  }

  generatePortfolioPage(portfolioSummary, companies) {
    const { riskDistribution, portfolioRisk, recommendations, watchlist, methodologyNote } = portfolioSummary;
    const segments = [
      { tone: 'low', count: riskDistribution.safeZone.count, pct: riskDistribution.safeZone.percentage, label: 'Low' },
      { tone: 'medium', count: riskDistribution.greyZone.count, pct: riskDistribution.greyZone.percentage, label: 'Medium' },
      { tone: 'high', count: riskDistribution.distressZone.count, pct: riskDistribution.distressZone.percentage, label: 'High' }
    ];
    const tone =
      portfolioRisk === 'Low' ? 'low' : portfolioRisk === 'High' ? 'high' : portfolioRisk === 'Medium' ? 'medium' : 'neutral';

    const ranked = [...companies]
      .filter((c) => c.analysis.distressScore.altmanZScore != null)
      .sort((a, b) => a.analysis.distressScore.altmanZScore - b.analysis.distressScore.altmanZScore);

    return `
      <div class="section page-break">
        <h2 class="section-title">Portfolio Overview</h2>
        <p style="font-size:10.5pt;margin-bottom:12px;">
          <strong>${companies.length} companies</strong> &nbsp;|&nbsp;
          Portfolio risk <span class="tone-${tone}"><strong>${esc(portfolioRisk)}</strong></span>
          ${watchlist?.length ? ` &nbsp;|&nbsp; ${watchlist.length} on watchlist` : ''}
        </p>

        <div class="label">Risk distribution</div>
        <div class="stack">
          ${segments
            .filter((s) => s.count > 0)
            .map(
              (s) =>
                `<div class="stack-seg seg-${s.tone}" style="width:${Math.max(s.pct, 8)}%">${s.count}</div>`
            )
            .join('')}
        </div>
        <div class="legend">
          ${segments.map((s) => `${s.label}: ${s.count} (${Math.round(s.pct)}%)`).join(' &nbsp;·&nbsp; ')}
        </div>

        <div class="block-title">Companies ranked by score (weakest first)</div>
        <table class="data">
          <thead>
            <tr>
              <th>Company</th>
              <th class="r">Z-Score</th>
              <th>Risk</th>
              <th class="r">P(distress)</th>
            </tr>
          </thead>
          <tbody>
            ${ranked
              .map((c) => {
                const r = riskFromZone(c.analysis.distressScore.riskZone);
                const o = c.analysis.ohlsonScore?.probabilityOfDistress;
                return `<tr>
                  <td class="strong">${esc(c.company.name)}${c.company.ticker ? ` (${esc(c.company.ticker)})` : ''}</td>
                  <td class="r strong">${esc(c.analysis.distressScore.altmanZScore)}</td>
                  <td class="tone-${r.tone}">${esc(r.label)}</td>
                  <td class="r">${o != null ? `${esc(o)}%` : 'N/A'}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
        ${methodologyNote ? `<p class="note">${esc(methodologyNote)}</p>` : ''}

        ${
          recommendations?.length
            ? `<div class="block-title">Portfolio actions</div>
               <ul style="list-style:none;">${recommendations
                 .map(
                   (rec, i) =>
                     `<li style="padding:5px 0;border-bottom:1px solid #eef0f4;font-size:9.5pt;"><strong>${i + 1}.</strong> ${esc(rec)}</li>`
                 )
                 .join('')}</ul>`
            : ''
        }
      </div>
    `;
  }

  generateCompanyBriefing(companyData, useCase, pageBreak) {
    const { company, ratios, analysis, marketData } = companyData;
    const { distressScore, ohlsonScore, distressAgreement, trend, aiAnalysis, dataLineage, dataQuality, inputValidation } =
      analysis;
    const isPrivate = company.ownership === 'private';
    const risk = riskFromZone(distressScore.riskZone);
    const decision = businessDecision(distressScore.riskZone, useCase, aiAnalysis);
    const action = primaryAction(distressScore.riskZone, useCase, aiAnalysis);
    const strengths = aiAnalysis.strengths || [];
    const concerns = aiAnalysis.concerns || [];
    const firstNext = (aiAnalysis.mitigations?.nextSteps || [])[0];
    const driverNote = trendDriverNote(trend);

    const fiscalYear = fiscalYearOf(dataLineage?.financialPeriodEnd);
    const basis = [
      fiscalYear ? `FY${fiscalYear}` : null,
      dataLineage?.filingForm || (isPrivate ? 'user-supplied financials' : null)
    ]
      .filter(Boolean)
      .join(' ');

    const callouts = [];
    if (trend?.available) {
      const years = `${fiscalYearOf(trend.firstPeriod)}–${fiscalYearOf(trend.lastPeriod)}`;
      if (trend.overall === 'Deteriorating') {
        callouts.push(`Internal score trajectory deteriorated over ${years} (vs own history)`);
      } else if (trend.overall === 'Improving') {
        callouts.push(`Internal score trajectory improved over ${years} (vs own history)`);
      } else if (trend.overall === 'Stable') {
        callouts.push(`Internal score trajectory stable over ${years} (vs own history)`);
      }
    }
    if (ohlsonScore && ohlsonScore.oScore !== null) {
      callouts.push(`Distress probability ${String(ohlsonScore.band || '').toLowerCase()} at ${ohlsonScore.probabilityOfDistress}%`);
    }
    if (distressAgreement?.status && distressAgreement.status !== 'Indeterminate') {
      const agree = /agree/i.test(distressAgreement.status) && !/disagree/i.test(distressAgreement.status);
      callouts.push(agree ? 'Both distress models point the same way' : 'Distress models diverge — read the evidence');
    }

    const caveats = [];
    (dataLineage?.sourceCaveats || []).forEach((c) => caveats.push(c));
    (inputValidation?.warnings || []).forEach((w) => caveats.push(w));
    try {
      const marketAsOf = dataLineage?.marketAsOf ? new Date(dataLineage.marketAsOf) : null;
      const periodEnd = dataLineage?.financialPeriodEnd ? new Date(dataLineage.financialPeriodEnd) : null;
      if (marketAsOf && periodEnd && !Number.isNaN(marketAsOf) && !Number.isNaN(periodEnd)) {
        const diffDays = Math.abs(marketAsOf - periodEnd) / 86400000;
        if (diffDays > 183) {
          caveats.unshift(
            `Mixed vintage: annual statements (ended ${dataLineage.financialPeriodEnd}) paired with market data as-of ${dataLineage.marketAsOf}.`
          );
        }
      }
    } catch (_) {
      // ignore
    }

    return `
      <div class="section ${pageBreak ? 'page-break' : ''}">
        <div class="verdict">
          <div class="identity">
            <div>
              <h2>${esc(company.name)}${isPrivate ? ' <span style="font-size:8pt;background:#101623;color:#fff;padding:1px 6px;border-radius:3px;vertical-align:middle;">PRIVATE</span>' : ''}</h2>
              <div class="identity-meta">
                ${[company.ticker, company.industry].filter(Boolean).map(esc).join(' · ')}
                ${!isPrivate && marketData?.currentPrice != null ? ` · $${Number(marketData.currentPrice).toFixed(2)}` : ''}
              </div>
            </div>
            <div class="identity-meta num">${basis ? `Basis: ${esc(basis)}` : ''}</div>
          </div>

          <div class="grid-6">
            <div>
              <div class="label">Financial Risk</div>
              <div class="stat-value tone-${risk.tone}">${esc(risk.label)}</div>
              <div class="stat-sub">Absolute band</div>
            </div>
            <div>
              <div class="label">Internal Trend</div>
              <div class="stat-value">${trend?.available ? esc(trend.overall) : 'Single period'}</div>
              <div class="stat-sub">${
                trend?.available
                  ? `${fiscalYearOf(trend.firstPeriod)}–${fiscalYearOf(trend.lastPeriod)} · vs own history`
                  : ''
              }</div>
            </div>
            <div>
              <div class="label">Confidence</div>
              <div class="stat-value">${dataQuality ? esc(dataQuality.level) : 'N/A'}</div>
              <div class="stat-sub">${dataQuality ? `Data completeness ${dataQuality.score}%` : ''}</div>
            </div>
            <div>
              <div class="label">Monitoring</div>
              <div class="stat-value">${esc(cadenceFromZone(distressScore.riskZone))}</div>
              <div class="stat-sub">Suggested cadence</div>
            </div>
            <div>
              <div class="label">Primary Risk Driver</div>
              <div class="stat-sentence">${esc(concerns[0] || 'None identified')}</div>
            </div>
            <div>
              <div class="label">Primary Strength</div>
              <div class="stat-sentence">${esc(strengths[0] || 'None identified')}</div>
            </div>
          </div>

          <div class="decision">
            <div>
              <div class="label">${esc(decision.category)}</div>
              <div class="decision-label tone-${decision.tone}">${esc(decision.label)}</div>
              <div class="decision-detail">${esc(decision.detail)}</div>
            </div>
            <div>
              <div class="label">Recommended action</div>
              <div style="font-size:11pt;font-weight:700;margin:4px 0 6px;">${esc(action.text)}</div>
              ${action.reasoning ? `<div class="decision-detail">${esc(action.reasoning)}</div>` : ''}
            </div>
          </div>
        </div>

        ${
          callouts.length
            ? `<div class="callouts">${callouts.map((c) => `<span class="callout">${esc(c)}</span>`).join('')}</div>`
            : ''
        }

        <div class="brief">
          <div class="brief-col">
            <h3>Why</h3>
            ${driverNote ? `<p style="margin-bottom:8px;">${esc(driverNote)}</p>` : ''}
            ${
              concerns.length
                ? `<div class="subhead inc">Evidence increasing risk</div>
                   <ul>${concerns.map((item, i) => `<li><strong>${i + 1}.</strong> ${esc(item)}</li>`).join('')}</ul>`
                : ''
            }
            ${
              strengths.length
                ? `<div class="subhead red">Evidence reducing risk</div>
                   <ul>${strengths.map((item, i) => `<li><strong>${i + 1}.</strong> ${esc(item)}</li>`).join('')}</ul>`
                : ''
            }
          </div>
          <div class="brief-col">
            <h3>So What</h3>
            <p>${esc(aiAnalysis.executiveSummary || '')}</p>
          </div>
          <div class="brief-col">
            <h3>Now What</h3>
            <div class="now-action">${esc(action.text)}</div>
            ${action.reasoning ? `<p style="margin-bottom:8px;">${esc(action.reasoning)}</p>` : ''}
            <div class="kv"><span>Review cadence</span><span>${esc(cadenceFromZone(distressScore.riskZone))}</span></div>
            ${firstNext ? `<div class="kv"><span>First step</span><span>${esc(firstNext)}</span></div>` : ''}
          </div>
        </div>

        <div class="section-block">
          <div class="block-title">Supporting evidence</div>
          ${
            trend?.available
              ? `<div class="label">Internal multi-year trend</div>
                 <table class="data">
                   <thead>
                     <tr>
                       <th>Fiscal year</th>
                       <th class="r">Z-Score</th>
                       <th>Risk</th>
                       <th class="r">Net margin</th>
                       <th class="r">Current ratio</th>
                       <th class="r">Debt/Equity</th>
                     </tr>
                   </thead>
                   <tbody>
                     ${trend.periods
                       .map((p) => {
                         const pr = riskFromZone(p.riskZone);
                         return `<tr>
                           <td class="strong num">${esc(fiscalYearOf(p.fiscalDateEnding))}</td>
                           <td class="r strong">${p.zScore ?? 'N/A'}</td>
                           <td class="tone-${pr.tone}">${esc(pr.label)}</td>
                           <td class="r">${p.netMargin != null ? `${p.netMargin}%` : 'N/A'}</td>
                           <td class="r">${p.currentRatio ?? 'N/A'}</td>
                           <td class="r">${p.debtToEquity ?? 'N/A'}</td>
                         </tr>`;
                       })
                       .join('')}
                   </tbody>
                 </table>
                 <p class="note">${esc(trend.methodNote || '')} Internal trend is versus the company&rsquo;s own reported history.</p>`
              : `<p class="note">Multi-year trend unavailable — analysis reflects the latest reported period only.</p>`
          }
        </div>

        <div class="section-block">
          <div class="block-title">Scores &amp; ratios</div>
          <table class="data">
            <tbody>
              <tr><td>Altman Z-Score</td><td class="r strong tone-${risk.tone}">${distressScore.altmanZScore ?? 'N/A'}</td></tr>
              ${
                ohlsonScore && ohlsonScore.oScore !== null
                  ? `<tr><td>Distress probability</td><td class="r">${ohlsonScore.probabilityOfDistress}%</td></tr>`
                  : ''
              }
              ${distressAgreement ? `<tr><td>Model agreement</td><td class="r">${esc(distressAgreement.status)}</td></tr>` : ''}
              <tr><td>Current ratio</td><td class="r">${fmtNum(ratios.liquidity.currentRatio)}</td></tr>
              <tr><td>Quick ratio</td><td class="r">${fmtNum(ratios.liquidity.quickRatio)}</td></tr>
              <tr><td>Debt-to-equity</td><td class="r">${fmtNum(ratios.leverage.debtToEquity)}</td></tr>
              <tr><td>Interest coverage</td><td class="r">${ratios.leverage.interestCoverage == null ? 'N/A' : fmtNum(ratios.leverage.interestCoverage, 1, 'x')}</td></tr>
              <tr><td>Net margin</td><td class="r">${fmtNum(ratios.profitability.netMargin, 1, '%')}</td></tr>
              <tr><td>ROE</td><td class="r">${fmtNum(ratios.profitability.returnOnEquity, 1, '%')}</td></tr>
              <tr><td>ROA</td><td class="r">${fmtNum(ratios.profitability.returnOnAssets, 1, '%')}</td></tr>
            </tbody>
          </table>

          <div class="label" style="margin-top:14px;">Monitoring triggers</div>
          <table class="data">
            <thead>
              <tr><th>Metric</th><th class="r">Latest</th><th>Watch level</th></tr>
            </thead>
            <tbody>
              <tr>
                <td class="strong">Z-Score</td>
                <td class="r">${distressScore.altmanZScore ?? 'N/A'}</td>
                <td>${
                  distressScore.thresholds
                    ? `Watch below ${distressScore.thresholds.safe}; escalate below ${distressScore.thresholds.distress}`
                    : 'Watch on decline'
                }</td>
              </tr>
              <tr>
                <td class="strong">Current ratio</td>
                <td class="r">${fmtNum(ratios.liquidity.currentRatio)}</td>
                <td>Below 1.00, current liabilities exceed current assets</td>
              </tr>
              <tr>
                <td class="strong">Debt / Equity</td>
                <td class="r">${fmtNum(ratios.leverage.debtToEquity)}</td>
                <td>Sustained rise versus prior years</td>
              </tr>
              <tr>
                <td class="strong">Net margin</td>
                <td class="r">${fmtNum(ratios.profitability.netMargin, 1, '%')}</td>
                <td>Decline versus prior year</td>
              </tr>
            </tbody>
          </table>
        </div>

        ${
          (aiAnalysis.mitigations?.nextSteps || []).length
            ? `<div class="section-block">
                 <div class="block-title">Prioritized actions</div>
                 ${(aiAnalysis.mitigations.nextSteps || [])
                   .map(
                     (step, i) =>
                       `<div style="padding:5px 0;border-bottom:1px solid #eef0f4;font-size:9.5pt;page-break-inside:avoid;"><strong>Priority ${i + 1}</strong> — ${esc(step)}</div>`
                   )
                   .join('')}
               </div>`
            : ''
        }

        <div class="section-block">
          <div class="block-title">Methodology &amp; data sources</div>
          <table class="data">
            <tbody>
              <tr><td>Data as of</td><td class="r">${esc(dataLineage?.marketAsOf || analysis.calculationDate || 'N/A')}</td></tr>
              <tr><td>Statement period ended</td><td class="r">${esc(dataLineage?.financialPeriodEnd || 'N/A')}</td></tr>
              <tr><td>Sources</td><td class="r">${esc(formatSourcesLine(dataLineage?.financialDataSource, isPrivate ? null : dataLineage?.marketDataSource))}</td></tr>
              <tr><td>Scoring model</td><td class="r">${esc(dataLineage?.altmanFormulaVariant || distressScore.formulaLabel || distressScore.formula)}</td></tr>
              ${
                dataLineage?.filingForm
                  ? `<tr><td>Filing basis</td><td class="r">${esc(dataLineage.filingForm)}${dataLineage.accountingStandard ? ` (${esc(dataLineage.accountingStandard)})` : ''}${dataLineage.statementCurrency ? ` — ${esc(dataLineage.statementCurrency)}` : ''}</td></tr>`
                  : ''
              }
              ${dataQuality ? `<tr><td>Data completeness</td><td class="r">${esc(dataQuality.level)} (${dataQuality.score}%)</td></tr>` : ''}
              <tr><td>Narrative</td><td class="r">${aiAnalysis.isAIGenerated === false ? 'Deterministic, derived from reported figures' : 'Model-assisted, grounded to reported figures'}</td></tr>
              <tr><td>Trend basis</td><td class="r">Internal — change versus the company&rsquo;s own reported history</td></tr>
            </tbody>
          </table>
          ${caveats.map((c) => `<div class="caveat">${esc(c)}</div>`).join('')}
        </div>
      </div>
    `;
  }

  generateAppendix() {
    return `
      <div class="section page-break appendix">
        <h2 class="section-title">Methodology appendix</h2>
        <p><strong>Absolute risk</strong> is the current distress band from the applicable Altman variant (Safe / Grey / Distress), reported as Low / Medium / High for executive use.</p>
        <p><strong>Internal trend</strong> compares the earliest and latest available annual periods for this company only (up to five years), using a consistent book-equity Altman series. A company can show an internal deteriorating trend while remaining Low absolute risk.</p>
        <p><strong>Business decisions</strong> (Continue business / Enhanced monitoring / Reduce exposure, and persona equivalents) are presentation mappings from the risk band and analysis lens. They are decision-support, not automated credit policy.</p>
        <p><strong>Altman variants:</strong> Z (1968) public manufacturers; Z&prime; (1983) private manufacturers; Z&Prime; (1995) non-manufacturers. Thresholds and formula labels are disclosed per company.</p>
        <p><strong>Ohlson O-Score</strong> is reported as an independent second distress read. Adaptations for single-period data are disclosed where applied.</p>
        <div class="disclaimer">
          <p><strong>Disclaimer.</strong> This product provides decision-support only. It is not legal, tax, accounting, or investment advice. Analysis is based on third-party public data and stated assumptions and does not guarantee future performance. Users must independently verify figures and apply the output to their specific situation.</p>
        </div>
      </div>
    `;
  }

  getHeaderTemplate() {
    return `
      <div style="font-size:8px;color:#6b7484;width:100%;padding:0 28px;font-family:Helvetica,Arial,sans-serif;">
        Counterparty Risk Briefing
      </div>
    `;
  }

  getFooterTemplate() {
    return `
      <div style="font-size:8px;color:#6b7484;width:100%;padding:0 28px;font-family:Helvetica,Arial,sans-serif;display:flex;justify-content:space-between;">
        <span>Decision-support only — not investment advice</span>
        <span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
      </div>
    `;
  }

  async cleanup() {
    if (this.browserInstance) {
      await this.browserInstance.close();
      this.browserInstance = null;
    }
  }
}

module.exports = new ReportGeneratorService();
