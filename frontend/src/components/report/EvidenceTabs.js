import React, { useState } from 'react';
import TrendPanel from './TrendPanel';
import {
  formatNumber,
  formatPercent,
  riskFromZone,
  toneFromOhlsonBand,
  cadenceFromZone,
  latestDirection
} from './primitives';

/**
 * Supporting evidence, tabbed: Trend (chart-first), Scores & Ratios,
 * Monitoring (what to watch), and Actions (prioritized).
 * Watch levels shown are either reported by the scoring engine
 * (Altman thresholds) or accounting identities — never invented.
 */
const EvidenceTabs = ({ company }) => {
  const { ratios, analysis } = company;
  const { distressScore, ohlsonScore, distressAgreement, trend, aiAnalysis } = analysis;

  const mitigations = aiAnalysis.mitigations || {};
  const nextSteps = mitigations.nextSteps || [];
  const supportGroups = [
    { key: 'liquidity', title: 'Liquidity', items: mitigations.liquidity || [] },
    { key: 'leverage', title: 'Leverage', items: mitigations.leverage || [] },
    { key: 'earningsOperations', title: 'Earnings & operations', items: mitigations.earningsOperations || [] }
  ].filter((group) => group.items.length > 0);
  const diligenceQuestions = aiAnalysis.diligenceQuestions || [];
  const hasActions = nextSteps.length > 0 || supportGroups.length > 0 || diligenceQuestions.length > 0;

  const tabs = [
    { id: 'trend', label: 'Trend' },
    { id: 'ratios', label: 'Scores & Ratios' },
    { id: 'monitoring', label: 'Monitoring' },
    ...(hasActions ? [{ id: 'actions', label: 'Actions' }] : [])
  ];

  const [activeTab, setActiveTab] = useState('trend');
  const risk = riskFromZone(distressScore.riskZone);
  const periods = trend && trend.available ? trend.periods : [];

  const directionCell = (dir) => {
    if (!dir) return <span>{'\u2014'}</span>;
    return (
      <span className={`fr-trend-arrow fr-text-${dir.tone}`} aria-hidden="true">
        {dir.glyph}
      </span>
    );
  };

  const monitoringRows = [
    {
      metric: 'Z-Score',
      latest: distressScore.altmanZScore ?? 'N/A',
      dir: latestDirection(periods, 'zScore', true),
      watch: distressScore.thresholds
        ? `Watch below ${distressScore.thresholds.safe}; escalate below ${distressScore.thresholds.distress}`
        : 'Watch on decline'
    },
    {
      metric: 'Current ratio',
      latest: formatNumber(ratios.liquidity.currentRatio),
      dir: latestDirection(periods, 'currentRatio', true),
      watch: 'Below 1.00, current liabilities exceed current assets'
    },
    {
      metric: 'Debt / Equity',
      latest: formatNumber(ratios.leverage.debtToEquity),
      dir: latestDirection(periods, 'debtToEquity', false),
      watch: 'Sustained rise versus prior years'
    },
    {
      metric: 'Net margin',
      latest: formatPercent(ratios.profitability.netMargin),
      dir: latestDirection(periods, 'netMargin', true),
      watch: 'Decline versus prior year'
    }
  ];

  return (
    <div>
      <div className="fr-tabs" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'trend' && (
        <TrendPanel trend={trend} thresholds={distressScore.thresholds} riskZone={distressScore.riskZone} />
      )}

      {activeTab === 'ratios' && (
        <div>
          <div className="fr-ratio-grid">
            <div className="fr-ratio-group">
              <h5>Distress scores</h5>
              <div className="fr-ratio-row">
                <span>Altman Z-Score</span>
                <span className={`fr-num fr-text-${risk.tone}`}>
                  {distressScore.altmanZScore ?? 'N/A'}
                </span>
              </div>
              {ohlsonScore && ohlsonScore.oScore !== null && (
                <div className="fr-ratio-row">
                  <span>Distress probability</span>
                  <span className={`fr-num fr-text-${toneFromOhlsonBand(ohlsonScore.band)}`}>
                    {ohlsonScore.probabilityOfDistress}%
                  </span>
                </div>
              )}
              {distressAgreement && (
                <div className="fr-ratio-row">
                  <span>Model agreement</span>
                  <span>{distressAgreement.status}</span>
                </div>
              )}
            </div>

            <div className="fr-ratio-group">
              <h5>Liquidity</h5>
              <div className="fr-ratio-row">
                <span>Current ratio</span>
                <span className="fr-num">{formatNumber(ratios.liquidity.currentRatio)}</span>
              </div>
              <div className="fr-ratio-row">
                <span>Quick ratio</span>
                <span className="fr-num">{formatNumber(ratios.liquidity.quickRatio)}</span>
              </div>
            </div>

            <div className="fr-ratio-group">
              <h5>Leverage</h5>
              <div className="fr-ratio-row">
                <span>Debt-to-equity</span>
                <span className="fr-num">{formatNumber(ratios.leverage.debtToEquity)}</span>
              </div>
              <div className="fr-ratio-row">
                <span>Interest coverage</span>
                <span className="fr-num">
                  {ratios.leverage.interestCoverage == null
                    ? 'N/A'
                    : `${formatNumber(ratios.leverage.interestCoverage, 1)}x`}
                </span>
              </div>
            </div>

            <div className="fr-ratio-group">
              <h5>Profitability</h5>
              <div className="fr-ratio-row">
                <span>Return on equity</span>
                <span className="fr-num">{formatPercent(ratios.profitability.returnOnEquity)}</span>
              </div>
              <div className="fr-ratio-row">
                <span>Return on assets</span>
                <span className="fr-num">{formatPercent(ratios.profitability.returnOnAssets)}</span>
              </div>
              <div className="fr-ratio-row">
                <span>Net margin</span>
                <span className="fr-num">{formatPercent(ratios.profitability.netMargin)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'monitoring' && (
        <div>
          <p className="fr-monitor-cadence">
            Suggested review cadence: <strong>{cadenceFromZone(distressScore.riskZone)}</strong>{' '}
            (based on the current risk band).
          </p>
          <div className="fr-table-wrap">
            <table className="fr-table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th className="fr-cell-num">Latest</th>
                  <th>Direction</th>
                  <th>Watch level</th>
                </tr>
              </thead>
              <tbody>
                {monitoringRows.map((row) => (
                  <tr key={row.metric}>
                    <td className="fr-cell-strong">{row.metric}</td>
                    <td className="fr-cell-num fr-cell-strong">{row.latest}</td>
                    <td>{directionCell(row.dir)}</td>
                    <td>{row.watch}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {periods.length < 2 && (
            <p className="fr-method-note">
              Direction indicators require at least two reported periods.
            </p>
          )}
        </div>
      )}

      {activeTab === 'actions' && hasActions && (
        <div>
          {nextSteps.length > 0 && (
            <div style={{ marginBottom: supportGroups.length > 0 ? '1rem' : 0 }}>
              {nextSteps.map((step, index) => (
                <div key={index} className="fr-priority">
                  <span className="fr-priority-badge">Priority {index + 1}</span>
                  <span className="fr-priority-text">{step}</span>
                </div>
              ))}
            </div>
          )}

          {supportGroups.length > 0 && (
            <div className="fr-actions-grid">
              {supportGroups.map((group) => (
                <div key={group.key} className="fr-actions-group">
                  <h5>{group.title}</h5>
                  <ul>
                    {group.items.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {diligenceQuestions.length > 0 && (
            <div className="fr-actions-group">
              <h5>Diligence questions</h5>
              <ul>
                {diligenceQuestions.map((question, index) => (
                  <li key={index} className="fr-num">
                    {index + 1}. {question}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default EvidenceTabs;
