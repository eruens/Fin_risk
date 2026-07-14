import React from 'react';

/**
 * Shared presentation primitives for the Company Analysis report.
 * Pure consumers of the existing API payload — no data is derived here
 * beyond display mapping (risk zone -> Low/Medium/High wording).
 */

/** Map backend risk zones to executive wording + semantic tone. */
export const riskFromZone = (riskZone) => {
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
};

export const toneFromOhlsonBand = (band) => {
  switch (band) {
    case 'Low':
      return 'low';
    case 'Moderate':
      return 'medium';
    case 'High':
      return 'high';
    default:
      return 'neutral';
  }
};

export const trendGlyph = (overall) => {
  switch (overall) {
    case 'Improving':
      return { glyph: '\u2197', tone: 'low' };
    case 'Deteriorating':
      return { glyph: '\u2198', tone: 'high' };
    case 'Stable':
      return { glyph: '\u2192', tone: 'neutral' };
    default:
      return { glyph: '', tone: 'neutral' };
  }
};

/**
 * Suggested monitoring cadence — a fixed presentation mapping from the
 * backend risk zone (same pattern as the legacy steering fallback).
 */
export const cadenceFromZone = (riskZone) => {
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
};

/**
 * Direction of the latest period-over-period move for a trend metric.
 * Pure arithmetic on values the backend already returns.
 * higherIsBetter flips the tone (e.g. debt/equity rising = bad).
 */
export const latestDirection = (periods, key, higherIsBetter = true) => {
  if (!periods || periods.length < 2) return null;
  const latest = periods[periods.length - 1]?.[key];
  const prior = periods[periods.length - 2]?.[key];
  if (latest == null || prior == null) return null;
  if (latest === prior) return { glyph: '\u2192', tone: 'neutral', delta: 0 };
  const rising = latest > prior;
  const good = rising === higherIsBetter;
  return {
    glyph: rising ? '\u2197' : '\u2198',
    tone: good ? 'low' : 'medium',
    delta: latest - prior
  };
};

export const formatNumber = (value, decimals = 2) => {
  if (value === null || value === undefined || Number.isNaN(value)) return 'N/A';
  return Number(value).toFixed(decimals);
};

export const formatPercent = (value, decimals = 1) => {
  if (value === null || value === undefined || Number.isNaN(value)) return 'N/A';
  return `${Number(value).toFixed(decimals)}%`;
};

export const fiscalYearOf = (dateLike) => String(dateLike || '').slice(0, 4);

export const RiskDot = ({ tone }) => (
  <span className={`fr-dot fr-dot-${tone || 'neutral'}`} aria-hidden="true" />
);

/**
 * Generic segmented control. `options` is [{ value, label }]. Used for the
 * lens switch, Chart|Table toggles, and the trend metric selector so state
 * always lives in the parent and survives toggling.
 */
export const Segmented = ({ options, value, onChange, ariaLabel, small }) => (
  <div className="fr-segmented" role="group" aria-label={ariaLabel}>
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        aria-pressed={value === option.value}
        onClick={() => onChange(option.value)}
        style={small ? { padding: '0.22rem 0.6rem', fontSize: '0.75rem' } : undefined}
      >
        {option.label}
      </button>
    ))}
  </div>
);

export const Stat = ({ label, children, sub }) => (
  <div className="fr-stat">
    <span className="fr-label">{label}</span>
    {children}
    {sub ? <div className="fr-stat-sub">{sub}</div> : null}
  </div>
);
