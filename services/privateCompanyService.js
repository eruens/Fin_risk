/**
 * Private Company Service
 *
 * Ingestion, validation, and normalization of user-supplied financial statements
 * for private (non-listed) companies — suppliers, subsidiaries, and M&A targets
 * that have no ticker coverage.
 *
 * Responsibilities:
 *  - Validate submitted statement fields (types, signs, internal consistency).
 *  - Normalize into the same internal shape produced by financialDataService,
 *    so the ratio calculator and AI layer work identically for public and private.
 *  - Classify completeness: 'full' vs 'limited' data mode. In limited mode,
 *    downstream consumers restrict claims and flag reduced confidence.
 *
 * All figures are expected in the same currency and unit (whole units, not
 * thousands/millions) — the caller declares currency for labeling only.
 */

// Required to compute Altman Z' / Z'' and the core ratio set.
const REQUIRED_FIELDS = [
  'totalRevenue',
  'totalAssets',
  'totalLiabilities',
  'totalCurrentAssets',
  'totalCurrentLiabilities',
  'totalShareholderEquity'
];

// Improve coverage/confidence but are not strictly required.
const OPTIONAL_FIELDS = [
  'netIncome',
  'grossProfit',
  'operatingIncome',
  'ebit',
  'interestExpense',
  'retainedEarnings',
  'cash',
  'inventory',
  'accountsReceivable',
  'longTermDebt',
  'shortTermDebt',
  'operatingCashflow',
  'capitalExpenditures'
];

const ALL_FIELDS = [...REQUIRED_FIELDS, ...OPTIONAL_FIELDS];

