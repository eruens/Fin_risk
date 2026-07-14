/**
 * SEC EDGAR provider — free, public-domain fundamentals for SEC filers.
 *
 * Covers two filer populations:
 *  - Domestic US filers (10-K, US-GAAP tags)
 *  - Foreign private issuers (20-F / 40-F, IFRS or US-GAAP tags) — global
 *    blue-chips with US listings/ADRs such as Toyota, SAP, Shell, Sony.
 *
 * Data sources (no API key required; SEC asks for a declared User-Agent):
 * - Ticker/CIK map:  https://www.sec.gov/files/company_tickers.json
 * - Company facts:   https://data.sec.gov/api/xbrl/companyfacts/CIK##########.json
 * - Submissions:     https://data.sec.gov/submissions/CIK##########.json (SIC / industry)
 *
 * Accuracy guardrails (see README methodology notes):
 *  1. ONE reporting basis per company — a single (taxonomy, filing form,
 *     currency) combination is detected from the filings and used for every
 *     concept in every year. Currencies are never mixed across periods.
 *  2. Missing concepts are recorded in `caveats` rather than silently zeroed
 *     without disclosure.
 *  3. Foreign-filer output is labeled (`sourceLabel: 'secEdgar20F'`, plus
 *     `currency` and `accountingStandard`) so lineage shows exactly what the
 *     scores were computed from.
 *  4. Shares outstanding are NOT returned for foreign filers (ADR unit vs
 *     ordinary share ambiguity) — the app then degrades to book-equity
 *     Altman variants instead of risking a wrong market cap.
 *
 * Unlike commercial vendors, EDGAR data carries no redistribution-license
 * restrictions. Coverage: SEC filers only, annual periods, XBRL era (2009+).
 */

const axios = require('axios');
const NodeCache = require('node-cache');

// Ticker map and company facts change at most daily; cache aggressively.
const cache = new NodeCache({ stdTTL: 6 * 60 * 60 });
const TICKER_MAP_TTL = 24 * 60 * 60;

const TICKER_MAP_URL = 'https://www.sec.gov/files/company_tickers.json';
const COMPANY_FACTS_URL = (cik) => `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;
const SUBMISSIONS_URL = (cik) => `https://data.sec.gov/submissions/CIK${cik}.json`;

const DOMESTIC_FORMS = new Set(['10-K', '10-K/A']);
const FOREIGN_FORMS = new Set(['20-F', '20-F/A', '40-F', '40-F/A']);

function userAgent() {
  return (
    process.env.SEC_EDGAR_USER_AGENT ||
    'FinancialHealthAnalyzer research@example.com'
  );
}

function httpHeaders() {
  return { 'User-Agent': userAgent(), 'Accept-Encoding': 'gzip, deflate' };
}

function padCik(cik) {
  return String(cik).padStart(10, '0');
}

/**
 * Load and cache the SEC ticker → CIK map (~10k filers incl. ADRs).
 * @returns {Promise<Array<{ticker: string, cik: string, name: string}>>}
 */
async function loadTickerMap() {
  const cached = cache.get('sec_ticker_map');
  if (cached) return cached;

  const { data } = await axios.get(TICKER_MAP_URL, {
    headers: httpHeaders(),
    timeout: 15000
  });

  const entries = Object.values(data || {}).map((row) => ({
    ticker: String(row.ticker || '').toUpperCase(),
    cik: padCik(row.cik_str),
    name: row.title || ''
  }));

  if (entries.length === 0) {
    throw new Error('SEC ticker map returned no entries');
  }

  cache.set('sec_ticker_map', entries, TICKER_MAP_TTL);
  return entries;
}

/**
 * Resolve a ticker or company name against the SEC filer list.
 * @returns {Promise<{ticker: string, cik: string, name: string} | null>}
 */
