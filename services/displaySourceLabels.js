/**
 * Customer-facing source labels.
 *
 * Internal provider IDs (secEdgar, alphavantage, eodhd, …) stay in the
 * pipeline for routing and tests. Presentation layers map them here so
 * UI/PDF do not expose the vendor stack.
 */

const FINANCIAL_LABELS = {
  secEdgar: 'SEC filings (EDGAR)',
  secEdgar20F: 'SEC foreign filings (20-F/40-F)',
  eodhd: 'Global fundamentals feed',
  financialModelingPrep: 'Commercial fundamentals feed',
  alphavantage: 'Market data fundamentals',
  'user-supplied': 'Company-provided financials',
  mock: 'Unavailable'
};

const MARKET_LABELS = {
  alphavantage: 'Market prices',
  eodhd: 'Global market prices',
  financialModelingPrep: 'Market prices',
  yahooFinance: 'Market prices',
  yahoo: 'Market prices',
  mock: 'Unavailable'
};

function displayFinancialSource(source) {
  if (!source) return 'N/A';
  return FINANCIAL_LABELS[source] || 'Public financial statements';
}

function displayMarketSource(source) {
  if (!source) return 'N/A';
  return MARKET_LABELS[source] || 'Market prices';
}

function formatSourcesLine(financialSource, marketSource) {
  const financial = displayFinancialSource(financialSource);
  if (!marketSource) return `Financial: ${financial}`;
  return `Financial: ${financial} · Market: ${displayMarketSource(marketSource)}`;
}

module.exports = {
  displayFinancialSource,
  displayMarketSource,
  formatSourcesLine
};
