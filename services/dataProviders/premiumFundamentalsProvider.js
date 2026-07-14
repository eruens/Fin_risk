/**
 * Secondary / premium fundamentals provider (scaffold).
 *
 * Wire your vendor (Polygon, Tiingo, internal gateway, etc.) by:
 * 1. Setting PREMIUM_FINANCIAL_BASE_URL and PREMIUM_FINANCIAL_API_KEY
 * 2. Optionally PREMIUM_FINANCIAL_PATH (default "/financials/{symbol}") — {symbol} is replaced with encoded ticker
 * 3. Optionally PREMIUM_FINANCIAL_AUTH_HEADER (default "Authorization") and PREMIUM_FINANCIAL_AUTH_SCHEME (default "Bearer")
 * 4. Implementing mapVendorResponseToInternal() for your vendor’s JSON shape
 *
 * Until the mapper returns a full triple, tryFetchFinancialStatements() returns null and the app falls through to mock (dev) or error (prod).
 */

const axios = require('axios');

const DEFAULT_PATH_TEMPLATE = '/financials/{symbol}';

function isPremiumFundamentalsConfigured() {
  return Boolean(
    process.env.PREMIUM_FINANCIAL_BASE_URL &&
      String(process.env.PREMIUM_FINANCIAL_BASE_URL).trim() &&
      process.env.PREMIUM_FINANCIAL_API_KEY &&
      String(process.env.PREMIUM_FINANCIAL_API_KEY).trim()
  );
}

/**
 * Map vendor JSON to the shape expected by ratioCalculatorService:
 * { incomeStatement, balanceSheet, cashFlow } — each annual-style object with fiscalDateEnding and line items
 * matching Alpha Vantage / internal mocks.
 *
 * @param {object} raw - Parsed JSON from the premium HTTP response
 * @param {string} ticker
 * @returns {{ incomeStatement: object, balanceSheet: object, cashFlow: object } | null}
 */
function mapVendorResponseToInternal(raw, ticker) {
  void ticker;
  if (!raw || typeof raw !== 'object') return null;

  // Passthrough: your gateway already returns our canonical triple
  if (
    raw.incomeStatement &&
    raw.balanceSheet &&
    raw.cashFlow &&
    typeof raw.incomeStatement === 'object'
  ) {
    return {
      incomeStatement: raw.incomeStatement,
      balanceSheet: raw.balanceSheet,
      cashFlow: raw.cashFlow
    };
  }

  // TODO: add Polygon / Tiingo / etc. branches here
  return null;
}

/**
 * @param {string} ticker
 * @returns {Promise<{ incomeStatement: object, balanceSheet: object, cashFlow: object } | null>}
 */
async function tryFetchFinancialStatements(ticker) {
  if (!isPremiumFundamentalsConfigured()) return null;

  const base = String(process.env.PREMIUM_FINANCIAL_BASE_URL).replace(/\/$/, '');
  const pathTemplate = process.env.PREMIUM_FINANCIAL_PATH || DEFAULT_PATH_TEMPLATE;
  const path = pathTemplate.replace('{symbol}', encodeURIComponent(ticker));
  const url = `${base}${path.startsWith('/') ? path : `/${path}`}`;

  const headerName = process.env.PREMIUM_FINANCIAL_AUTH_HEADER || 'Authorization';
  const scheme =
    process.env.PREMIUM_FINANCIAL_AUTH_SCHEME !== undefined
      ? process.env.PREMIUM_FINANCIAL_AUTH_SCHEME
      : 'Bearer';
  const key = process.env.PREMIUM_FINANCIAL_API_KEY;
  const authVal = scheme === '' ? key : `${scheme} ${key}`.trim();
  const headers = { [headerName]: authVal };

  try {
    const { data } = await axios.get(url, {
      headers,
      timeout: parseInt(process.env.PREMIUM_FINANCIAL_TIMEOUT_MS || '25000', 10)
    });
    const mapped = mapVendorResponseToInternal(data, ticker);
    if (!mapped) {
      console.warn(
        `[premium fundamentals] ${ticker}: response received but mapVendorResponseToInternal returned null (implement vendor mapping)`
      );
    }
    return mapped;
  } catch (err) {
    console.warn(`[premium fundamentals] ${ticker}:`, err.message);
    return null;
  }
}

module.exports = {
  isPremiumFundamentalsConfigured,
  tryFetchFinancialStatements,
  mapVendorResponseToInternal
};