class PrivateCompanyService {
  /**
   * Validate and normalize a private-company submission.
   *
   * @param {Object} submission
   *   {
   *     name: string (required),
   *     industry?: string,
   *     sector?: string,
   *     companyType?: 'manufacturing' | 'non-manufacturing',
   *     fiscalPeriodEnd?: 'YYYY-MM-DD',
   *     currency?: string (label only, default 'USD'),
   *     financials: { <field>: number, ... }
   *   }
   * @returns {Object} { company, financials, validation }
   * @throws {Error} when required fields are missing or invalid
   */
  prepareSubmission(submission) {
    const errors = [];
    const warnings = [];

    if (!submission || typeof submission !== 'object') {
      throw new Error('Submission body is required');
    }
    if (!submission.name || typeof submission.name !== 'string' || !submission.name.trim()) {
      errors.push('Company name is required');
    }

    const rawFinancials = submission.financials || {};
    const parsed = {};

    for (const field of ALL_FIELDS) {
      const value = rawFinancials[field];
      if (value === undefined || value === null || value === '') {
        parsed[field] = null;
        continue;
      }
      const num = typeof value === 'number' ? value : Number(String(value).replace(/[,\s$]/g, ''));
      if (Number.isNaN(num) || !Number.isFinite(num)) {
        errors.push(`Field "${field}" is not a valid number: ${value}`);
        parsed[field] = null;
      } else {
        parsed[field] = num;
      }
    }

    for (const field of REQUIRED_FIELDS) {
      if (parsed[field] === null) {
        errors.push(`Required field missing: ${field}`);
      }
    }

    // Sign and magnitude sanity checks (only when values are present).
    const nonNegative = ['totalRevenue', 'totalAssets', 'totalCurrentAssets', 'totalCurrentLiabilities', 'cash', 'inventory', 'accountsReceivable', 'longTermDebt', 'shortTermDebt', 'interestExpense'];
    for (const field of nonNegative) {
      if (parsed[field] !== null && parsed[field] < 0) {
        errors.push(`Field "${field}" cannot be negative`);
      }
    }
    if (parsed.totalAssets !== null && parsed.totalCurrentAssets !== null && parsed.totalCurrentAssets > parsed.totalAssets) {
      errors.push('Current assets exceed total assets — check units and figures');
    }
    if (parsed.totalLiabilities !== null && parsed.totalCurrentLiabilities !== null && parsed.totalCurrentLiabilities > parsed.totalLiabilities) {
      errors.push('Current liabilities exceed total liabilities — check units and figures');
    }

    // Balance-sheet tie check (2% tolerance): A = L + E.
    if (parsed.totalAssets !== null && parsed.totalLiabilities !== null && parsed.totalShareholderEquity !== null) {
      const implied = parsed.totalLiabilities + parsed.totalShareholderEquity;
      const gap = Math.abs(parsed.totalAssets - implied);
      if (parsed.totalAssets > 0 && gap / parsed.totalAssets > 0.02) {
        warnings.push(
          `Balance sheet does not tie within 2%: assets ${parsed.totalAssets} vs liabilities+equity ${implied}. Results flagged as reduced confidence.`
        );
      }
    }

    if (errors.length > 0) {
      const err = new Error(`Private company submission failed validation: ${errors.join('; ')}`);
      err.validationErrors = errors;
      throw err;
    }

    // Derivations for missing optional fields (each disclosed as a warning).
    if (parsed.ebit === null && parsed.operatingIncome !== null) {
      parsed.ebit = parsed.operatingIncome;
      warnings.push('EBIT not provided — operating income used as proxy');
    }
    if (parsed.retainedEarnings === null) {
      warnings.push('Retained earnings not provided — Altman B-term set to zero, which typically understates the score for mature profitable firms and overstates it for firms with accumulated deficits');
      parsed.retainedEarnings = 0;
    }
    if (parsed.netIncome === null) {
      warnings.push('Net income not provided — profitability ratios will show N/A');
    }
    if (parsed.operatingCashflow === null) {
      warnings.push('Operating cash flow not provided — cash-flow coverage ratios and the Ohlson FUTL term will be degraded');
    }

    const providedOptional = OPTIONAL_FIELDS.filter((f) => rawFinancials[f] !== undefined && rawFinancials[f] !== null && rawFinancials[f] !== '').length;
    const dataMode = providedOptional >= 6 ? 'full' : 'limited';
    if (dataMode === 'limited') {
      warnings.push('Limited-data mode: fewer than 6 optional fields supplied. Treat the output as a preliminary screen, not a complete assessment.');
    }

    const fiscalPeriodEnd = this.validateDate(submission.fiscalPeriodEnd) || null;
    if (!fiscalPeriodEnd) {
      warnings.push('Fiscal period end not provided — statements cannot be vintage-checked');
    }

    const company = {
      name: submission.name.trim(),
      ticker: null,
      ownership: 'private',
      industry: submission.industry?.trim() || 'Not specified',
      sector: submission.sector?.trim() || 'Not specified',
      companyType: submission.companyType === 'manufacturing' ? 'manufacturing' : 'non-manufacturing',
      currency: (submission.currency || 'USD').toUpperCase(),
      description: 'Private company — financials supplied by user'
    };

    const workingCapital = parsed.totalCurrentAssets - parsed.totalCurrentLiabilities;

    const financials = {
      incomeStatement: {
        fiscalDateEnding: fiscalPeriodEnd,
        totalRevenue: parsed.totalRevenue,
        grossProfit: parsed.grossProfit ?? 0,
        operatingIncome: parsed.operatingIncome ?? 0,
        netIncome: parsed.netIncome ?? 0,
        ebit: parsed.ebit ?? parsed.operatingIncome ?? 0,
        ebitda: null,
        incomeBeforeTax: null,
        interestExpense: parsed.interestExpense ?? 0
      },
      balanceSheet: {
        fiscalDateEnding: fiscalPeriodEnd,
        totalAssets: parsed.totalAssets,
        totalCurrentAssets: parsed.totalCurrentAssets,
        totalCurrentLiabilities: parsed.totalCurrentLiabilities,
        totalLiabilities: parsed.totalLiabilities,
        totalShareholderEquity: parsed.totalShareholderEquity,
        retainedEarnings: parsed.retainedEarnings,
        workingCapital,
        longTermDebt: parsed.longTermDebt ?? 0,
        shortTermDebt: parsed.shortTermDebt ?? 0,
        cash: parsed.cash ?? 0,
        inventory: parsed.inventory ?? 0,
        accountsReceivable: parsed.accountsReceivable ?? 0
      },
      cashFlow: {
        fiscalDateEnding: fiscalPeriodEnd,
        operatingCashflow: parsed.operatingCashflow ?? 0,
        capitalExpenditures: parsed.capitalExpenditures ?? 0,
        freeCashFlow:
          parsed.operatingCashflow !== null && parsed.capitalExpenditures !== null
            ? parsed.operatingCashflow - parsed.capitalExpenditures
            : parsed.operatingCashflow ?? 0
      },
      dataSource: 'user-supplied',
      fiscalPeriodEnd,
      timestamp: new Date().toISOString()
    };

    // Optional prior years enable trend analysis and the full Ohlson INTWO/CHIN terms.
    // Each prior year must carry the same required fields; invalid years are skipped with a warning.
    const history = [
      {
        fiscalDateEnding: fiscalPeriodEnd,
        incomeStatement: financials.incomeStatement,
        balanceSheet: financials.balanceSheet,
        cashFlow: financials.cashFlow
      }
    ];

    if (Array.isArray(submission.priorYears)) {
      for (const [index, prior] of submission.priorYears.entries()) {
        try {
          history.push(this.normalizePriorYear(prior, index));
        } catch (error) {
          warnings.push(`Prior year ${index + 1} skipped: ${error.message}`);
        }
      }
      // Keep newest-first ordering (matches the provider-sourced history shape).
      history.sort((a, b) => String(b.fiscalDateEnding || '').localeCompare(String(a.fiscalDateEnding || '')));
    }
    financials.history = history;

    return {
      company,
      financials,
      validation: {
        dataMode,
        warnings,
        fieldsProvided: ALL_FIELDS.filter((f) => rawFinancials[f] !== undefined && rawFinancials[f] !== null && rawFinancials[f] !== ''),
        fieldsMissing: OPTIONAL_FIELDS.filter((f) => rawFinancials[f] === undefined || rawFinancials[f] === null || rawFinancials[f] === '')
      }
    };
  }

