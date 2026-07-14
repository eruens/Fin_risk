/**
 * EODHD provider — global (non-US) coverage: 60+ exchanges, 30+ years of
 * fundamentals. Used for tickers outside SEC EDGAR's US-filer universe
 * (e.g. VOD.LSE, SAP.XETRA, 7203.TSE).
 *
 * Requires EODHD_API_TOKEN (Fundamentals feed or All-In-One plan). Symbols
 * use EODHD's {CODE}.{EXCHANGE} convention. When the token is absent every
 * function degrades to null so the fallback chain continues.
 *
 * Note: EODHD self-serve plans are personal-use; production display to end
 * users requires their commercial license (see README data-source notes).
 */

const axios = require('axios');
const NodeCache = require('node-cache');

const cache = new NodeCache({ stdTTL: 30 * 60 });

const BASE_URL = 'https://eodhd.com/api';

function apiToken() {
  return process.env.EODHD_API_TOKEN || null;
}

function isConfigured() {
  return Boolean(apiToken());
}

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Search across all EODHD-covered exchanges.
 * @returns {Promise<{ticker, name, exchange, country, currency} | null>}
 */
async function searchCompany(query) {
  if (!isConfigured()) return null;

  const cacheKey = `eodhd_search_${String(query).toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  try {
    const { data } = await axios.get(`${BASE_URL}/search/${encodeURIComponent(query)}`, {
      params: { api_token: apiToken(), limit: 10, fmt: 'json' },
      timeout: 8000
    });

    const stocks = (data || []).filter((r) => (r.Type || '').toLowerCase().includes('stock') || !r.Type);
    if (stocks.length === 0) return null;

    const best = stocks[0];
    const result = {
      ticker: `${best.Code}.${best.Exchange}`,
      name: best.Name,
      exchange: best.Exchange,
      country: best.Country || null,
      currency: best.Currency || null
    };
    cache.set(cacheKey, result);
    return result;
  } catch (error) {
    console.warn(`EODHD search error for "${query}":`, error.message);
    return null;
  }
}

async function fetchFundamentals(symbol) {
  const cacheKey = `eodhd_fund_${symbol}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const { data } = await axios.get(`${BASE_URL}/fundamentals/${encodeURIComponent(symbol)}`, {
    params: { api_token: apiToken(), fmt: 'json' },
    timeout: 15000
  });
  cache.set(cacheKey, data);
  return data;
}

/**
 * Company overview from EODHD fundamentals General/Highlights sections.
 */
async function getCompanyOverview(symbol) {
  if (!isConfigured()) return null;

  try {
    const data = await fetchFundamentals(symbol);
    const general = data?.General;
    if (!general?.Name) return null;

    const highlights = data?.Highlights || {};
    return {
      ticker: symbol,
      name: general.Name,
      description: general.Description || '',
      sector: general.Sector || 'Unknown',
      industry: general.Industry || 'Unknown',
      marketCap: num(highlights.MarketCapitalization),
      peRatio: num(highlights.PERatio) || null,
      pegRatio: num(highlights.PEGRatio) || null,
      bookValue: num(highlights.BookValue) || null,
      dividendPerShare: num(highlights.DividendShare) || null,
      dividendYield: num(highlights.DividendYield) || null,
      eps: num(highlights.EarningsShare) || null,
      revenuePerShareTTM: num(highlights.RevenuePerShareTTM) || null,
      profitMargin: num(highlights.ProfitMargin) || null,
      operatingMarginTTM: num(highlights.OperatingMarginTTM) || null,
      returnOnAssetsTTM: num(highlights.ReturnOnAssetsTTM) || null,
      returnOnEquityTTM: num(highlights.ReturnOnEquityTTM) || null,
      revenueTTM: num(highlights.RevenueTTM) || null,
      grossProfitTTM: num(highlights.GrossProfitTTM) || null,
      ebitda: num(highlights.EBITDA) || null,
      country: general.CountryName || general.CountryISO || null,
      currency: general.CurrencyCode || null
    };
  } catch (error) {
    console.warn(`EODHD overview error for ${symbol}:`, error.message);
    return null;
  }
}

/**
 * Annual financial statements in the internal shape (up to 5 periods,
 * newest first), matching the FMP/Alpha Vantage/EDGAR mappers.
 */
