/**
 * AI Analysis Service
 *
 * Generates the narrative layer on top of deterministic metrics.
 *
 * Engineering policy:
 *  - Model pinned via OPENAI_MODEL (default gpt-4o). Temperature 0.2 for consistency.
 *  - Strict JSON via response_format: json_object, with one retry on parse failure.
 *  - AI bullets must reference specific figures from the payload (enforced by prompt).
 *  - Every output is labeled isAIGenerated so UI/PDF can separate calculated vs generated.
 *
 * Product policy (per scope.md):
 *  - Corporate personas (vendor | subsidiary | ma_private) are the default framing:
 *    risk tier + monitor/escalate/diligence language and structured mitigations.
 *  - Buy/Hold/Sell/Avoid labels only in explicit investor mode.
 */

const OpenAI = require('openai');

const USE_CASES = {
  vendor: {
    label: 'Vendor / supplier risk',
    framing:
      'The reader is a procurement or treasury team assessing a counterparty that supplies goods or services. ' +
      'Emphasize solvency, liquidity runway, and supply-continuity risk. Mitigations should cover dual sourcing, ' +
      'safety stock, contract and payment terms, and escalation paths.',
    steeringByZone: {
      'Safe Zone': 'Monitor',
      'Grey Zone': 'Escalate / Engage counterparty',
      'Distress Zone': 'Diligence deep-dive / De-risk supply'
    }
  },
  subsidiary: {
    label: 'Subsidiary monitoring',
    framing:
      'The reader is a group finance or board function grading an internal entity. Emphasize comparability, ' +
      'period-over-period deterioration, and governance. Mitigations should cover intercompany support, ' +
      'dividend/cash-sweep policy, refinancing or guarantees, and remediation plans.',
    steeringByZone: {
      'Safe Zone': 'Standard oversight',
      'Grey Zone': 'Enhanced monitoring / Management attention',
      'Distress Zone': 'Board escalation / Remediation plan'
    }
  },
  ma_private: {
    label: 'M&A / private target triage',
    framing:
      'The reader is a corporate development team triaging an acquisition target. Do NOT give price or buy/sell views. ' +
      'Emphasize normalization questions (EBITDA adjustments, net working capital, debt-like items, related-party exposure) ' +
      'and generate concrete diligence questions for management and QoE providers.',
    steeringByZone: {
      'Safe Zone': 'Proceed to diligence',
      'Grey Zone': 'Conditional — targeted diligence first',
      'Distress Zone': 'High caution — restructuring expertise required'
    }
  },
  investor: {
    label: 'Investor / allocator',
    framing:
      'The reader is an investor. Classic Buy/Hold/Sell/Avoid framing is acceptable in this mode only.',
    steeringByZone: {
      'Safe Zone': 'Monitor',
      'Grey Zone': 'Hold / Monitor',
      'Distress Zone': 'Reduce / Avoid'
    }
  }
};

const DEFAULT_USE_CASE = 'vendor';

/** Null-safe number formatting for prompt construction and fallback text. */
function fmt(value, decimals = 2, suffix = '') {
  if (value === null || value === undefined || Number.isNaN(value)) return 'N/A';
  return `${Number(value).toFixed(decimals)}${suffix}`;
}