  /**
   * Normalize one optional prior-year entry into a history snapshot.
   * Requires the same 6 core fields as the primary submission.
   */
  normalizePriorYear(prior, index) {
    if (!prior || typeof prior !== 'object' || !prior.financials) {
      throw new Error('missing financials object');
    }
    const fiscalPeriodEnd = this.validateDate(prior.fiscalPeriodEnd);
    if (!fiscalPeriodEnd) {
      throw new Error('fiscalPeriodEnd is required for prior years (YYYY-MM-DD)');
    }

    const parsed = {};
    for (const field of ALL_FIELDS) {
      const value = prior.financials[field];
      if (value === undefined || value === null || value === '') {
        parsed[field] = null;
        continue;
      }
      const num = typeof value === 'number' ? value : Number(String(value).replace(/[,\s$]/g, ''));
      if (Number.isNaN(num) || !Number.isFinite(num)) {
        throw new Error(`field "${field}" is not a valid number`);
      }
      parsed[field] = num;
    }

    for (const field of REQUIRED_FIELDS) {
      if (parsed[field] === null) {
        throw new Error(`required field missing: ${field}`);
      }
    }

    return {
      fiscalDateEnding: fiscalPeriodEnd,
      incomeStatement: {
        fiscalDateEnding: fiscalPeriodEnd,
        totalRevenue: parsed.totalRevenue,
        grossProfit: parsed.grossProfit ?? 0,
        operatingIncome: parsed.operatingIncome ?? 0,
        netIncome: parsed.netIncome ?? 0,
        ebit: parsed.ebit ?? parsed.operatingIncome ?? 0,
        interestExpense: parsed.interestExpense ?? 0
      },
      balanceSheet: {
        fiscalDateEnding: fiscalPeriodEnd,
        totalAssets: parsed.totalAssets,
        totalCurrentAssets: parsed.totalCurrentAssets,
        totalCurrentLiabilities: parsed.totalCurrentLiabilities,
        totalLiabilities: parsed.totalLiabilities,
        totalShareholderEquity: parsed.totalShareholderEquity,
        retainedEarnings: parsed.retainedEarnings ?? 0,
        workingCapital: parsed.totalCurrentAssets - parsed.totalCurrentLiabilities,
        longTermDebt: parsed.longTermDebt ?? 0,
        shortTermDebt: parsed.shortTermDebt ?? 0,
        cash: parsed.cash ?? 0,
        inventory: parsed.inventory ?? 0
      },
      cashFlow: {
        fiscalDateEnding: fiscalPeriodEnd,
        operatingCashflow: parsed.operatingCashflow ?? 0,
        capitalExpenditures: parsed.capitalExpenditures ?? 0,
        freeCashFlow:
          parsed.operatingCashflow !== null && parsed.capitalExpenditures !== null
            ? parsed.operatingCashflow - parsed.capitalExpenditures
            : parsed.operatingCashflow ?? 0
      }
    };
  }

  validateDate(value) {
    if (!value || typeof value !== 'string') return null;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    return value;
  }

  /**
   * Field metadata for building the input form / CSV template on the frontend.
   */
  getFieldSchema() {
    return {
      required: [
        { key: 'totalRevenue', label: 'Total revenue (annual)', statement: 'income' },
        { key: 'totalAssets', label: 'Total assets', statement: 'balance' },
        { key: 'totalLiabilities', label: 'Total liabilities', statement: 'balance' },
        { key: 'totalCurrentAssets', label: 'Total current assets', statement: 'balance' },
        { key: 'totalCurrentLiabilities', label: 'Total current liabilities', statement: 'balance' },
        { key: 'totalShareholderEquity', label: 'Total shareholder equity', statement: 'balance' }
      ],
      optional: [
        { key: 'netIncome', label: 'Net income', statement: 'income' },
        { key: 'grossProfit', label: 'Gross profit', statement: 'income' },
        { key: 'operatingIncome', label: 'Operating income', statement: 'income' },
        { key: 'ebit', label: 'EBIT', statement: 'income' },
        { key: 'interestExpense', label: 'Interest expense', statement: 'income' },
        { key: 'retainedEarnings', label: 'Retained earnings', statement: 'balance' },
        { key: 'cash', label: 'Cash & equivalents', statement: 'balance' },
        { key: 'inventory', label: 'Inventory', statement: 'balance' },
        { key: 'accountsReceivable', label: 'Accounts receivable', statement: 'balance' },
        { key: 'longTermDebt', label: 'Long-term debt', statement: 'balance' },
        { key: 'shortTermDebt', label: 'Short-term debt', statement: 'balance' },
        { key: 'operatingCashflow', label: 'Operating cash flow', statement: 'cashflow' },
        { key: 'capitalExpenditures', label: 'Capital expenditures', statement: 'cashflow' }
      ]
    };
  }
}

module.exports = new PrivateCompanyService();