async function resolveCompany(query) {
  const entries = await loadTickerMap();
  const normalized = String(query || '').trim().toUpperCase();
  if (!normalized) return null;

  const exactTicker = entries.find((e) => e.ticker === normalized);
  if (exactTicker) return exactTicker;

  // Name matching: exact name, then prefix, then substring — prefer shorter
  // (more canonical) names to avoid e.g. "Apple Hospitality" over "Apple Inc".
  const byName = entries
    .filter((e) => e.name.toUpperCase().includes(normalized))
    .sort((a, b) => {
      const aExact = a.name.toUpperCase() === normalized ? 0 : 1;
      const bExact = b.name.toUpperCase() === normalized ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      const aPrefix = a.name.toUpperCase().startsWith(normalized) ? 0 : 1;
      const bPrefix = b.name.toUpperCase().startsWith(normalized) ? 0 : 1;
      if (aPrefix !== bPrefix) return aPrefix - bPrefix;
      return a.name.length - b.name.length;
    });

  return byName[0] || null;
}

/** Fetch SIC/industry metadata from the submissions endpoint. */
async function getSubmissionMeta(cik) {
  const cacheKey = `sec_meta_${cik}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const { data } = await axios.get(SUBMISSIONS_URL(cik), {
    headers: httpHeaders(),
    timeout: 15000
  });

  const meta = {
    name: data?.name || null,
    sic: data?.sic != null ? String(data.sic) : null,
    sicDescription: data?.sicDescription || null,
    exchanges: data?.exchanges || [],
    tickers: data?.tickers || []
  };
  cache.set(cacheKey, meta);
  return meta;
}

async function getCompanyFacts(cik) {
  const cacheKey = `sec_facts_${cik}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const { data } = await axios.get(COMPANY_FACTS_URL(cik), {
    headers: httpHeaders(),
    timeout: 20000
  });
  cache.set(cacheKey, data);
  return data;
}

/**
 * Extract annual values for a concept from one namespace, restricted to one
 * filing-form family and ONE currency, deduped by period end (latest filing
 * wins), newest first.
 *
 * Fallback concepts are merged PER FISCAL YEAR, not per concept: filers
 * switch tags over time (e.g. Caterpillar moved NetIncomeLoss → ProfitLoss
 * in 2011), so "first concept with any data" would silently return a stale
 * series and zero out recent years.
 *
 * @param {object} nsFacts - facts['us-gaap'] or facts['ifrs-full']
 * @param {string[]} conceptNames - ordered fallback list of XBRL tags
 * @param {boolean} instant - true for balance-sheet (point-in-time) concepts
 * @param {Set<string>} forms - allowed filing forms
 * @param {string} currency - unit key (e.g. 'USD', 'JPY', 'EUR')
 * @param {'priority'|'max'} mergeStrategy - 'priority': earlier concepts win,
 *   later ones only fill missing years. 'max': largest magnitude per year wins
 *   (for total-vs-component tag ambiguity, e.g. cost of revenue).
 * @returns {Array<{end: string, val: number}>}
 */
