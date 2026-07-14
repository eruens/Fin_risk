import React, { useState } from 'react';
import { 
  ChevronDown, 
  ChevronUp, 
  Star, 
  Building, 
  Activity,
  DollarSign,
  Percent
} from 'lucide-react';
import { formatSourcesLine } from './report/sourceLabels';

const CompanyCard = ({ 
  company, 
  onClick, 
  formatCurrency, 
  getRiskIcon, 
  getPriceChangeIcon, 
  getRecommendationColor,
  viewMode
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  
  const { company: companyInfo, ratios, marketData, analysis } = company;
  const { distressScore, ohlsonScore, distressAgreement, trend, aiAnalysis } = analysis;
  const isPrivate = companyInfo.ownership === 'private';

  const getTrendBadgeClass = (overall) => {
    switch (overall) {
      case 'Improving':
        return 'trend-improving';
      case 'Deteriorating':
        return 'trend-deteriorating';
      default:
        return 'trend-stable';
    }
  };

  const zoneClassName = (riskZone) => {
    switch (riskZone) {
      case 'Safe Zone':
        return 'risk-safe';
      case 'Grey Zone':
        return 'risk-grey';
      case 'Distress Zone':
        return 'risk-distress';
      default:
        return 'text-neutral-600';
    }
  };

  const getCorporateSteering = (riskZone) => {
    // Prefer the persona-aware steering produced by the analysis layer.
    if (aiAnalysis.steering) {
      return { label: aiAnalysis.steering, className: zoneClassName(riskZone) };
    }
    switch (riskZone) {
      case 'Safe Zone':
        return { label: 'Monitor', className: 'risk-safe' };
      case 'Grey Zone':
        return { label: 'Escalate / Engage counterparty', className: 'risk-grey' };
      case 'Distress Zone':
        return { label: 'Diligence deep-dive / De-risk', className: 'risk-distress' };
      default:
        return { label: 'N/A', className: 'text-neutral-600' };
    }
  };

  const getOhlsonBandClass = (band) => {
    switch (band) {
      case 'Low':
        return 'risk-safe';
      case 'Moderate':
        return 'risk-grey';
      case 'High':
        return 'risk-distress';
      default:
        return 'text-neutral-600';
    }
  };

  const mitigations = aiAnalysis.mitigations || null;
  const hasMitigations =
    mitigations &&
    ((mitigations.liquidity || []).length > 0 ||
      (mitigations.leverage || []).length > 0 ||
      (mitigations.earningsOperations || []).length > 0 ||
      (mitigations.nextSteps || []).length > 0);

  const parseDateOrNull = (v) => {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  const mixedVintageWarning = (() => {
    const marketAsOf = parseDateOrNull(analysis?.dataLineage?.marketAsOf);
    const financialPeriodEnd = parseDateOrNull(analysis?.dataLineage?.financialPeriodEnd);
    if (!marketAsOf || !financialPeriodEnd) return null;
    const diffMs = Math.abs(marketAsOf.getTime() - financialPeriodEnd.getTime());
    const diffDays = diffMs / (1000 * 60 * 60 * 24);
    // If annual statements are older than ~6 months relative to market “as-of”, call it mixed vintage.
    if (diffDays > 183) {
      return {
        financialPeriodEnd: analysis.dataLineage.financialPeriodEnd,
        marketAsOf: analysis.dataLineage.marketAsOf
      };
    }
    return null;
  })();

  const toggleExpanded = (e) => {
    e.stopPropagation();
    setIsExpanded(!isExpanded);
  };

  const getZScoreBadgeClass = (riskZone) => {
    switch (riskZone) {
      case 'Safe Zone':
        return 'badge-safe';
      case 'Grey Zone':
        return 'badge-grey';
      case 'Distress Zone':
        return 'badge-distress';
      default:
        return 'badge-neutral';
    }
  };

  const formatPercentage = (value) => {
    if (value === null || value === undefined) return 'N/A';
    return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
  };

  const formatRatio = (value, decimals = 2) => {
    if (value === null || value === undefined) return 'N/A';
    return value.toFixed(decimals);
  };

  const getProgressBarWidth = (value, max = 100) => {
    if (value === null || value === undefined) return 0;
    return Math.min((Math.abs(value) / max) * 100, 100);
  };

  return (
    <div className="company-card modern-card" onClick={onClick}>
      {/* Company Header */}
      <div className="company-header">
        <div className="company-info">
          <div className="company-name-section">
            <div className="company-icon-wrapper">
              <Building size={20} />
            </div>
            <div className="company-text">
              <h3 className="company-name">
                {companyInfo.name}
                {isPrivate && <span className="private-badge">PRIVATE</span>}
              </h3>
              <span className="company-ticker">
                {companyInfo.ticker ? `${companyInfo.ticker} • ` : ''}{companyInfo.industry || 'Not specified'}
              </span>
            </div>
          </div>
          
          <div className="company-actions">
            <button 
              className="favorite-btn modern-btn" 
              onClick={(e) => e.stopPropagation()}
              title="Add to favorites"
            >
              <Star size={16} />
            </button>
          </div>
        </div>

        {!isPrivate && marketData && (
          <div className="price-info">
            <div className="current-price">
              {formatCurrency(marketData.currentPrice)}
            </div>
            <div className="price-change">
              {getPriceChangeIcon(marketData.changePercent)}
              <span className={marketData.changePercent >= 0 ? 'text-safe' : 'text-distress'}>
                {formatPercentage(marketData.changePercent)} • Today
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Risk Assessment */}
      <div className="risk-assessment">
        <div className="risk-scores">
          <div className="z-score-section">
            <span className="score-label">Altman Z-Score</span>
            <div className={`z-score-badge ${getZScoreBadgeClass(distressScore.riskZone)}`}>
              {distressScore.altmanZScore ?? 'N/A'}
            </div>
            <span className="score-type">{distressScore.formulaLabel || distressScore.formula}</span>
          </div>

          {ohlsonScore && ohlsonScore.oScore !== null && (
            <div className="risk-level-section">
              <span className="score-label">Ohlson O-Score</span>
              <div className={`recommendation ${getOhlsonBandClass(ohlsonScore.band)}`}>
                {ohlsonScore.probabilityOfDistress}%
              </div>
              <span className="score-type">P(distress) — {ohlsonScore.band} band</span>
            </div>
          )}

          <div className="risk-level-section">
            <span className="score-label">Risk Level</span>
            <div className="risk-zone">
              {getRiskIcon(distressScore.riskZone)}
              <span className={`risk-${distressScore.riskZone.toLowerCase().replace(' zone', '').replace(' ', '')}`}>
                {distressScore.riskZone.replace(' Zone', '')}
              </span>
            </div>
            {distressAgreement && (
              <span className="score-type">Models {distressAgreement.status.toLowerCase()}</span>
            )}
          </div>

          <div className="recommendation-section">
            <span className="score-label">{viewMode === 'investor' ? 'Recommendation' : 'Corporate Steering'}</span>

            {viewMode === 'investor' && aiAnalysis.recommendation ? (
              <>
                <div className={`recommendation ${getRecommendationColor(aiAnalysis.recommendation)}`}>
                  {aiAnalysis.recommendation}
                </div>
                <span className="recommendation-reason">
                  {aiAnalysis.recommendationReasoning}
                </span>
              </>
            ) : (
              <>
                <div className={`recommendation ${getCorporateSteering(distressScore.riskZone).className}`}>
                  {getCorporateSteering(distressScore.riskZone).label}
                </div>
                <span className="recommendation-reason">
                  {aiAnalysis.steeringReasoning || ''}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Multi-period trend banner (calculated, not AI) */}
        {trend && trend.available && (
          <div className={`trend-banner ${getTrendBadgeClass(trend.overall)}`}>
            <span className="trend-label">{trend.overall} trend</span>
            <span className="trend-detail">{trend.summary}</span>
          </div>
        )}

        {/* Distress assessment narrative — explicitly labeled as calculated vs generated */}
        <div className="narrative-block">
          <span className={`narrative-badge ${aiAnalysis.isAIGenerated === false ? 'narrative-deterministic' : 'narrative-ai'}`}>
            {aiAnalysis.isAIGenerated === false ? 'Rules-based narrative' : 'AI-generated narrative'}
          </span>
          <p className="narrative-text">{aiAnalysis.distressAssessment}</p>
        </div>

        {/* Data lineage block for audit-friendly defensibility */}
        {analysis?.dataLineage && (
          <div className="lineage-block">
            {mixedVintageWarning && (
              <div className="lineage-warning">
                Mixed vintage: annual statements (ended {mixedVintageWarning.financialPeriodEnd}) paired with market data as-of {mixedVintageWarning.marketAsOf}.
              </div>
            )}
            <div className="lineage-row">
              <span className="lineage-label">Data as-of:</span>
              <span className="lineage-value">{analysis.dataLineage.marketAsOf || analysis.calculationDate || 'N/A'}</span>
            </div>
            <div className="lineage-row">
              <span className="lineage-label">Statement period ended:</span>
              <span className="lineage-value">{analysis.dataLineage.financialPeriodEnd || 'N/A'}</span>
            </div>
            <div className="lineage-row">
              <span className="lineage-label">Sources:</span>
              <span className="lineage-value">
                {formatSourcesLine(
                  analysis.dataLineage.financialDataSource,
                  analysis.dataLineage.marketDataSource
                )}
              </span>
            </div>
            <div className="lineage-row">
              <span className="lineage-label">Altman variant:</span>
              <span className="lineage-value">{analysis.dataLineage.altmanFormulaVariant || distressScore.formulaLabel || distressScore.formula}</span>
            </div>

            {analysis.dataLineage.ownership && (
              <div className="lineage-row">
                <span className="lineage-label">Ownership:</span>
                <span className="lineage-value">
                  {analysis.dataLineage.ownership === 'private' ? 'Private (user-supplied financials)' : 'Public (listed)'}
                  {analysis.dataLineage.dataMode === 'limited' ? ' — limited-data mode' : ''}
                </span>
              </div>
            )}

            {analysis.dataLineage.filingForm && (
              <div className="lineage-row">
                <span className="lineage-label">Filing basis:</span>
                <span className="lineage-value">
                  {analysis.dataLineage.filingForm}
                  {analysis.dataLineage.accountingStandard ? ` (${analysis.dataLineage.accountingStandard})` : ''}
                  {analysis.dataLineage.statementCurrency ? ` — reported in ${analysis.dataLineage.statementCurrency}` : ''}
                </span>
              </div>
            )}

            {analysis.dataQuality && (
              <div className="lineage-row">
                <span className="lineage-label">Data quality:</span>
                <span className="lineage-value">
                  {analysis.dataQuality.level} ({analysis.dataQuality.score}%)
                </span>
              </div>
            )}

            {analysis.dataLineage.sourceCaveats && analysis.dataLineage.sourceCaveats.length > 0 && (
              <div className="lineage-warning" style={{ marginTop: '8px', marginBottom: 0 }}>
                {analysis.dataLineage.sourceCaveats.map((caveat, index) => (
                  <div key={index}>• {caveat}</div>
                ))}
              </div>
            )}

            {analysis.inputValidation && analysis.inputValidation.warnings.length > 0 && (
              <div className="lineage-warning" style={{ marginTop: '8px', marginBottom: 0 }}>
                {analysis.inputValidation.warnings.map((warning, index) => (
                  <div key={index}>• {warning}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Financial Metrics Preview */}
      <div className="metrics-preview">
        <div className="metric-item">
          <span className="metric-label">Current Ratio</span>
          <div className="metric-value-container">
            <span className="metric-value">{formatRatio(ratios.liquidity.currentRatio)}</span>
            <div className="metric-bar">
              <div 
                className="metric-fill"
                style={{ width: `${getProgressBarWidth(ratios.liquidity.currentRatio * 50, 100)}%` }}
              ></div>
            </div>
            <span className="metric-percentage">{Math.round(getProgressBarWidth(ratios.liquidity.currentRatio * 50, 100))}%</span>
          </div>
        </div>

        <div className="metric-item">
          <span className="metric-label">ROE</span>
          <div className="metric-value-container">
            <span className="metric-value">{formatRatio(ratios.profitability.returnOnEquity)}%</span>
            <div className="metric-bar">
              <div 
                className="metric-fill"
                style={{ width: `${getProgressBarWidth(ratios.profitability.returnOnEquity, 30)}%` }}
              ></div>
            </div>
            <span className="metric-percentage">{Math.round(getProgressBarWidth(ratios.profitability.returnOnEquity, 30))}%</span>
          </div>
        </div>

        <div className="metric-item">
          <span className="metric-label">Debt/Equity</span>
          <div className="metric-value-container">
            <span className="metric-value">{formatRatio(ratios.leverage.debtToEquity)}</span>
            <div className="metric-bar">
              <div 
                className="metric-fill"
                style={{ width: `${getProgressBarWidth(ratios.leverage.debtToEquity * 20, 100)}%` }}
              ></div>
            </div>
            <span className="metric-percentage">{Math.round(100 - getProgressBarWidth(ratios.leverage.debtToEquity * 20, 100))}%</span>
          </div>
        </div>

        <div className="metric-item">
          <span className="metric-label">Net Margin</span>
          <div className="metric-value-container">
            <span className="metric-value">{formatRatio(ratios.profitability.netMargin)}%</span>
            <div className="metric-bar">
              <div 
                className="metric-fill"
                style={{ width: `${getProgressBarWidth(ratios.profitability.netMargin, 50)}%` }}
              ></div>
            </div>
            <span className="metric-percentage">{Math.round(getProgressBarWidth(ratios.profitability.netMargin, 50))}%</span>
          </div>
        </div>
      </div>

      {/* Expand/Collapse Button */}
      <button className="expand-btn" onClick={toggleExpanded}>
        {isExpanded ? (
          <>
            <ChevronUp size={16} />
            Show Less
          </>
        ) : (
          <>
            <ChevronDown size={16} />
            Show Details
          </>
        )}
      </button>

      {/* Expanded Content */}
      {isExpanded && (
        <div className="expanded-content">
          {/* Key Insights */}
          <div className="insights-section">
            <h4 className="insights-title">
              <Activity size={18} />
              Key Insights
            </h4>
            
            <div className="insights-grid">
              <div className="insights-column">
                <h5 className="insights-subtitle">Strengths</h5>
                <ul className="insights-list">
                  {aiAnalysis.strengths.map((strength, index) => (
                    <li key={index} className="insight-item insight-positive">
                      ✓ {strength}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="insights-column">
                <h5 className="insights-subtitle">Concerns</h5>
                <ul className="insights-list">
                  {aiAnalysis.concerns.map((concern, index) => (
                    <li key={index} className="insight-item insight-warning">
                      ⚠ {concern}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Multi-period trend table (calculated) */}
          {trend && trend.available && (
            <div className="trend-section">
              <h4 className="metrics-title">
                <Activity size={18} />
                Multi-Year Trend ({String(trend.firstPeriod).slice(0, 4)}–{String(trend.lastPeriod).slice(0, 4)})
              </h4>
              <div className="trend-table-wrapper">
                <table className="trend-table">
                  <thead>
                    <tr>
                      <th>Fiscal year</th>
                      <th>Z-Score*</th>
                      <th>Zone</th>
                      <th>Net margin</th>
                      <th>Current ratio</th>
                      <th>Debt/Equity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trend.periods.map((period, index) => (
                      <tr key={index}>
                        <td>{String(period.fiscalDateEnding).slice(0, 4)}</td>
                        <td className="font-semibold">{period.zScore ?? 'N/A'}</td>
                        <td className={`risk-${(period.riskZone || '').toLowerCase().replace(' zone', '').replace(' ', '')}`}>
                          {(period.riskZone || 'N/A').replace(' Zone', '')}
                        </td>
                        <td>{period.netMargin !== null ? `${period.netMargin}%` : 'N/A'}</td>
                        <td>{period.currentRatio ?? 'N/A'}</td>
                        <td>{period.debtToEquity ?? 'N/A'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="trend-method-note">* {trend.methodNote}</p>
            </div>
          )}

          {/* Structured mitigations & next steps (persona-aware) */}
          {hasMitigations && (
            <div className="mitigations-section">
              <h4 className="insights-title">
                <Activity size={18} />
                Mitigations & Next Steps
              </h4>
              <div className="mitigations-grid">
                {(mitigations.liquidity || []).length > 0 && (
                  <div className="mitigation-group">
                    <h5 className="insights-subtitle">Liquidity</h5>
                    <ul className="insights-list">
                      {mitigations.liquidity.map((item, index) => (
                        <li key={index} className="insight-item insight-neutral">{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {(mitigations.leverage || []).length > 0 && (
                  <div className="mitigation-group">
                    <h5 className="insights-subtitle">Leverage</h5>
                    <ul className="insights-list">
                      {mitigations.leverage.map((item, index) => (
                        <li key={index} className="insight-item insight-neutral">{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {(mitigations.earningsOperations || []).length > 0 && (
                  <div className="mitigation-group">
                    <h5 className="insights-subtitle">Earnings & Operations</h5>
                    <ul className="insights-list">
                      {mitigations.earningsOperations.map((item, index) => (
                        <li key={index} className="insight-item insight-neutral">{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {(mitigations.nextSteps || []).length > 0 && (
                  <div className="mitigation-group">
                    <h5 className="insights-subtitle">Next Steps</h5>
                    <ul className="insights-list">
                      {mitigations.nextSteps.map((item, index) => (
                        <li key={index} className="insight-item insight-action">→ {item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* M&A diligence questions */}
          {aiAnalysis.diligenceQuestions && aiAnalysis.diligenceQuestions.length > 0 && (
            <div className="mitigations-section">
              <h4 className="insights-title">
                <Activity size={18} />
                Diligence Questions
              </h4>
              <ul className="insights-list">
                {aiAnalysis.diligenceQuestions.map((question, index) => (
                  <li key={index} className="insight-item insight-neutral">{index + 1}. {question}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Detailed Metrics */}
          <div className="detailed-metrics">
            <h4 className="metrics-title">
              <DollarSign size={18} />
              Financial Ratios
            </h4>
            
            <div className="metrics-grid">
              <div className="metric-group">
                <h5 className="group-title">Liquidity</h5>
                <div className="metric-row">
                  <span>Current Ratio</span>
                  <span>{formatRatio(ratios.liquidity.currentRatio)}</span>
                </div>
                <div className="metric-row">
                  <span>Quick Ratio</span>
                  <span>{formatRatio(ratios.liquidity.quickRatio)}</span>
                </div>
              </div>

              <div className="metric-group">
                <h5 className="group-title">Leverage</h5>
                <div className="metric-row">
                  <span>Debt-to-Equity</span>
                  <span>{formatRatio(ratios.leverage.debtToEquity)}</span>
                </div>
                <div className="metric-row">
                  <span>Interest Coverage</span>
                  <span>{formatRatio(ratios.leverage.interestCoverage, 1)}x</span>
                </div>
              </div>

              <div className="metric-group">
                <h5 className="group-title">Profitability</h5>
                <div className="metric-row">
                  <span>ROE</span>
                  <span>{formatRatio(ratios.profitability.returnOnEquity)}%</span>
                </div>
                <div className="metric-row">
                  <span>ROA</span>
                  <span>{formatRatio(ratios.profitability.returnOnAssets)}%</span>
                </div>
                <div className="metric-row">
                  <span>Net Margin</span>
                  <span>{formatRatio(ratios.profitability.netMargin)}%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Executive Summary */}
          <div className="executive-summary">
            <h4 className="summary-title">
              <Percent size={18} />
              Executive Summary
            </h4>
            <p className="summary-text">
              {aiAnalysis.executiveSummary}
            </p>
          </div>
        </div>
      )}

      <style jsx>{`
        .company-card {
          background: white;
          border: 1px solid var(--color-neutral-200);
          border-radius: var(--radius-xl);
          padding: var(--space-6);
          box-shadow: var(--shadow-sm);
          transition: all 0.2s ease-out;
          cursor: pointer;
          position: relative;
          overflow: hidden;
        }
        
        .company-card:hover {
          box-shadow: var(--shadow-lg);
          border-color: var(--color-neutral-300);
          transform: translateY(-2px);
        }
        
        .company-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: var(--space-6);
          padding-bottom: var(--space-4);
          border-bottom: 1px solid var(--color-neutral-100);
        }
        
        .company-info {
          flex: 1;
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
        }
        
        .company-name-section {
          flex: 1;
        }
        
        .company-name {
          display: flex;
          align-items: center;
          gap: var(--space-2);
          font-size: var(--font-size-lg);
          font-weight: var(--font-weight-semibold);
          color: var(--color-neutral-900);
          margin: 0 0 var(--space-1);
        }
        
        .company-ticker {
          font-size: var(--font-size-sm);
          color: var(--color-neutral-600);
          font-weight: var(--font-weight-medium);
        }
        
        .company-actions {
          display: flex;
          gap: var(--space-2);
        }
        
        .favorite-btn {
          background: none;
          border: 1px solid var(--color-neutral-300);
          border-radius: var(--radius-md);
          padding: var(--space-2);
          cursor: pointer;
          color: var(--color-neutral-400);
          transition: all 0.2s ease-out;
        }
        
        .favorite-btn:hover {
          color: var(--color-primary);
          border-color: var(--color-primary);
        }
        
        .price-info {
          text-align: right;
          margin-left: var(--space-4);
        }
        
        .current-price {
          font-size: var(--font-size-xl);
          font-weight: var(--font-weight-bold);
          color: var(--color-neutral-900);
          margin-bottom: var(--space-1);
        }
        
        .price-change {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: var(--space-1);
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-medium);
        }
        
        .risk-assessment {
          margin-bottom: var(--space-6);
        }
        
        .risk-scores {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
          gap: var(--space-4);
          text-align: center;
        }
        
        .score-label {
          display: block;
          font-size: var(--font-size-sm);
          color: var(--color-neutral-600);
          font-weight: var(--font-weight-semibold);
          margin-bottom: var(--space-2);
          text-transform: uppercase;
          letter-spacing: 0.025em;
        }
        
        .z-score-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: var(--space-2) var(--space-3);
          border-radius: var(--radius-md);
          font-size: var(--font-size-lg);
          font-weight: var(--font-weight-bold);
          color: white;
          margin-bottom: var(--space-1);
        }
        
        .score-type {
          display: block;
          font-size: var(--font-size-sm);
          color: var(--color-neutral-500);
          font-weight: var(--font-weight-medium);
        }
        
        .risk-zone {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: var(--space-1);
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-semibold);
        }
        
        .recommendation {
          font-size: var(--font-size-base);
          font-weight: var(--font-weight-bold);
          margin-bottom: var(--space-1);
        }
        
        .recommendation-reason {
          display: block;
          font-size: var(--font-size-sm);
          color: var(--color-neutral-600);
          text-align: center;
          line-height: 1.4;
          font-weight: var(--font-weight-medium);
        }

        .private-badge {
          display: inline-block;
          padding: 2px 8px;
          margin-left: var(--space-2);
          background: var(--color-neutral-800);
          color: white;
          font-size: 10px;
          font-weight: var(--font-weight-bold);
          letter-spacing: 0.05em;
          border-radius: var(--radius-sm);
          vertical-align: middle;
        }

        .trend-banner {
          display: flex;
          align-items: baseline;
          gap: var(--space-3);
          margin-top: var(--space-4);
          padding: var(--space-3) var(--space-4);
          border-radius: var(--radius-lg);
          font-size: var(--font-size-sm);
        }

        .trend-improving {
          background: rgba(0, 212, 170, 0.1);
          border-left: 4px solid var(--color-safe);
        }

        .trend-stable {
          background: var(--color-neutral-50);
          border-left: 4px solid var(--color-neutral-400);
        }

        .trend-deteriorating {
          background: rgba(255, 75, 75, 0.08);
          border-left: 4px solid var(--color-distress);
        }

        .trend-label {
          flex-shrink: 0;
          font-weight: var(--font-weight-bold);
          text-transform: uppercase;
          font-size: var(--font-size-xs);
          letter-spacing: 0.04em;
        }

        .trend-improving .trend-label { color: var(--color-safe); }
        .trend-stable .trend-label { color: var(--color-neutral-600); }
        .trend-deteriorating .trend-label { color: var(--color-distress); }

        .trend-detail {
          color: var(--color-neutral-700);
          line-height: 1.4;
        }

        .trend-section {
          margin-bottom: var(--space-6);
        }

        .trend-table-wrapper {
          overflow-x: auto;
        }

        .trend-table {
          width: 100%;
          border-collapse: collapse;
          font-size: var(--font-size-sm);
        }

        .trend-table th {
          text-align: left;
          padding: var(--space-2) var(--space-3);
          color: var(--color-neutral-600);
          font-weight: var(--font-weight-semibold);
          border-bottom: 2px solid var(--color-neutral-200);
          font-size: var(--font-size-xs);
          text-transform: uppercase;
          letter-spacing: 0.025em;
        }

        .trend-table td {
          padding: var(--space-2) var(--space-3);
          border-bottom: 1px solid var(--color-neutral-100);
        }

        .trend-method-note {
          margin-top: var(--space-2);
          font-size: var(--font-size-xs);
          color: var(--color-neutral-500);
          font-style: italic;
        }

        .narrative-block {
          margin-top: var(--space-4);
          padding: var(--space-3) var(--space-4);
          background: var(--color-neutral-50);
          border-radius: var(--radius-lg);
          border-left: 4px solid var(--color-primary);
        }

        .narrative-badge {
          display: inline-block;
          padding: 2px 8px;
          font-size: 10px;
          font-weight: var(--font-weight-bold);
          letter-spacing: 0.05em;
          text-transform: uppercase;
          border-radius: var(--radius-sm);
          margin-bottom: var(--space-2);
        }

        .narrative-ai {
          background: rgba(0, 122, 255, 0.12);
          color: var(--color-primary);
        }

        .narrative-deterministic {
          background: var(--color-neutral-200);
          color: var(--color-neutral-700);
        }

        .narrative-text {
          margin: 0;
          font-size: var(--font-size-sm);
          line-height: 1.5;
          color: var(--color-neutral-700);
        }

        .mitigations-section {
          margin-bottom: var(--space-6);
        }

        .mitigations-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: var(--space-4);
        }

        .mitigation-group {
          background: var(--color-neutral-50);
          padding: var(--space-3);
          border-radius: var(--radius-lg);
        }

        .insight-neutral {
          background: var(--color-neutral-100);
          color: var(--color-neutral-700);
        }

        .insight-action {
          background: rgba(0, 122, 255, 0.08);
          color: var(--color-neutral-800);
          font-weight: var(--font-weight-medium);
        }

        .lineage-block {
          margin-top: var(--space-4);
          padding: var(--space-4);
          background: var(--color-neutral-50);
          border: 1px solid var(--color-neutral-200);
          border-radius: var(--radius-lg);
        }

        .lineage-warning {
          margin-bottom: var(--space-3);
          padding: var(--space-3);
          background: #fff7e6;
          border-left: 4px solid var(--color-grey);
          border-radius: var(--radius-md);
          color: var(--color-neutral-800);
          font-size: var(--font-size-sm);
          line-height: 1.4;
          font-weight: var(--font-weight-medium);
        }

        .lineage-row {
          display: flex;
          justify-content: space-between;
          gap: var(--space-4);
          margin-bottom: var(--space-2);
          font-size: var(--font-size-sm);
        }

        .lineage-row:last-child {
          margin-bottom: 0;
        }

        .lineage-label {
          color: var(--color-neutral-600);
          font-weight: var(--font-weight-medium);
        }

        .lineage-value {
          color: var(--color-neutral-900);
          font-weight: var(--font-weight-medium);
          text-align: right;
        }
        
        .metrics-preview {
          margin-bottom: var(--space-4);
        }
        
        .metric-item {
          display: flex;
          align-items: center;
          gap: var(--space-3);
          margin-bottom: var(--space-3);
        }
        
        .metric-item:last-child {
          margin-bottom: 0;
        }
        
        .metric-label {
          flex-shrink: 0;
          width: 100px;
          font-size: var(--font-size-sm);
          color: var(--color-neutral-600);
          font-weight: var(--font-weight-medium);
        }
        
        .metric-value-container {
          flex: 1;
          display: flex;
          align-items: center;
          gap: var(--space-2);
        }
        
        .metric-value {
          flex-shrink: 0;
          font-weight: var(--font-weight-semibold);
          color: var(--color-neutral-900);
          font-size: var(--font-size-sm);
          min-width: 50px;
        }
        
        .metric-bar {
          flex: 1;
          height: 6px;
          background: var(--color-neutral-200);
          border-radius: var(--radius-sm);
          overflow: hidden;
        }
        
        .metric-fill {
          height: 100%;
          background: var(--gradient-primary);
          border-radius: var(--radius-sm);
          transition: width 0.3s ease;
        }
        
        .metric-percentage {
          flex-shrink: 0;
          font-size: var(--font-size-xs);
          color: var(--color-neutral-500);
          min-width: 30px;
          text-align: right;
        }
        
        .expand-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: var(--space-2);
          padding: var(--space-3);
          background: var(--color-neutral-50);
          border: 1px solid var(--color-neutral-200);
          border-radius: var(--radius-lg);
          color: var(--color-neutral-600);
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-medium);
          cursor: pointer;
          transition: all 0.2s ease-out;
        }
        
        .expand-btn:hover {
          background: var(--color-neutral-100);
          color: var(--color-neutral-800);
        }
        
        .expanded-content {
          margin-top: var(--space-6);
          padding-top: var(--space-6);
          border-top: 1px solid var(--color-neutral-200);
        }
        
        .insights-section,
        .detailed-metrics,
        .executive-summary {
          margin-bottom: var(--space-6);
        }
        
        .insights-title,
        .metrics-title,
        .summary-title {
          display: flex;
          align-items: center;
          gap: var(--space-2);
          font-size: var(--font-size-base);
          font-weight: var(--font-weight-semibold);
          color: var(--color-neutral-900);
          margin-bottom: var(--space-4);
        }
        
        .insights-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: var(--space-4);
        }
        
        .insights-subtitle {
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-semibold);
          color: var(--color-neutral-700);
          margin-bottom: var(--space-2);
        }
        
        .insights-list {
          list-style: none;
          margin: 0;
          padding: 0;
        }
        
        .insight-item {
          font-size: var(--font-size-sm);
          line-height: 1.4;
          margin-bottom: var(--space-2);
          padding: var(--space-2);
          border-radius: var(--radius-md);
        }
        
        .insight-positive {
          background: rgba(0, 212, 170, 0.1);
          color: var(--color-safe);
        }
        
        .insight-warning {
          background: rgba(255, 184, 0, 0.1);
          color: var(--color-grey);
        }
        
        .metrics-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: var(--space-4);
        }
        
        .metric-group {
          background: var(--color-neutral-50);
          padding: var(--space-3);
          border-radius: var(--radius-lg);
        }
        
        .group-title {
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-semibold);
          color: var(--color-neutral-700);
          margin-bottom: var(--space-2);
        }
        
        .metric-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: var(--space-1) 0;
          font-size: var(--font-size-sm);
        }
        
        .metric-row span:first-child {
          color: var(--color-neutral-600);
        }
        
        .metric-row span:last-child {
          font-weight: var(--font-weight-semibold);
          color: var(--color-neutral-900);
        }
        
        .summary-text {
          font-size: var(--font-size-sm);
          line-height: 1.6;
          color: var(--color-neutral-700);
          background: var(--color-neutral-50);
          padding: var(--space-4);
          border-radius: var(--radius-lg);
          border-left: 4px solid var(--color-primary);
          margin: 0;
        }
        
        @media (max-width: 768px) {
          .company-header {
            flex-direction: column;
            gap: var(--space-3);
          }
          
          .price-info {
            text-align: left;
            margin-left: 0;
          }
          
          .risk-scores {
            grid-template-columns: 1fr;
            gap: var(--space-3);
          }
          
          .insights-grid,
          .metrics-grid,
          .mitigations-grid {
            grid-template-columns: 1fr;
          }
          
          .metric-label {
            width: 80px;
          }
        }
      `}</style>
    </div>
  );
};

export default CompanyCard;