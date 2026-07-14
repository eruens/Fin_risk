import React from 'react';
import {
  RiskDot,
  Stat,
  riskFromZone,
  trendGlyph,
  fiscalYearOf,
  cadenceFromZone
} from './primitives';
import { primaryAction, businessDecision } from './decisionMapping';

/**
 * Layer 1 — Executive Verdict.
 * Absolute risk + internal trend (own history only — not peer-relative).
 */
const VerdictBand = ({ company, useCase }) => {
  const { company: companyInfo, marketData, analysis } = company;
  const { distressScore, trend, aiAnalysis, dataQuality, dataLineage } = analysis;

  const risk = riskFromZone(distressScore.riskZone);
  const trendInfo = trend && trend.available ? trendGlyph(trend.overall) : null;
  const isPrivate = companyInfo.ownership === 'private';

  const primaryStrength = (aiAnalysis.strengths || [])[0] || 'None identified';
  const primaryConcern = (aiAnalysis.concerns || [])[0] || 'None identified';
  const action = primaryAction(distressScore.riskZone, useCase, aiAnalysis);
  const decision = businessDecision(distressScore.riskZone, useCase, aiAnalysis);

  const fiscalYear = fiscalYearOf(dataLineage?.financialPeriodEnd);
  const basis = [
    fiscalYear ? `FY${fiscalYear}` : null,
    dataLineage?.filingForm || (isPrivate ? 'user-supplied financials' : null)
  ]
    .filter(Boolean)
    .join(' ');

  const priceText =
    !isPrivate && marketData && marketData.currentPrice != null
      ? `$${Number(marketData.currentPrice).toFixed(2)}${
          marketData.changePercent != null
            ? ` (${marketData.changePercent >= 0 ? '+' : ''}${Number(marketData.changePercent).toFixed(2)}%)`
            : ''
        }`
      : null;

  return (
    <div className="fr-verdict">
      <div className="fr-verdict-topline">
        <div className="fr-verdict-identity">
          <h3 className="fr-verdict-name">{companyInfo.name}</h3>
          <span className="fr-verdict-meta">
            {[companyInfo.ticker, companyInfo.industry, isPrivate ? 'Private' : null]
              .filter(Boolean)
              .join(' \u00b7 ')}
            {priceText ? ` \u00b7 ${priceText}` : ''}
          </span>
        </div>
        {basis ? <span className="fr-verdict-asof fr-num">Basis: {basis}</span> : null}
      </div>

      <div className="fr-verdict-grid">
        <Stat label="Financial Risk" sub="Absolute band">
          <div className={`fr-stat-display fr-text-${risk.tone}`}>
            <RiskDot tone={risk.tone} />
            {risk.label}
          </div>
        </Stat>

        <Stat
          label="Internal Trend"
          sub={
            trend && trend.available
              ? `${fiscalYearOf(trend.firstPeriod)}\u2013${fiscalYearOf(trend.lastPeriod)} · vs own history`
              : 'Single period'
          }
        >
          <div className="fr-stat-value">
            {trendInfo ? (
              <>
                <span className={`fr-text-${trendInfo.tone}`} aria-hidden="true">
                  {trendInfo.glyph}
                </span>
                {trend.overall}
              </>
            ) : (
              'N/A'
            )}
          </div>
        </Stat>

        <Stat
          label="Confidence"
          sub={dataQuality ? `Data completeness ${dataQuality.score}%` : null}
        >
          <div className="fr-stat-value">{dataQuality ? dataQuality.level : 'N/A'}</div>
        </Stat>

        <Stat label="Monitoring" sub="Suggested cadence">
          <div className="fr-stat-value">{cadenceFromZone(distressScore.riskZone)}</div>
        </Stat>

        <Stat label="Primary Risk Driver">
          <div className="fr-stat-sentence">{primaryConcern}</div>
        </Stat>

        <Stat label="Primary Strength">
          <div className="fr-stat-sentence">{primaryStrength}</div>
        </Stat>
      </div>

      <div className="fr-decision-panel">
        <div className="fr-decision-main">
          <span className="fr-label">{decision.category}</span>
          <div className={`fr-decision-label fr-text-${decision.tone}`}>
            <RiskDot tone={decision.tone} />
            {decision.label}
          </div>
          <p className="fr-decision-detail">{decision.detail}</p>
        </div>
        <div className="fr-decision-side">
          <span className="fr-label">Recommended action</span>
          <div className="fr-verdict-action-text">{action.text}</div>
        </div>
      </div>
    </div>
  );
};

export default VerdictBand;