function annualSeries(nsFacts, conceptNames, instant, forms, currency, mergeStrategy = 'priority') {
  const perConcept = [];
  for (const concept of conceptNames) {
    const units = nsFacts?.[concept]?.units;
    if (!units) continue;
    const arr = units[currency];
    if (!Array.isArray(arr)) continue;

    const annuals = arr.filter((x) => {
      if (!forms.has(x.form) || x.val === undefined || x.val === null) return false;
      if (instant) return true;
      if (!x.start || !x.end) return false;
      const days = (new Date(x.end) - new Date(x.start)) / 86400000;
      return days > 300 && days < 400; // full fiscal year, not a quarter
    });
    if (annuals.length === 0) continue;

    const byEnd = new Map();
    for (const x of annuals) {
      const prev = byEnd.get(x.end);
      if (!prev || (x.filed || '') >= (prev.filed || '')) byEnd.set(x.end, x);
    }
    perConcept.push(byEnd);
  }
  if (perConcept.length === 0) return [];

  const merged = new Map();
  for (const byEnd of perConcept) {
    for (const [end, x] of byEnd) {
      if (!merged.has(end)) {
        merged.set(end, x);
      } else if (mergeStrategy === 'max' && Math.abs(x.val) > Math.abs(merged.get(end).val)) {
        merged.set(end, x);
      }
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => (a.end < b.end ? 1 : -1))
    .map((x) => ({ end: x.end, val: x.val }));
}

/** Look up a concept value for a specific fiscal period end. */
function valueAt(series, end) {
  const hit = series.find((x) => x.end === end);
  return hit ? hit.val : null;
}

// Ordered XBRL tag fallbacks per internal field — US-GAAP taxonomy.
const US_GAAP_CONCEPTS = {
  revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet', 'RevenueFromContractWithCustomerIncludingAssessedTax'],
  grossProfit: ['GrossProfit'],
  costOfRevenue: ['CostOfGoodsAndServicesSold', 'CostOfRevenue', 'CostOfGoodsSold'],
  operatingIncome: ['OperatingIncomeLoss'],
  netIncome: ['NetIncomeLoss', 'ProfitLoss'],
  incomeBeforeTax: [
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest',
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'
  ],
  interestExpense: ['InterestExpense', 'InterestExpenseNonoperating', 'InterestExpenseDebt', 'InterestAndDebtExpense'],
  depreciationAmortization: ['DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'DepreciationAmortizationAndAccretionNet'],

  totalAssets: ['Assets'],
  currentAssets: ['AssetsCurrent'],
  currentLiabilities: ['LiabilitiesCurrent'],
  totalLiabilities: ['Liabilities'],
  equity: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
  retainedEarnings: ['RetainedEarningsAccumulatedDeficit'],
  longTermDebt: ['LongTermDebtNoncurrent', 'LongTermDebt'],
  shortTermDebt: ['DebtCurrent', 'LongTermDebtCurrent', 'ShortTermBorrowings'],
  cash: ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'],
  inventory: ['InventoryNet'],

  operatingCashflow: ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'],
  capex: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets']
};

// Ordered XBRL tag fallbacks per internal field — IFRS taxonomy (20-F filers).
// Verified against live Toyota (JPY) and SAP (EUR) company facts.
const IFRS_CONCEPTS = {
  revenue: ['Revenue', 'RevenueFromContractsWithCustomers', 'RevenueFromSaleOfGoods'],
  grossProfit: ['GrossProfit'],
  costOfRevenue: ['CostOfSales'],
  operatingIncome: ['ProfitLossFromOperatingActivities'],
  netIncome: ['ProfitLoss', 'ProfitLossAttributableToOwnersOfParent'],
  incomeBeforeTax: ['ProfitLossBeforeTax'],
  interestExpense: ['InterestExpense', 'FinanceCosts'],
  depreciationAmortization: ['DepreciationAndAmortisationExpense', 'DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss'],

  totalAssets: ['Assets'],
  currentAssets: ['CurrentAssets'],
  currentLiabilities: ['CurrentLiabilities'],
  totalLiabilities: ['Liabilities'],
  equity: ['Equity', 'EquityAttributableToOwnersOfParent'],
  retainedEarnings: ['RetainedEarnings'],
  longTermDebt: ['LongtermBorrowings', 'NoncurrentPortionOfNoncurrentBorrowings', 'Borrowings'],
  shortTermDebt: ['ShorttermBorrowings', 'CurrentPortionOfLongtermBorrowings', 'CurrentBorrowings'],
  cash: ['CashAndCashEquivalents'],
  inventory: ['Inventories'],

  operatingCashflow: ['CashFlowsFromUsedInOperatingActivities'],
  capex: [
    'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities',
    'PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets',
    'AdditionsOtherThanThroughBusinessCombinationsPropertyPlantAndEquipment'
  ]
};

// Balance-sheet (point-in-time) fields.
const INSTANT_FIELDS = new Set([
  'totalAssets', 'currentAssets', 'currentLiabilities', 'totalLiabilities',
  'equity', 'retainedEarnings', 'longTermDebt', 'shortTermDebt', 'cash', 'inventory'
]);

// Fields whose absence materially weakens the analysis → disclosed as caveats.
const CRITICAL_FIELDS = [
  'revenue', 'netIncome', 'totalAssets', 'currentAssets',
  'currentLiabilities', 'totalLiabilities', 'equity', 'retainedEarnings'
];

/**
 * Detect the single reporting basis for a filer: which taxonomy
 * (us-gaap vs ifrs-full), filing-form family (10-K vs 20-F/40-F), and
 * currency carries the most CURRENT annual balance-sheet data.
 *
 * Newest period end wins — this correctly handles standard switches
 * (e.g. Toyota moved US-GAAP → IFRS in FY2021, so its us-gaap facts are
 * stale and its ifrs-full/JPY facts are current). Ties break toward more
 * periods, then domestic filings, then USD.
 *
 * @returns {{namespace: string, forms: Set<string>, formLabel: string,
 *            currency: string, accountingStandard: string} | null}
 */
function detectReportingBasis(facts) {
  const candidates = [];

  for (const [namespace, standard] of [['us-gaap', 'US-GAAP'], ['ifrs-full', 'IFRS']]) {
    const nsFacts = facts?.facts?.[namespace];
    const assetUnits = nsFacts?.Assets?.units;
    if (!assetUnits) continue;

    for (const currency of Object.keys(assetUnits)) {
      for (const [forms, formLabel] of [[DOMESTIC_FORMS, '10-K'], [FOREIGN_FORMS, '20-F']]) {
        const series = annualSeries(nsFacts, ['Assets'], true, forms, currency);
        if (series.length === 0) continue;
        candidates.push({
          namespace,
          forms,
          formLabel,
          currency,
          accountingStandard: standard,
          newest: series[0].end,
          count: series.length
        });
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.newest !== b.newest) return a.newest < b.newest ? 1 : -1;
    if (a.count !== b.count) return b.count - a.count;
    const aDomestic = a.formLabel === '10-K' ? 0 : 1;
    const bDomestic = b.formLabel === '10-K' ? 0 : 1;
    if (aDomestic !== bDomestic) return aDomestic - bDomestic;
    const aUsd = a.currency === 'USD' ? 0 : 1;
    const bUsd = b.currency === 'USD' ? 0 : 1;
    return aUsd - bUsd;
  });

  return candidates[0];
}

/**
 * Build the internal statements shape (matching FMP/Alpha Vantage mappers)
 * from EDGAR XBRL company facts. Up to 5 annual periods, newest first.
 * Handles both domestic 10-K (US-GAAP) and foreign 20-F/40-F (IFRS) filers.
 *
 * @param {string} ticker
 * @returns {Promise<object>} statements triple + history + lineage fields
 *   (sourceLabel, filingForm, currency, accountingStandard, caveats)
 */
async function getFinancialStatements(ticker) {
  const company = await resolveCompany(ticker);
  if (!company) {
    throw new Error(`SEC EDGAR: no SEC filer found for "${ticker}"`);
  }

  const facts = await getCompanyFacts(company.cik);
  const basis = detectReportingBasis(facts);
  if (!basis) {
    throw new Error(`SEC EDGAR: no annual XBRL facts for ${ticker} (CIK ${company.cik})`);
  }

  const nsFacts = facts.facts[basis.namespace];
  const concepts = basis.namespace === 'ifrs-full' ? IFRS_CONCEPTS : US_GAAP_CONCEPTS;
  const isForeign = basis.formLabel === '20-F';

  const series = {};
  for (const [field, tags] of Object.entries(concepts)) {
    // Cost-of-revenue tags are ambiguous between totals and components across
    // filers; take the largest magnitude per year (components < total).
    const strategy = field === 'costOfRevenue' ? 'max' : 'priority';
    series[field] = annualSeries(nsFacts, tags, INSTANT_FIELDS.has(field), basis.forms, basis.currency, strategy);
  }

  // Periods are keyed on balance-sheet (Assets) fiscal year ends.
  const periodEnds = series.totalAssets.slice(0, 5).map((x) => x.end);
  if (periodEnds.length === 0) {
    throw new Error(`SEC EDGAR: no annual balance-sheet periods for ${ticker}`);
  }

  // Guardrail 2: disclose critical concepts missing in the latest period.
  const caveats = [];
  for (const field of CRITICAL_FIELDS) {
    if (valueAt(series[field], periodEnds[0]) === null) {
      caveats.push(`${field} not tagged in latest ${basis.formLabel} filing — treated as 0 in ratios`);
    }
  }
  if (valueAt(series.capex, periodEnds[0]) === null) {
    caveats.push('capital expenditures not tagged — free cash flow equals operating cash flow');
  }
  if (isForeign) {
    caveats.push(
      `Foreign SEC filer (${basis.formLabel}, ${basis.accountingStandard}, reported in ${basis.currency}); ` +
      'distress models were calibrated on US-GAAP samples — interpret cross-border scores with that context'
    );
  }

  const history = periodEnds
    .map((end) => {
      const revenue = valueAt(series.revenue, end);
      const netIncome = valueAt(series.netIncome, end);
      if (revenue === null && netIncome === null) return null;

      const operatingIncome = valueAt(series.operatingIncome, end) || 0;
      const incomeBeforeTax = valueAt(series.incomeBeforeTax, end);
      const interestExpense = Math.abs(valueAt(series.interestExpense, end) || 0);
      // EBIT: pre-tax income plus interest when both are tagged, else operating income.
      const ebit = incomeBeforeTax !== null ? incomeBeforeTax + interestExpense : operatingIncome;
      const da = valueAt(series.depreciationAmortization, end) || 0;

      let grossProfit = valueAt(series.grossProfit, end);
      if (grossProfit === null) {
        const cost = valueAt(series.costOfRevenue, end);
        grossProfit = revenue !== null && cost !== null ? revenue - cost : 0;
      }

      const currentAssets = valueAt(series.currentAssets, end) || 0;
      const currentLiabilities = valueAt(series.currentLiabilities, end) || 0;
      const totalAssets = valueAt(series.totalAssets, end) || 0;
      const equity = valueAt(series.equity, end) || 0;
      let totalLiabilities = valueAt(series.totalLiabilities, end);
      if (totalLiabilities === null && totalAssets && equity) {
        totalLiabilities = totalAssets - equity;
      }

      const operatingCashflow = valueAt(series.operatingCashflow, end) || 0;
      const capex = Math.abs(valueAt(series.capex, end) || 0);

      return {
        fiscalDateEnding: end,
        incomeStatement: {
          fiscalDateEnding: end,
          totalRevenue: revenue || 0,
          grossProfit: grossProfit || 0,
          operatingIncome,
          netIncome: netIncome || 0,
          ebit,
          ebitda: ebit + da,
          incomeBeforeTax: incomeBeforeTax || 0,
          interestExpense
        },
        balanceSheet: {
          fiscalDateEnding: end,
          totalAssets,
          totalCurrentAssets: currentAssets,
          totalCurrentLiabilities: currentLiabilities,
          totalLiabilities: totalLiabilities || 0,
          totalShareholderEquity: equity,
          retainedEarnings: valueAt(series.retainedEarnings, end) || 0,
          workingCapital: currentAssets - currentLiabilities,
          longTermDebt: valueAt(series.longTermDebt, end) || 0,
          shortTermDebt: valueAt(series.shortTermDebt, end) || 0,
          cash: valueAt(series.cash, end) || 0,
          inventory: valueAt(series.inventory, end) || 0
        },
        cashFlow: {
          fiscalDateEnding: end,
          operatingCashflow,
          capitalExpenditures: capex,
          freeCashFlow: operatingCashflow - capex
        }
      };
    })
    .filter(Boolean);

  if (history.length === 0) {
    throw new Error(`SEC EDGAR: could not assemble any annual period for ${ticker}`);
  }

  return {
    incomeStatement: history[0].incomeStatement,
    balanceSheet: history[0].balanceSheet,
    cashFlow: history[0].cashFlow,
    history,
    sourceLabel: isForeign ? 'secEdgar20F' : 'secEdgar',
    filingForm: basis.formLabel,
    currency: basis.currency,
    accountingStandard: basis.accountingStandard,
    caveats,
    timestamp: new Date().toISOString()
  };
}

/**
 * Whether this filer reports on foreign forms (20-F/40-F). Used to guard
 * ADR share-count ambiguity.
 */
async function isForeignFiler(ticker) {
  const company = await resolveCompany(ticker);
  if (!company) return false;
  const facts = await getCompanyFacts(company.cik);
  const basis = detectReportingBasis(facts);
  return basis ? basis.formLabel === '20-F' : false;
}

/**
 * Latest common shares outstanding from dei facts (10-K/10-Q cover pages).
 * Lets the app compute market cap (shares × price) when the price source
 * doesn't carry it.
 *
 * Guardrail 4: returns null for foreign (20-F/40-F) filers — their dei share
 * counts may reference ordinary shares while the US quote is per ADR unit,
 * and the ADR ratio is not in the structured data. Wrong market cap is worse
 * than none (the Altman engine degrades to book-equity variants cleanly).
 *
 * @returns {Promise<number | null>}
 */
async function getSharesOutstanding(ticker) {
  try {
    const company = await resolveCompany(ticker);
    if (!company) return null;

    const facts = await getCompanyFacts(company.cik);
    const basis = detectReportingBasis(facts);
    if (!basis || basis.formLabel !== '10-K') return null;

    const entries = facts?.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares;
    if (!Array.isArray(entries) || entries.length === 0) return null;
    const latest = entries.reduce((a, b) => ((a.end || '') >= (b.end || '') ? a : b));
    return Number.isFinite(latest?.val) && latest.val > 0 ? latest.val : null;
  } catch (err) {
    console.warn(`SEC EDGAR shares outstanding failed for ${ticker}:`, err.message);
    return null;
  }
}

/**
 * Minimal company overview from EDGAR metadata. Market-derived fields are
 * left null — the price/market-cap layer (Yahoo/FMP/EODHD) fills those.
 */
async function getCompanyOverview(ticker) {
  const company = await resolveCompany(ticker);
  if (!company) return null;

  let sicDescription = null;
  let sic = null;
  try {
    const meta = await getSubmissionMeta(company.cik);
    sicDescription = meta.sicDescription;
    sic = meta.sic;
  } catch (err) {
    console.warn(`SEC EDGAR submissions meta failed for ${ticker}:`, err.message);
  }

  return {
    ticker: company.ticker,
    name: company.name,
    description: '',
    sector: 'Unknown',
    industry: sicDescription || 'Unknown',
    sic,
    marketCap: 0,
    peRatio: null,
    pegRatio: null,
    bookValue: null,
    dividendPerShare: null,
    dividendYield: null,
    eps: null,
    revenuePerShareTTM: null,
    profitMargin: null,
    operatingMarginTTM: null,
    returnOnAssetsTTM: null,
    returnOnEquityTTM: null,
    revenueTTM: null,
    grossProfitTTM: null,
    ebitda: null,
    cik: company.cik
  };
}

module.exports = {
  resolveCompany,
  getCompanyOverview,
  getFinancialStatements,
  getSharesOutstanding,
  isForeignFiler
};