async function getFinancialStatements(symbol) {
  if (!isConfigured()) {
    throw new Error('EODHD_API_TOKEN not configured');
  }

  const data = await fetchFundamentals(symbol);
  const fin = data?.Financials;
  if (!fin?.Balance_Sheet?.yearly) {
    throw new Error(`EODHD: no yearly financials for ${symbol}`);
  }

  const dates = Object.keys(fin.Balance_Sheet.yearly).sort().reverse().slice(0, 5);
  if (dates.length === 0) {
    throw new Error(`EODHD: empty balance-sheet series for ${symbol}`);
  }

  const history = dates
    .map((date) => {
      const bs = fin.Balance_Sheet.yearly[date];
      const is = fin.Income_Statement?.yearly?.[date];
      const cf = fin.Cash_Flow?.yearly?.[date];
      if (!bs || !is) return null;

      const currentAssets = num(bs.totalCurrentAssets);
      const currentLiabilities = num(bs.totalCurrentLiabilities);
      const opCf = num(cf?.totalCashFromOperatingActivities);
      const capex = Math.abs(num(cf?.capitalExpenditures));

      return {
        fiscalDateEnding: date,
        incomeStatement: {
          fiscalDateEnding: date,
          totalRevenue: num(is.totalRevenue),
          grossProfit: num(is.grossProfit),
          operatingIncome: num(is.operatingIncome),
          netIncome: num(is.netIncome),
          ebit: num(is.ebit) || num(is.operatingIncome),
          ebitda: num(is.ebitda),
          incomeBeforeTax: num(is.incomeBeforeTax),
          interestExpense: Math.abs(num(is.interestExpense))
        },
        balanceSheet: {
          fiscalDateEnding: date,
          totalAssets: num(bs.totalAssets),
          totalCurrentAssets: currentAssets,
          totalCurrentLiabilities: currentLiabilities,
          totalLiabilities: num(bs.totalLiab),
          totalShareholderEquity: num(bs.totalStockholderEquity),
          retainedEarnings: num(bs.retainedEarnings),
          workingCapital: currentAssets - currentLiabilities,
          longTermDebt: num(bs.longTermDebt),
          shortTermDebt: num(bs.shortTermDebt),
          cash: num(bs.cash),
          inventory: num(bs.inventory)
        },
        cashFlow: {
          fiscalDateEnding: date,
          operatingCashflow: opCf,
          capitalExpenditures: capex,
          freeCashFlow: num(cf?.freeCashFlow) || opCf - capex
        }
      };
    })
    .filter(Boolean);

  if (history.length === 0) {
    throw new Error(`EODHD: could not assemble any annual period for ${symbol}`);
  }

  return {
    incomeStatement: history[0].incomeStatement,
    balanceSheet: history[0].balanceSheet,
    cashFlow: history[0].cashFlow,
    history,
    currency: data?.General?.CurrencyCode || null,
    timestamp: new Date().toISOString()
  };
}

/**
 * Delayed/EOD price quote. Market cap comes from fundamentals Highlights
 * (the real-time endpoint does not carry it).
 */
async function getCurrentPrice(symbol) {
  if (!isConfigured()) return null;

  try {
    const { data } = await axios.get(`${BASE_URL}/real-time/${encodeURIComponent(symbol)}`, {
      params: { api_token: apiToken(), fmt: 'json' },
      timeout: 8000
    });

    if (data === null || data.close === undefined) return null;

    let marketCap = 0;
    try {
      const fundamentals = await fetchFundamentals(symbol);
      marketCap = num(fundamentals?.Highlights?.MarketCapitalization);
    } catch (e) {
      // fundamentals unavailable — proceed with price only
    }

    return {
      currentPrice: num(data.close),
      previousClose: num(data.previousClose),
      change: num(data.change),
      changePercent: num(data.change_p),
      marketCap,
      volume: num(data.volume),
      averageVolume: num(data.volume),
      fiftyTwoWeekHigh: 0,
      fiftyTwoWeekLow: 0,
      marketDataSource: 'eodhd',
      asOf: new Date().toISOString()
    };
  } catch (error) {
    console.warn(`EODHD price error for ${symbol}:`, error.message);
    return null;
  }
}

module.exports = {
  isConfigured,
  searchCompany,
  getCompanyOverview,
  getFinancialStatements,
  getCurrentPrice
};