class AIAnalysisService {
  constructor() {
    this.model = process.env.OPENAI_MODEL || 'gpt-4o';
    if (!process.env.OPENAI_API_KEY) {
      console.warn('OpenAI API key not configured. AI analysis will use the deterministic fallback engine.');
      this.openai = null;
    } else {
      this.openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
  }

  resolveUseCase(useCase) {
    return USE_CASES[useCase] ? useCase : DEFAULT_USE_CASE;
  }

  /**
   * Generate comprehensive analysis for a company.
   * @param {Object} companyData - { company, ratios, distressScore, ohlsonScore, distressAgreement, marketData, useCase, ownership }
   */
  async generateCompanyAnalysis(companyData) {
    const useCase = this.resolveUseCase(companyData.useCase);
    const enriched = { ...companyData, useCase };

    try {
      if (this.openai) {
        return await this.generateOpenAIAnalysis(enriched);
      }
      return this.generateFallbackAnalysis(enriched);
    } catch (error) {
      console.error(`Error generating AI analysis for ${companyData.company?.ticker || companyData.company?.name}:`, error.message);
      return this.generateFallbackAnalysis(enriched);
    }
  }

  async generateOpenAIAnalysis(companyData, attempt = 1) {
    const prompt = this.buildAnalysisPrompt(companyData);
    const persona = USE_CASES[companyData.useCase];

    try {
      const completion = await this.openai.chat.completions.create({
        model: this.model,
        messages: [
          {
            role: 'system',
            content:
              'You are a senior credit and counterparty risk analyst with 25 years of experience across bulge-bracket ' +
              'investment banking credit committees. You write for corporate decision-makers (treasury, procurement, ' +
              'corporate development). Rules: (1) Every quantitative claim must cite a specific figure provided in the ' +
              'payload — never invent numbers. (2) If a metric is N/A, say so rather than guessing. (3) Output is ' +
              'decision-support, not investment advice. (4) Respond ONLY with valid JSON matching the requested schema. ' +
              `Persona context: ${persona.framing}`
          },
          { role: 'user', content: prompt }
        ],
        temperature: 0.2,
        max_tokens: 1600,
        response_format: { type: 'json_object' }
      });

      const raw = completion.choices[0].message.content;
      const parsed = this.parseAndValidate(raw, companyData);
      if (parsed) {
        return { ...parsed, isAIGenerated: true, model: this.model, useCase: companyData.useCase };
      }

      if (attempt < 2) {
        console.warn('AI response failed schema validation; retrying once.');
        return await this.generateOpenAIAnalysis(companyData, attempt + 1);
      }
      console.warn('AI response failed schema validation twice; using deterministic fallback.');
      return this.generateFallbackAnalysis(companyData);
    } catch (error) {
      console.error('OpenAI API error:', error.message);
      return this.generateFallbackAnalysis(companyData);
    }
  }

  buildAnalysisPrompt(companyData) {
    const { company, ratios, distressScore, ohlsonScore, distressAgreement, trend, marketData, ownership } = companyData;
    const persona = USE_CASES[companyData.useCase];
    const isPrivate = ownership === 'private' || company.ownership === 'private';

    const trendBlock = trend && trend.available
      ? `MULTI-PERIOD TREND (calculated, ${trend.yearsCovered} annual periods ${String(trend.firstPeriod).slice(0, 4)}–${String(trend.lastPeriod).slice(0, 4)}):
- Overall trajectory: ${trend.overall}
- Z-Score direction: ${trend.directions.zScore} (${trend.periods[0].zScore} → ${trend.periods[trend.periods.length - 1].zScore})
- Revenue: ${trend.directions.revenue}; Net margin: ${trend.directions.netMargin}; Leverage: ${trend.directions.leverage}; Liquidity: ${trend.directions.liquidity}
- Note: ${trend.methodNote}`
      : 'MULTI-PERIOD TREND: Not available — single period only. Do not speculate about trajectory.';

    const marketBlock = isPrivate
      ? 'MARKET DATA: Not applicable — private company (no listed equity).'
      : `MARKET DATA:
- Market Cap: ${marketData?.marketCap ? '$' + (marketData.marketCap / 1e9).toFixed(1) + 'B' : 'N/A'}
- Current Price: ${fmt(marketData?.currentPrice, 2)}
- Recent Change: ${fmt(marketData?.changePercent, 2, '%')}
- P/E: ${fmt(ratios.market?.priceToEarnings, 1)}`;

    const ohlsonBlock = ohlsonScore && ohlsonScore.oScore !== null
      ? `OHLSON O-SCORE (independent second distress model):
- O-Score: ${ohlsonScore.oScore}
- Modeled probability of distress: ${ohlsonScore.probabilityOfDistress}% (${ohlsonScore.band} band)
- Model adaptations: ${ohlsonScore.adaptations.join('; ')}
- Cross-model agreement: ${distressAgreement?.status || 'N/A'} — ${distressAgreement?.note || ''}`
      : 'OHLSON O-SCORE: Not calculable from available data.';

    return `
FINANCIAL RISK ANALYSIS REQUEST
Use case: ${persona.label}

Company: ${company.name}${company.ticker ? ` (${company.ticker})` : ''}
Ownership: ${isPrivate ? 'Private' : 'Public'}
Industry: ${company.industry || 'N/A'}
Sector: ${company.sector || 'N/A'}

ALTMAN Z-SCORE (primary distress model):
- Score: ${distressScore.altmanZScore ?? 'N/A'}
- Variant: ${distressScore.formulaLabel} (equity basis: ${distressScore.equityBasis || 'N/A'})
- Zone: ${distressScore.riskZone} (safe > ${distressScore.thresholds?.safe ?? 'N/A'}, distress < ${distressScore.thresholds?.distress ?? 'N/A'})
- Confidence: ${distressScore.confidence}

${ohlsonBlock}

${trendBlock}

KEY FINANCIAL RATIOS (values shown as N/A were not computable — do not invent them):
Liquidity: Current ${fmt(ratios.liquidity.currentRatio)}; Quick ${fmt(ratios.liquidity.quickRatio)}; Cash ${fmt(ratios.liquidity.cashRatio)}
Leverage: Debt/Equity ${fmt(ratios.leverage.debtToEquity)}; Debt/Assets ${fmt(ratios.leverage.debtToAssets)}; Interest Coverage ${fmt(ratios.leverage.interestCoverage, 1, 'x')}
Profitability: Gross Margin ${fmt(ratios.profitability.grossMargin, 1, '%')}; Operating Margin ${fmt(ratios.profitability.operatingMargin, 1, '%')}; Net Margin ${fmt(ratios.profitability.netMargin, 1, '%')}; ROA ${fmt(ratios.profitability.returnOnAssets, 1, '%')}; ROE ${fmt(ratios.profitability.returnOnEquity, 1, '%')}; ROIC ${fmt(ratios.profitability.returnOnInvestedCapital, 1, '%')}
Efficiency: Asset Turnover ${fmt(ratios.efficiency.assetTurnover)}; Receivables Turnover ${fmt(ratios.efficiency.receivablesTurnover, 1)}
Cash flow: OCF/Sales ${fmt(ratios.cashFlow.operatingCashFlowToSales)}; OCF/Current Liabilities ${fmt(ratios.cashFlow.cashFlowCoverage)}; OCF/Total Debt ${fmt(ratios.cashFlow.debtCoverage)}

${marketBlock}

Respond with JSON exactly matching this schema:
{
  "riskRating": "Low" | "Medium" | "High",
  "distressAssessment": "2-4 sentences synthesizing Altman AND Ohlson reads, noting agreement or divergence",
  "strengths": ["2-3 bullets, each citing a specific figure from above"],
  "concerns": ["2-3 bullets, each citing a specific figure from above"],
  "steering": "short action phrase appropriate to the ${persona.label} use case",
  "steeringReasoning": "1-2 sentence justification",
  "mitigations": {
    "liquidity": ["0-2 actionable items tied to the liquidity picture"],
    "leverage": ["0-2 actionable items tied to the leverage/solvency picture"],
    "earningsOperations": ["0-2 actionable items tied to profitability/operations"],
    "nextSteps": ["2-4 concrete next steps with the owning function in parentheses, e.g. '(Procurement)'"]
  },
  ${companyData.useCase === 'ma_private' ? '"diligenceQuestions": ["3-5 specific questions for management or QoE providers"],' : ''}
  ${companyData.useCase === 'investor' ? '"recommendation": "Buy" | "Hold" | "Sell" | "Avoid", "recommendationReasoning": "brief justification",' : ''}
  "executiveSummary": "one sentence a CFO could read aloud in a committee meeting"
}`;
  }

  /**
   * Parse the model's JSON response and validate the required fields.
   * Returns null when the response does not satisfy the schema.
   */
  parseAndValidate(raw, companyData) {
    try {
      const parsed = JSON.parse(raw);
      const validRatings = ['Low', 'Medium', 'High'];
      if (!validRatings.includes(parsed.riskRating)) return null;
      if (typeof parsed.distressAssessment !== 'string' || !parsed.distressAssessment) return null;
      if (!Array.isArray(parsed.strengths) || !Array.isArray(parsed.concerns)) return null;
      if (typeof parsed.executiveSummary !== 'string' || !parsed.executiveSummary) return null;

      const mitigations = parsed.mitigations || {};
      const normalizedMitigations = {
        liquidity: Array.isArray(mitigations.liquidity) ? mitigations.liquidity : [],
        leverage: Array.isArray(mitigations.leverage) ? mitigations.leverage : [],
        earningsOperations: Array.isArray(mitigations.earningsOperations) ? mitigations.earningsOperations : [],
        nextSteps: Array.isArray(mitigations.nextSteps) ? mitigations.nextSteps : []
      };

      const persona = USE_CASES[companyData.useCase];
      const result = {
        riskRating: parsed.riskRating,
        distressAssessment: parsed.distressAssessment,
        strengths: parsed.strengths.slice(0, 4),
        concerns: parsed.concerns.slice(0, 4),
        steering: parsed.steering || persona.steeringByZone[companyData.distressScore.riskZone] || 'Monitor',
        steeringReasoning: parsed.steeringReasoning || '',
        mitigations: normalizedMitigations,
        executiveSummary: parsed.executiveSummary
      };

      if (companyData.useCase === 'ma_private' && Array.isArray(parsed.diligenceQuestions)) {
        result.diligenceQuestions = parsed.diligenceQuestions.slice(0, 6);
      }
      if (companyData.useCase === 'investor') {
        const validRecs = ['Buy', 'Hold', 'Sell', 'Avoid'];
        result.recommendation = validRecs.includes(parsed.recommendation)
          ? parsed.recommendation
          : this.determineRecommendation(companyData.distressScore);
        result.recommendationReasoning = parsed.recommendationReasoning || '';
      }

      return result;
    } catch (error) {
      return null;
    }
  }

  /**
   * Deterministic fallback when AI is unavailable. Clearly labeled isAIGenerated: false.
   */
  generateFallbackAnalysis(companyData) {
    const { company, ratios, distressScore, ohlsonScore, distressAgreement, trend, marketData } = companyData;
    const useCase = this.resolveUseCase(companyData.useCase);
    const persona = USE_CASES[useCase];

    const riskRating = this.determineRiskRating(distressScore, ohlsonScore);
    const steering = persona.steeringByZone[distressScore.riskZone] || 'Monitor';

    let distressAssessment = this.generateDistressAssessment(distressScore, ohlsonScore, distressAgreement);
    if (trend && trend.available) {
      distressAssessment += ` Trend: ${trend.summary}`;
    }

    const result = {
      riskRating,
      distressAssessment,
      strengths: this.identifyStrengths(ratios, distressScore, marketData),
      concerns: this.identifyConcerns(ratios, distressScore, ohlsonScore, marketData),
      steering,
      steeringReasoning: `Rule-based mapping from ${distressScore.riskZone} under ${distressScore.formulaLabel || 'the applicable Altman variant'}.`,
      mitigations: this.generateFallbackMitigations(ratios, distressScore, useCase),
      executiveSummary: this.generateExecutiveSummary(company, distressScore, ratios),
      analysisText: 'Generated by the deterministic rules engine (AI unavailable or declined).',
      isAIGenerated: false,
      useCase
    };

    if (trend && trend.available && trend.overall === 'Deteriorating') {
      const firstZ = trend.periods[0].zScore;
      const lastZ = trend.periods[trend.periods.length - 1].zScore;
      result.concerns = [
        `Deteriorating multi-year trajectory: comparable Z-Score moved from ${firstZ} to ${lastZ} over ${trend.yearsCovered} periods`,
        ...result.concerns
      ].slice(0, 3);
    } else if (trend && trend.available && trend.overall === 'Improving') {
      const firstZ = trend.periods[0].zScore;
      const lastZ = trend.periods[trend.periods.length - 1].zScore;
      result.strengths = [
        `Improving multi-year trajectory: comparable Z-Score moved from ${firstZ} to ${lastZ} over ${trend.yearsCovered} periods`,
        ...result.strengths
      ].slice(0, 3);
    }

    if (useCase === 'investor') {
      result.recommendation = this.determineRecommendation(distressScore);
      result.recommendationReasoning = this.getRecommendationReasoning(distressScore);
    }
    if (useCase === 'ma_private') {
      result.diligenceQuestions = this.generateFallbackDiligenceQuestions(ratios, distressScore);
    }

    return result;
  }

  determineRiskRating(distressScore, ohlsonScore) {
    // Take the more conservative of the two model reads when both exist.
    const altmanRating =
      distressScore.riskZone === 'Safe Zone' ? 'Low' : distressScore.riskZone === 'Grey Zone' ? 'Medium' : 'High';
    if (!ohlsonScore || ohlsonScore.oScore === null) return altmanRating;

    const ohlsonRating = ohlsonScore.band === 'Low' ? 'Low' : ohlsonScore.band === 'Moderate' ? 'Medium' : 'High';
    const severity = { Low: 0, Medium: 1, High: 2 };
    return severity[ohlsonRating] > severity[altmanRating] ? ohlsonRating : altmanRating;
  }

  determineRecommendation(distressScore) {
    if (distressScore.riskZone === 'Safe Zone') {
      return distressScore.altmanZScore > 4.0 ? 'Buy' : 'Hold';
    }
    if (distressScore.riskZone === 'Grey Zone') return 'Hold';
    return distressScore.altmanZScore !== null && distressScore.altmanZScore < 1.0 ? 'Avoid' : 'Sell';
  }

  identifyStrengths(ratios, distressScore, marketData) {
    const strengths = [];

    if (distressScore.riskZone === 'Safe Zone' && distressScore.altmanZScore !== null) {
      strengths.push(`Strong financial stability with Altman Z-Score of ${distressScore.altmanZScore} (${distressScore.formulaLabel})`);
    }
    if (ratios.profitability.netMargin !== null && ratios.profitability.netMargin > 10) {
      strengths.push(`Healthy profitability with ${ratios.profitability.netMargin.toFixed(1)}% net margin`);
    }
    if (ratios.profitability.returnOnEquity !== null && ratios.profitability.returnOnEquity > 15) {
      strengths.push(`Strong ROE of ${ratios.profitability.returnOnEquity.toFixed(1)}% indicates efficient capital use`);
    }
    if (ratios.liquidity.currentRatio !== null && ratios.liquidity.currentRatio > 1.5) {
      strengths.push(`Solid liquidity position with current ratio of ${ratios.liquidity.currentRatio.toFixed(2)}`);
    }
    if (ratios.leverage.interestCoverage !== null && ratios.leverage.interestCoverage > 5) {
      strengths.push(`Comfortable debt service with ${ratios.leverage.interestCoverage.toFixed(1)}x interest coverage`);
    }
    if (ratios.cashFlow.cashFlowCoverage !== null && ratios.cashFlow.cashFlowCoverage > 0.5) {
      strengths.push(`Operating cash flow covers ${(ratios.cashFlow.cashFlowCoverage * 100).toFixed(0)}% of current liabilities`);
    }
    if (marketData?.changePercent > 0) {
      strengths.push(`Positive market momentum with ${marketData.changePercent.toFixed(1)}% recent gain`);
    }

    return strengths.slice(0, 3);
  }

  identifyConcerns(ratios, distressScore, ohlsonScore, marketData) {
    const concerns = [];

    if (distressScore.riskZone === 'Distress Zone') {
      concerns.push(`High bankruptcy risk indicated by Altman Z-Score of ${distressScore.altmanZScore} (${distressScore.formulaLabel})`);
    } else if (distressScore.riskZone === 'Grey Zone') {
      concerns.push(`Elevated financial risk requires monitoring (Z-Score: ${distressScore.altmanZScore}, ${distressScore.formulaLabel})`);
    }
    if (ohlsonScore && ohlsonScore.band === 'High') {
      concerns.push(`Ohlson O-Score models a ${ohlsonScore.probabilityOfDistress}% probability of distress`);
    }
    if (ratios.liquidity.currentRatio !== null && ratios.liquidity.currentRatio < 1.0) {
      concerns.push(`Liquidity pressure with current ratio below 1.0 (${ratios.liquidity.currentRatio.toFixed(2)})`);
    }
    if (ratios.leverage.debtToEquity !== null && ratios.leverage.debtToEquity > 2.0) {
      concerns.push(`High leverage with debt-to-equity of ${ratios.leverage.debtToEquity.toFixed(2)}`);
    }
    if (ratios.profitability.netMargin !== null && ratios.profitability.netMargin < 0) {
      concerns.push(`Unprofitable operations with ${ratios.profitability.netMargin.toFixed(1)}% net margin`);
    }
    if (ratios.leverage.interestCoverage !== null && ratios.leverage.interestCoverage < 2.5) {
      concerns.push(`Weak interest coverage (${ratios.leverage.interestCoverage.toFixed(1)}x) may signal debt-service strain`);
    }
    if (marketData?.changePercent < -5) {
      concerns.push(`Market decline of ${Math.abs(marketData.changePercent).toFixed(1)}% indicates investor concern`);
    }

    return concerns.slice(0, 3);
  }

  generateDistressAssessment(distressScore, ohlsonScore, distressAgreement) {
    const zScore = distressScore.altmanZScore;
    const zone = distressScore.riskZone;
    let base;

    if (zone === 'Safe Zone') {
      base = `The company demonstrates sound financial health with an Altman Z-Score of ${zScore} under ${distressScore.formulaLabel}, indicating low modeled probability of failure over the next two years.`;
    } else if (zone === 'Grey Zone') {
      base = `The company shows moderate financial stress with an Altman Z-Score of ${zScore} under ${distressScore.formulaLabel}. Not in immediate distress, but deterioration should be monitored closely.`;
    } else if (zone === 'Distress Zone') {
      base = `The company exhibits high financial distress with an Altman Z-Score of ${zScore} under ${distressScore.formulaLabel}, indicating elevated failure risk. Liquidity, debt maturity profile, and operational levers require immediate attention.`;
    } else {
      base = `The Altman Z-Score could not be calculated from available data; treat this assessment as incomplete.`;
    }

    if (ohlsonScore && ohlsonScore.oScore !== null) {
      base += ` The independent Ohlson O-Score models a ${ohlsonScore.probabilityOfDistress}% probability of distress (${ohlsonScore.band.toLowerCase()} band).`;
      if (distressAgreement) {
        base += ` Cross-model read: ${distressAgreement.status.toLowerCase()} — ${distressAgreement.note}.`;
      }
    }

    return base;
  }

  generateFallbackMitigations(ratios, distressScore, useCase) {
    const mitigations = { liquidity: [], leverage: [], earningsOperations: [], nextSteps: [] };

    if (ratios.liquidity.currentRatio !== null && ratios.liquidity.currentRatio < 1.2) {
      mitigations.liquidity.push('Assess near-term cash runway and committed credit facilities');
    }
    if (ratios.leverage.debtToEquity !== null && ratios.leverage.debtToEquity > 1.5) {
      mitigations.leverage.push('Review debt maturity wall and refinancing risk over the next 12-24 months');
    }
    if (ratios.profitability.operatingMargin !== null && ratios.profitability.operatingMargin < 5) {
      mitigations.earningsOperations.push('Probe margin sustainability and cost structure flexibility');
    }

    if (useCase === 'vendor') {
      if (distressScore.riskZone !== 'Safe Zone') {
        mitigations.nextSteps.push('Identify and qualify backup suppliers for critical inputs (Procurement)');
        mitigations.nextSteps.push('Review contract terms for early-warning covenants and exit rights (Legal)');
      }
      mitigations.nextSteps.push('Set quarterly re-screen cadence for this counterparty (Treasury)');
    } else if (useCase === 'subsidiary') {
      mitigations.nextSteps.push('Confirm entity reporting is on aligned fiscal periods for comparability (Group Finance)');
      if (distressScore.riskZone !== 'Safe Zone') {
        mitigations.nextSteps.push('Evaluate intercompany support or guarantee requirements (Treasury)');
      }
    } else if (useCase === 'ma_private') {
      mitigations.nextSteps.push('Commission quality-of-earnings review before proceeding (Corp Dev)');
      mitigations.nextSteps.push('Request audited statements and management accounts for the last 3 fiscal years (Corp Dev)');
    } else {
      mitigations.nextSteps.push('Re-run analysis after next reporting period to track trajectory');
    }

    return mitigations;
  }

  generateFallbackDiligenceQuestions(ratios, distressScore) {
    const questions = [
      'What normalizing adjustments (one-offs, owner compensation, related-party transactions) apply to reported EBITDA?',
      'Are there debt-like items (earn-outs, deferred consideration, operating leases, unfunded pensions) not visible on the balance sheet?',
      'What is the normalized net working capital requirement across the seasonal cycle?'
    ];
    if (ratios.liquidity.currentRatio !== null && ratios.liquidity.currentRatio < 1.2) {
      questions.push('How is the company funding its working capital cycle given the current ratio below 1.2?');
    }
    if (distressScore.riskZone !== 'Safe Zone') {
      questions.push('What covenant headroom exists on existing facilities, and are any waivers currently in place?');
    }
    return questions.slice(0, 5);
  }

  getRecommendationReasoning(distressScore) {
    if (distressScore.riskZone === 'Safe Zone') {
      return 'Strong financial fundamentals and low modeled bankruptcy risk';
    }
    if (distressScore.riskZone === 'Grey Zone') {
      return 'Mixed indicators require a cautious approach and continued monitoring';
    }
    return 'High modeled distress risk argues against exposure at current information levels';
  }

  generateExecutiveSummary(company, distressScore, ratios) {
    const netMargin = ratios.profitability.netMargin;
    const zone = distressScore.riskZone;

    if (zone === 'Safe Zone' && netMargin !== null && netMargin > 10) {
      return `${company.name} demonstrates strong financial health with solid profitability and low modeled failure risk.`;
    }
    if (zone === 'Safe Zone') {
      return `${company.name} maintains sound financial stability; profitability warrants routine monitoring.`;
    }
    if (zone === 'Grey Zone') {
      return `${company.name} requires enhanced monitoring due to elevated financial risk indicators.`;
    }
    if (zone === 'Distress Zone') {
      return `${company.name} shows significant financial distress requiring immediate review and mitigation planning.`;
    }
    return `${company.name} could not be fully scored; treat results as a preliminary screen only.`;
  }

  /**
   * Portfolio-level analysis.
   *
   * Methodology note: Z-Scores computed under different Altman variants are NOT
   * comparable, so no cross-formula average is produced. Statistics are reported
   * per formula cohort, plus a distribution and a worst-N watchlist.
   */
  async generatePortfolioAnalysis(companies, useCase = DEFAULT_USE_CASE) {
    const totalCompanies = companies.length;
    const riskDistribution = { 'Safe Zone': 0, 'Grey Zone': 0, 'Distress Zone': 0, Unknown: 0 };

    const cohorts = {};
    const scored = [];

    companies.forEach((entry) => {
      const ds = entry.analysis?.distressScore;
      const zone = ds?.riskZone || 'Unknown';
      if (riskDistribution[zone] !== undefined) riskDistribution[zone]++;
      else riskDistribution.Unknown++;

      if (ds && ds.altmanZScore !== null && ds.formula) {
        if (!cohorts[ds.formula]) {
          cohorts[ds.formula] = { formula: ds.formula, formulaLabel: ds.formulaLabel, scores: [] };
        }
        cohorts[ds.formula].scores.push(ds.altmanZScore);
        scored.push({
          name: entry.company?.name || entry.company,
          ticker: entry.company?.ticker || null,
          zScore: ds.altmanZScore,
          riskZone: zone,
          formulaLabel: ds.formulaLabel,
          ohlsonProbability: entry.analysis?.ohlsonScore?.probabilityOfDistress ?? null
        });
      }
    });

    const cohortStats = Object.values(cohorts).map((cohort) => {
      const sorted = [...cohort.scores].sort((a, b) => a - b);
      const median =
        sorted.length % 2 === 1
          ? sorted[(sorted.length - 1) / 2]
          : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
      return {
        formula: cohort.formula,
        formulaLabel: cohort.formulaLabel,
        count: cohort.scores.length,
        medianZScore: Math.round(median * 100) / 100,
        minZScore: Math.round(sorted[0] * 100) / 100,
        maxZScore: Math.round(sorted[sorted.length - 1] * 100) / 100
      };
    });

    // Watchlist: worst names by zone severity, then by distance below the cohort safe threshold.
    const zoneSeverity = { 'Distress Zone': 2, 'Grey Zone': 1, 'Safe Zone': 0 };
    const watchlist = scored
      .filter((c) => c.riskZone !== 'Safe Zone')
      .sort((a, b) => (zoneSeverity[b.riskZone] - zoneSeverity[a.riskZone]) || (a.zScore - b.zScore))
      .slice(0, 5);

    const portfolioRisk = this.assessPortfolioRisk(riskDistribution, totalCompanies);

    return {
      totalCompanies,
      useCase,
      riskDistribution: {
        safeZone: {
          count: riskDistribution['Safe Zone'],
          percentage: Math.round((riskDistribution['Safe Zone'] / totalCompanies) * 100)
        },
        greyZone: {
          count: riskDistribution['Grey Zone'],
          percentage: Math.round((riskDistribution['Grey Zone'] / totalCompanies) * 100)
        },
        distressZone: {
          count: riskDistribution['Distress Zone'],
          percentage: Math.round((riskDistribution['Distress Zone'] / totalCompanies) * 100)
        }
      },
      cohortStats,
      watchlist,
      methodologyNote:
        'Z-Scores from different Altman variants are not directly comparable; cohort statistics are reported per formula. No blended cross-formula average is produced.',
      portfolioRisk,
      recommendations: this.generatePortfolioRecommendations(riskDistribution, totalCompanies, useCase),
      timestamp: new Date().toISOString()
    };
  }

  assessPortfolioRisk(riskDistribution, totalCompanies) {
    const distressPercentage = (riskDistribution['Distress Zone'] / totalCompanies) * 100;
    const greyPercentage = (riskDistribution['Grey Zone'] / totalCompanies) * 100;

    if (distressPercentage > 25) return 'High';
    if (distressPercentage > 10 || greyPercentage > 50) return 'Medium';
    return 'Low';
  }

  generatePortfolioRecommendations(riskDistribution, totalCompanies, useCase) {
    const recommendations = [];
    const distressPercentage = (riskDistribution['Distress Zone'] / totalCompanies) * 100;
    const safePercentage = (riskDistribution['Safe Zone'] / totalCompanies) * 100;

    if (useCase === 'vendor') {
      if (distressPercentage > 0) {
        recommendations.push('Prioritize continuity plans (dual sourcing, safety stock) for counterparties in the Distress Zone');
      }
      if (riskDistribution['Grey Zone'] > 0) {
        recommendations.push('Set enhanced monitoring cadence for Grey Zone suppliers and request updated financials');
      }
      if (safePercentage === 100) {
        recommendations.push('Portfolio shows no elevated counterparty risk at this screen; maintain annual re-screen cadence');
      }
    } else if (useCase === 'subsidiary') {
      if (distressPercentage > 0) {
        recommendations.push('Escalate Distress Zone entities to board-level remediation review');
      }
      recommendations.push('Confirm all entities are graded on aligned fiscal periods before cross-entity comparison');
    } else if (useCase === 'ma_private') {
      recommendations.push('Treat this screen as triage only — commission quality-of-earnings work before valuation discussions');
    } else {
      if (distressPercentage > 15) {
        recommendations.push('Consider reducing exposure to names in the Distress Zone');
      }
      if (safePercentage > 80) {
        recommendations.push('Portfolio shows strong financial stability across holdings');
      }
    }

    if (riskDistribution['Grey Zone'] > totalCompanies * 0.3) {
      recommendations.push('A large share of the portfolio sits in the Grey Zone — schedule a follow-up screen next quarter to detect deterioration');
    }

    return recommendations;
  }
}

module.exports = new AIAnalysisService();
