import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import VerdictBand from './VerdictBand';
import Callouts from './Callouts';
import EvidenceTabs from './EvidenceTabs';
import MethodologyDisclosure from './MethodologyDisclosure';
import { cadenceFromZone } from './primitives';
import { primaryAction } from './decisionMapping';

/**
 * Company report as an executive briefing, in reading order:
 *   1. Verdict + business decision
 *   2. Callouts
 *   3. WHY / SO WHAT / NOW WHAT
 *   4. Supporting evidence
 *   5. Methodology
 */
const CompanyReport = ({ company, useCase = 'vendor', anchorId, defaultEvidenceOpen = false }) => {
  const [evidenceOpen, setEvidenceOpen] = useState(defaultEvidenceOpen);
  const [rationaleOpen, setRationaleOpen] = useState(false);

  const { analysis } = company;
  const { aiAnalysis, distressScore, trend } = analysis;

  const strengths = aiAnalysis.strengths || [];
  const concerns = aiAnalysis.concerns || [];
  const action = primaryAction(distressScore.riskZone, useCase, aiAnalysis);
  const firstNextStep = (aiAnalysis.mitigations?.nextSteps || [])[0];

  const trendDriverNote = (() => {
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
      return 'Internal trend is stable versus this company\u2019s own reported history.';
    }
    return null;
  })();

  return (
    <article className="fr-report" id={anchorId}>
      <VerdictBand company={company} useCase={useCase} />

      <Callouts analysis={analysis} />

      <div className="fr-brief">
        <div className="fr-brief-col">
          <h4 className="fr-section-heading">Why</h4>

          {trendDriverNote ? (
            <p className="fr-summary-text" style={{ marginBottom: '0.75rem' }}>
              {trendDriverNote}
            </p>
          ) : null}

          {concerns.length > 0 && (
            <>
              <h5 className="fr-evidence-sub fr-text-medium">Evidence increasing risk</h5>
              <ul className="fr-evidence-list">
                {concerns.map((item, index) => (
                  <li key={`c-${index}`}>
                    <span className="fr-evidence-rank fr-num">{index + 1}</span>
                    {item}
                  </li>
                ))}
              </ul>
            </>
          )}

          {strengths.length > 0 && (
            <>
              <h5 className="fr-evidence-sub fr-text-low">Evidence reducing risk</h5>
              <ul className="fr-evidence-list">
                {strengths.map((item, index) => (
                  <li key={`s-${index}`}>
                    <span className="fr-evidence-rank fr-num">{index + 1}</span>
                    {item}
                  </li>
                ))}
              </ul>
            </>
          )}

          {strengths.length === 0 && concerns.length === 0 && !trendDriverNote && (
            <p className="fr-rationale-text">No specific drivers identified for this period.</p>
          )}
        </div>

        <div className="fr-brief-col">
          <h4 className="fr-section-heading">So What</h4>
          <p className="fr-summary-text">{aiAnalysis.executiveSummary}</p>

          {aiAnalysis.distressAssessment ? (
            <>
              <button
                type="button"
                className="fr-disclosure-toggle"
                style={{ padding: '0.55rem 0 0' }}
                aria-expanded={rationaleOpen}
                onClick={() => setRationaleOpen(!rationaleOpen)}
              >
                <ChevronRight size={14} className="fr-chevron" />
                Full risk assessment
              </button>
              {rationaleOpen && <p className="fr-rationale-text">{aiAnalysis.distressAssessment}</p>}
            </>
          ) : null}
        </div>

        <div className="fr-brief-col">
          <h4 className="fr-section-heading">Now What</h4>
          <p className="fr-nowwhat-action">{action.text}</p>
          {action.reasoning ? (
            <p className="fr-rationale-text" style={{ margin: '0 0 0.6rem' }}>
              {action.reasoning}
            </p>
          ) : null}
          <div className="fr-nowwhat-row">
            <span>Review cadence</span>
            <span>{cadenceFromZone(distressScore.riskZone)}</span>
          </div>
          {firstNextStep ? (
            <div className="fr-nowwhat-row">
              <span>First step</span>
              <span>{firstNextStep}</span>
            </div>
          ) : null}
        </div>
      </div>

      <div>
        <button
          type="button"
          className="fr-disclosure-toggle"
          aria-expanded={evidenceOpen}
          onClick={() => setEvidenceOpen(!evidenceOpen)}
        >
          <ChevronRight size={14} className="fr-chevron" />
          Supporting evidence
          <span className="fr-disclosure-summary">
            Multi-year trend, scores &amp; ratios, monitoring triggers
            {aiAnalysis.mitigations ? ', prioritized actions' : ''}
          </span>
        </button>
        {evidenceOpen && (
          <div className="fr-disclosure-body">
            <EvidenceTabs company={company} />
          </div>
        )}
      </div>

      <MethodologyDisclosure company={company} />
    </article>
  );
};

export default CompanyReport;
