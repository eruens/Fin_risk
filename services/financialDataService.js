const axios = require('axios');
const NodeCache = require('node-cache');
const { allowMockFinancialFallback } = require('../config/environment');
const premiumFundamentals = require('./dataProviders/premiumFundamentalsProvider');
const secEdgar = require('./dataProviders/secEdgarProvider');
const eodhd = require('./dataProviders/eodhdProvider');

// Cache for 5 minutes to avoid excessive API calls
const cache = new NodeCache({ stdTTL: 300 });

class FinancialDataService {
  constructor() {
    // Multiple data sources for redundancy
    this.dataSources = {
      alphavantage: {
        baseUrl: 'https://www.alphavantage.co/query',
        apiKey: process.env.ALPHA_VANTAGE_API_KEY,
        dailyLimit: 25,
        requestsToday: 0
      },
      financialModelingPrep: {
        baseUrl: 'https://financialmodelingprep.com/api/v3',
        apiKey: process.env.FINANCIAL_MODELING_PREP_API_KEY,
        dailyLimit: 250,
        requestsToday: 0
      },
      yahooFinance: {
        baseUrl: 'https://query1.finance.yahoo.com/v10/finance',
        apiKey: null, // Yahoo Finance doesn't require API key for basic data
        dailyLimit: 1000,
        requestsToday: 0
      },
      finnhub: {
        baseUrl: 'https://finnhub.io/api/v1',
        apiKey: process.env.FINNHUB_API_KEY,
        dailyLimit: 60,
        requestsToday: 0
      }
    };
    this.fmpAvailable = true;
  }

  isLegacyFmpError(error) {
    const status = error?.response?.status;
    const msg = error?.response?.data?.['Error Message'] || '';
    return status === 403 && typeof msg === 'string' && msg.includes('Legacy Endpoint');
  }

  markFmpUnavailableIfLegacy(error) {
    if (this.isLegacyFmpError(error)) {
      this.fmpAvailable = false;
      console.warn('FMP legacy endpoint detected. Disabling FMP source for this runtime.');
      return true;
    }
    return false;
  }

  allowMockFallback() {
    return allowMockFinancialFallback();
  }

  /**
   * EODHD-style global symbols carry an exchange suffix (VOD.LSE, SAP.XETRA,
   * 7203.TSE). Anything with a non-US suffix is routed to EODHD; plain
   * tickers and ".US" are treated as US and routed to SEC EDGAR first.
   */
  isNonUsSymbol(ticker) {
    const t = String(ticker || '').toUpperCase();
    const parts = t.split('.');
    if (parts.length < 2) return false;
    const suffix = parts[parts.length - 1];
    return suffix !== 'US';
  }

  /**
   * Resolve company name to ticker symbol
   * @param {string} companyInput - Company name or ticker
   * @returns {Promise<Object>} Company information with ticker
   */
  async resolveCompanyTicker(companyInput) {
    const cacheKey = `ticker_${companyInput.toLowerCase()}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;
  
    const normalizedInput = companyInput.trim().toUpperCase();
    
    try {
      console.log(`Searching for company: ${companyInput}`);

      // 1. Global symbols with an exchange suffix (VOD.LSE, SAP.XETRA) go
      //    straight to EODHD.
      if (this.isNonUsSymbol(normalizedInput) && eodhd.isConfigured()) {
        const overview = await eodhd.getCompanyOverview(normalizedInput);
        if (overview) {
          cache.set(cacheKey, overview);
          return overview;
        }
      }

      // 2. SEC EDGAR filer list (free, license-clean) covers all US-listed
      //    companies including foreign ADR filers.
      try {
        const edgarMatch = await secEdgar.resolveCompany(companyInput);
        if (edgarMatch) {
          console.log(`SEC EDGAR resolved: ${companyInput} → ${edgarMatch.ticker} (${edgarMatch.name})`);
          const overview = await this.getCompanyOverview(edgarMatch.ticker);
          cache.set(cacheKey, overview);
          return overview;
        }
      } catch (edgarError) {
        console.warn(`SEC EDGAR resolution failed for ${companyInput}:`, edgarError.message);
      }

      // 3. FMP search (US + some global)
      const fmpResult = await this.searchCompanyFMP(companyInput);
      if (fmpResult) {
        cache.set(cacheKey, fmpResult);
        return fmpResult;
      }

      // 4. EODHD global name search (60+ exchanges)
      if (eodhd.isConfigured()) {
        const globalMatch = await eodhd.searchCompany(companyInput);
        if (globalMatch) {
          console.log(`EODHD resolved: ${companyInput} → ${globalMatch.ticker} (${globalMatch.name})`);
          const overview = await eodhd.getCompanyOverview(globalMatch.ticker);
          if (overview) {
            cache.set(cacheKey, overview);
            return overview;
          }
        }
      }

      // 5. Direct ticker lookup (1-4 letters only)
      if (/^[A-Z]{1,4}$/.test(normalizedInput)) {
        console.log(`Direct ticker lookup: ${normalizedInput}`);
        const directResult = await this.getCompanyOverview(normalizedInput);
        cache.set(cacheKey, directResult);
        return directResult;
      }
  
      // 6. Fallback to Alpha Vantage search
      console.log(`Trying Alpha Vantage search for: ${companyInput}`);
      const searchResult = await this.searchCompanyByName(companyInput);
      if (searchResult) {
        cache.set(cacheKey, searchResult);
        return searchResult;
      }
  
      throw new Error(`Company not found: ${companyInput}`);
    } catch (error) {
      console.error(`Error resolving ticker for ${companyInput}:`, error.message);
      throw new Error(`Could not resolve company "${companyInput}". Please use the stock ticker symbol (e.g., AAPL for Apple) or check the spelling.`);
    }
  }

  /**
   * Search for company using Financial Modeling Prep API
   */
  async searchCompanyFMP(companyName) {
    if (!this.dataSources.financialModelingPrep.apiKey || !this.fmpAvailable) {
      console.warn('Financial Modeling Prep API key not configured');
      return null;
    }

    try {
      const response = await axios.get(
        `${this.dataSources.financialModelingPrep.baseUrl}/search`,
        {
          params: { 
            query: companyName,
            apikey: this.dataSources.financialModelingPrep.apiKey,
            limit: 10
          },
          timeout: 5000
        }
      );

      const results = response.data;
      if (results && results.length > 0) {
        // Find the best match - prefer US exchanges and exact name matches
        const bestMatch = results.find(company => 
          company.exchangeShortName === 'NASDAQ' || company.exchangeShortName === 'NYSE'
        ) || results[0];

        this.dataSources.financialModelingPrep.requestsToday += 1;
        
        console.log(`FMP search found: ${companyName} → ${bestMatch.symbol} (${bestMatch.name})`);
        
        // Get full company overview using the found ticker
        return await this.getCompanyOverview(bestMatch.symbol);
      }

      return null;
    } catch (error) {
      this.markFmpUnavailableIfLegacy(error);
      console.error(`FMP search error for ${companyName}:`, error.message);
      return null;
    }
  }

  /**
   * Search for company by name using Alpha Vantage
   */
  async searchCompanyByName(companyName) {
    if (!this.dataSources.alphavantage.apiKey) {
      console.warn('Alpha Vantage API key not configured, using fallback method');
      return null;
    }

    try {
      const response = await axios.get(this.dataSources.alphavantage.baseUrl, {
        params: {
          function: 'SYMBOL_SEARCH',
          keywords: companyName,
          apikey: this.dataSources.alphavantage.apiKey
        },
        timeout: 10000
      });

      const matches = response.data.bestMatches;
      if (matches && matches.length > 0) {
        const scoredMatches = matches
          .map((match) => {
            const symbol = match['1. symbol'] || '';
            const region = (match['4. region'] || '').toLowerCase();
            const currency = (match['8. currency'] || '').toUpperCase();
            const type = (match['3. type'] || '').toLowerCase();

            let score = 0;
            if (region.includes('united states')) score += 5;
            if (currency === 'USD') score += 3;
            if (type.includes('equity')) score += 2;
            if (/^[A-Z]{1,5}$/.test(symbol)) score += 4;
            if (symbol.includes('.')) score -= 4;

            return { match, score };
          })
          .sort((a, b) => b.score - a.score);

        const bestMatch = scoredMatches[0].match;
        return {
          ticker: bestMatch['1. symbol'],
          name: bestMatch['2. name'],
          type: bestMatch['3. type'],
          region: bestMatch['4. region'],
          marketOpen: bestMatch['5. marketOpen'],
          marketClose: bestMatch['6. marketClose'],
          timezone: bestMatch['7. timezone'],
          currency: bestMatch['8. currency']
        };
      }

      return null;
    } catch (error) {
      console.error('Alpha Vantage search error:', error.message);
      return null;
    }
  }

  /**
   * Get best available data source
   */
  getBestDataSource() {
    // Priority order: Financial Modeling Prep > Alpha Vantage > Mock Data
    if (this.fmpAvailable &&
        this.dataSources.financialModelingPrep.apiKey && 
        this.dataSources.financialModelingPrep.requestsToday < this.dataSources.financialModelingPrep.dailyLimit) {
      return 'financialModelingPrep';
    }
    
    if (this.dataSources.alphavantage.apiKey && 
        this.dataSources.alphavantage.requestsToday < this.dataSources.alphavantage.dailyLimit) {
      return 'alphavantage';
    }
    
    return 'mock';
  }

  /**
   * Get company overview data
   */
  async getCompanyOverview(ticker) {
    const cacheKey = `overview_${ticker}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    // Global symbols → EODHD
    if (this.isNonUsSymbol(ticker)) {
      if (!eodhd.isConfigured()) {
        throw new Error(`Company overview unavailable for ${ticker}. Non-US coverage requires EODHD_API_TOKEN.`);
      }
      const overview = await eodhd.getCompanyOverview(ticker);
      if (!overview) {
        throw new Error(`No data found for ticker: ${ticker}`);
      }
      overview.companyType = this.determineCompanyType(overview.industry, overview.sector, overview.sic);
      cache.set(cacheKey, overview);
      return overview;
    }

    const dataSource = this.getBestDataSource();

    // Try Financial Modeling Prep first (richest overview)
    if (dataSource === 'financialModelingPrep') {
      try {
        const overview = await this.getCompanyOverviewFromFMP(ticker);
        cache.set(cacheKey, overview);
        return overview;
      } catch (error) {
        console.error(`Financial Modeling Prep error for ${ticker}:`, error.message);
        // Fall through to SEC EDGAR / Alpha Vantage
      }
    }

    // SEC EDGAR fallback (free): name + SIC industry; market-derived fields
    // are supplied later by the price layer.
    try {
      const edgarOverview = await secEdgar.getCompanyOverview(ticker);
      if (edgarOverview) {
        edgarOverview.companyType = this.determineCompanyType(
          edgarOverview.industry,
          edgarOverview.sector,
          edgarOverview.sic
        );
        cache.set(cacheKey, edgarOverview);
        return edgarOverview;
      }
    } catch (error) {
      console.warn(`SEC EDGAR overview error for ${ticker}:`, error.message);
    }

    if (!this.dataSources.alphavantage.apiKey) {
      throw new Error(`Financial data unavailable for ${ticker}. API services are not available at the moment.`);
    }

    try {
      const response = await axios.get(this.dataSources.alphavantage.baseUrl, {
        params: {
          function: 'OVERVIEW',
          symbol: ticker,
          apikey: this.dataSources.alphavantage.apiKey
        },
        timeout: 10000
      });

      const data = response.data;
      
      if (data.Symbol) {
        const overview = {
          ticker: data.Symbol,
          name: data.Name || ticker,
          description: data.Description || '',
          sector: data.Sector || 'Unknown',
          industry: data.Industry || 'Unknown',
          marketCap: parseFloat(data.MarketCapitalization) || 0,
          peRatio: parseFloat(data.PERatio) || null,
          pegRatio: parseFloat(data.PEGRatio) || null,
          bookValue: parseFloat(data.BookValue) || null,
          dividendPerShare: parseFloat(data.DividendPerShare) || null,
          dividendYield: parseFloat(data.DividendYield) || null,
          eps: parseFloat(data.EPS) || null,
          revenuePerShareTTM: parseFloat(data.RevenuePerShareTTM) || null,
          profitMargin: parseFloat(data.ProfitMargin) || null,
          operatingMarginTTM: parseFloat(data.OperatingMarginTTM) || null,
          returnOnAssetsTTM: parseFloat(data.ReturnOnAssetsTTM) || null,
          returnOnEquityTTM: parseFloat(data.ReturnOnEquityTTM) || null,
          revenueTTM: parseFloat(data.RevenueTTM) || null,
          grossProfitTTM: parseFloat(data.GrossProfitTTM) || null,
          ebitda: parseFloat(data.EBITDA) || null,
          companyType: this.determineCompanyType(data.Industry, data.Sector)
        };

        cache.set(cacheKey, overview);
        return overview;
      }

      throw new Error(`No data found for ticker: ${ticker}`);
    } catch (error) {
      console.error(`Error fetching overview for ${ticker}:`, error.message);
      throw new Error(`Financial data unavailable for ${ticker}. Please try again later or check if the company ticker is correct.`);
    }
  }

  /**
   * Get company overview from Financial Modeling Prep
   */
  async getCompanyOverviewFromFMP(ticker) {
    if (!this.dataSources.financialModelingPrep.apiKey) {
      throw new Error('Financial Modeling Prep API key not configured');
    }

    try {
      // Get company profile
      const profileResponse = await axios.get(
        `${this.dataSources.financialModelingPrep.baseUrl}/profile/${ticker}`,
        {
          params: { apikey: this.dataSources.financialModelingPrep.apiKey },
          timeout: 5000
        }
      );

      // Get key metrics
      const metricsResponse = await axios.get(
        `${this.dataSources.financialModelingPrep.baseUrl}/key-metrics-ttm/${ticker}`,
        {
          params: { apikey: this.dataSources.financialModelingPrep.apiKey },
          timeout: 5000
        }
      );

      const profile = profileResponse.data[0];
      const metrics = metricsResponse.data[0];

      if (!profile) {
        throw new Error(`No profile data found for ${ticker}`);
      }

      this.dataSources.financialModelingPrep.requestsToday += 2; // 2 API calls made

      return {
        ticker: profile.symbol,
        name: profile.companyName,
        description: profile.description || '',
        sector: profile.sector || 'Unknown',
        industry: profile.industry || 'Unknown',
        marketCap: profile.mktCap || 0,
        peRatio: metrics?.peRatioTTM || profile.pe || null,
        pegRatio: null,
        bookValue: metrics?.bookValuePerShareTTM || null,
        dividendPerShare: null,
        dividendYield: null,
        eps: profile.lastDiv || null,
        revenuePerShareTTM: metrics?.revenuePerShareTTM || null,
        profitMargin: metrics?.netProfitMarginTTM || null,
        operatingMarginTTM: metrics?.operatingProfitMarginTTM || null,
        returnOnAssetsTTM: metrics?.roaTTM || null,
        returnOnEquityTTM: metrics?.roeTTM || null,
        revenueTTM: metrics?.revenueTTM || null,
        grossProfitTTM: metrics?.grossProfitTTM || null,
        ebitda: null,
        companyType: this.determineCompanyType(profile.industry, profile.sector)
      };

    } catch (error) {
      this.markFmpUnavailableIfLegacy(error);
      console.error(`FMP API error for ${ticker}:`, error.message);
      throw error;
    }
  }

  /**
   * Get financial statements for ratio calculations
   */
  async getFinancialStatements(ticker) {
    const cacheKey = `financials_${ticker}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    try {
      let financials;
      let sourceLabel;

      if (this.isNonUsSymbol(ticker)) {
        // Global (non-US) coverage via EODHD
        if (!eodhd.isConfigured()) {
          throw new Error(`Financial statements unavailable for ${ticker}. Non-US coverage requires EODHD_API_TOKEN.`);
        }
        financials = await eodhd.getFinancialStatements(ticker);
        sourceLabel = 'eodhd';
      } else {
        // SEC filers (US 10-K + foreign 20-F/40-F): EDGAR first (free, public
        // domain, license-clean), then FMP, then Alpha Vantage.
        try {
          financials = await secEdgar.getFinancialStatements(ticker);
          sourceLabel = financials.sourceLabel || 'secEdgar';
        } catch (edgarError) {
          console.warn(`SEC EDGAR statements failed for ${ticker} (${edgarError.message}), trying commercial providers.`);
          const dataSource = this.getBestDataSource();
          if (dataSource === 'financialModelingPrep') {
            try {
              financials = await this.getFinancialStatementsFromFMP(ticker);
              sourceLabel = 'financialModelingPrep';
            } catch (error) {
              this.markFmpUnavailableIfLegacy(error);
              console.warn(`FMP financial statements failed for ${ticker}, falling back to Alpha Vantage.`);
              financials = await this.assembleAlphaVantageFinancials(ticker);
              sourceLabel = 'alphavantage';
            }
          } else {
            financials = await this.assembleAlphaVantageFinancials(ticker);
            sourceLabel = 'alphavantage';
          }
        }
      }

      // Attach lineage metadata so the UI/PDF can display audit-friendly “as-of” and sources.
      financials.dataSource = sourceLabel;
      financials.fiscalPeriodEnd =
        financials?.balanceSheet?.fiscalDateEnding ||
        financials?.incomeStatement?.fiscalDateEnding ||
        financials?.cashFlow?.fiscalDateEnding ||
        null;

      cache.set(cacheKey, financials);
      return financials;
    } catch (error) {
      console.error(`Error fetching financial statements for ${ticker}:`, error.message);

      try {
        const premium = await premiumFundamentals.tryFetchFinancialStatements(ticker);
        if (
          premium &&
          premium.incomeStatement &&
          premium.balanceSheet &&
          premium.cashFlow
        ) {
          const financials = {
            incomeStatement: premium.incomeStatement,
            balanceSheet: premium.balanceSheet,
            cashFlow: premium.cashFlow,
            timestamp: new Date().toISOString(),
            dataSource: 'premiumFundamentals',
            fiscalPeriodEnd:
              premium.balanceSheet?.fiscalDateEnding ||
              premium.incomeStatement?.fiscalDateEnding ||
              premium.cashFlow?.fiscalDateEnding ||
              null
          };
          cache.set(cacheKey, financials);
          return financials;
        }
      } catch (premiumErr) {
        console.warn(`Premium fundamentals fallback for ${ticker}:`, premiumErr.message);
      }

      if (!this.allowMockFallback()) {
        throw new Error(`Financial statements unavailable for ${ticker}. Upstream providers failed and mock fallback is disabled.`);
      }

      // Development fallback only: keep flow alive with clearly marked mock data.
      const mockIncome = this.getMockIncomeStatement(ticker);
      const financials = {
        incomeStatement: mockIncome,
        balanceSheet: this.getMockBalanceSheet(ticker),
        cashFlow: this.getMockCashFlow(ticker),
        history: this.getMockHistory(ticker),
        timestamp: new Date().toISOString(),
        dataSource: 'mock',
        fiscalPeriodEnd: mockIncome.fiscalDateEnding,
        fallbackReason: error.message
      };
      cache.set(cacheKey, financials);
      return financials;
    }
  }

  /**
   * Assemble multi-period financials from Alpha Vantage's three statement calls.
   * Each statement carries a `.series` array (up to 5 annual periods).
   */
  async assembleAlphaVantageFinancials(ticker) {
    const [incomeStatement, balanceSheet, cashFlow] = await Promise.all([
      this.getIncomeStatement(ticker),
      this.getBalanceSheet(ticker),
      this.getCashFlow(ticker)
    ]);

    const history = this.buildHistory(
      incomeStatement.series || [incomeStatement],
      balanceSheet.series || [balanceSheet],
      cashFlow.series || [cashFlow]
    );

    // Strip series arrays from the primary snapshots to keep the payload lean.
    delete incomeStatement.series;
    delete balanceSheet.series;
    delete cashFlow.series;

    return {
      incomeStatement,
      balanceSheet,
      cashFlow,
      history,
      timestamp: new Date().toISOString()
    };
  }

  /** Map one FMP annual income-statement entry to the internal shape. */
  mapFmpIncome(income = {}) {
    return {
      fiscalDateEnding: income.date || income.calendarYear,
      totalRevenue: income.revenue || 0,
      grossProfit: income.grossProfit || 0,
      operatingIncome: income.operatingIncome || 0,
      netIncome: income.netIncome || 0,
      ebit: income.ebitda ? income.ebitda - (income.depreciationAndAmortization || 0) : income.operatingIncome || 0,
      ebitda: income.ebitda || 0,
      incomeBeforeTax: income.incomeBeforeTax || 0,
      interestExpense: income.interestExpense || 0
    };
  }

  /** Map one FMP annual balance-sheet entry to the internal shape. */
  mapFmpBalance(balance = {}) {
    return {
      fiscalDateEnding: balance.date || balance.calendarYear,
      totalAssets: balance.totalAssets || 0,
      totalCurrentAssets: balance.totalCurrentAssets || 0,
      totalCurrentLiabilities: balance.totalCurrentLiabilities || 0,
      totalLiabilities: balance.totalLiabilities || 0,
      totalShareholderEquity: balance.totalStockholdersEquity || 0,
      retainedEarnings: balance.retainedEarnings || 0,
      workingCapital: (balance.totalCurrentAssets || 0) - (balance.totalCurrentLiabilities || 0),
      longTermDebt: balance.longTermDebt || 0,
      shortTermDebt: balance.shortTermDebt || 0,
      cash: balance.cashAndCashEquivalents || 0,
      inventory: balance.inventory || 0
    };
  }

  /** Map one FMP annual cash-flow entry to the internal shape. */
  mapFmpCashFlow(cashFlow = {}) {
    return {
      fiscalDateEnding: cashFlow.date || cashFlow.calendarYear,
      operatingCashflow: cashFlow.operatingCashFlow || 0,
      capitalExpenditures: Math.abs(cashFlow.capitalExpenditure || 0),
      freeCashFlow: cashFlow.freeCashFlow || 0
    };
  }

  /**
   * Get financial statements from Financial Modeling Prep.
   * Fetches up to 5 annual periods in the same 3 API calls; the latest period
   * populates the primary fields and the full series goes into `history`.
   */
  async getFinancialStatementsFromFMP(ticker) {
    try {
      const [incomeResponse, balanceResponse, cashFlowResponse] = await Promise.all([
        axios.get(`${this.dataSources.financialModelingPrep.baseUrl}/income-statement/${ticker}`, {
          params: { 
            apikey: this.dataSources.financialModelingPrep.apiKey,
            limit: 5,
            period: 'annual'
          },
          timeout: 8000
        }),
        axios.get(`${this.dataSources.financialModelingPrep.baseUrl}/balance-sheet-statement/${ticker}`, {
          params: { 
            apikey: this.dataSources.financialModelingPrep.apiKey,
            limit: 5,
            period: 'annual'
          },
          timeout: 8000
        }),
        axios.get(`${this.dataSources.financialModelingPrep.baseUrl}/cash-flow-statement/${ticker}`, {
          params: { 
            apikey: this.dataSources.financialModelingPrep.apiKey,
            limit: 5,
            period: 'annual'
          },
          timeout: 8000
        })
      ]);

      this.dataSources.financialModelingPrep.requestsToday += 3; // 3 API calls made

      const incomes = (incomeResponse.data || []).map((e) => this.mapFmpIncome(e));
      const balances = (balanceResponse.data || []).map((e) => this.mapFmpBalance(e));
      const cashFlows = (cashFlowResponse.data || []).map((e) => this.mapFmpCashFlow(e));

      if (incomes.length === 0 || balances.length === 0) {
        throw new Error(`No FMP statement data found for ${ticker}`);
      }

      const history = this.buildHistory(incomes, balances, cashFlows);

      return {
        incomeStatement: incomes[0],
        balanceSheet: balances[0],
        cashFlow: cashFlows[0] || {},
        history,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.markFmpUnavailableIfLegacy(error);
      console.error(`FMP financial statements error for ${ticker}:`, error.message);
      throw error;
    }
  }

  /**
   * Align income/balance/cash-flow series into per-period snapshots keyed on
   * the balance-sheet fiscal date (newest first, max 5). Periods missing a
   * matching income statement are dropped rather than guessed.
   */
  buildHistory(incomes, balances, cashFlows) {
    const byDate = (arr, date) =>
      arr.find((e) => e.fiscalDateEnding && date && String(e.fiscalDateEnding).slice(0, 4) === String(date).slice(0, 4));

    return balances
      .slice(0, 5)
      .map((balance) => {
        const income = byDate(incomes, balance.fiscalDateEnding);
        const cashFlow = byDate(cashFlows, balance.fiscalDateEnding) || {};
        if (!income) return null;
        return {
          fiscalDateEnding: balance.fiscalDateEnding,
          incomeStatement: income,
          balanceSheet: balance,
          cashFlow
        };
      })
      .filter(Boolean);
  }

  /**
   * Get income statement data
   */
  async getIncomeStatement(ticker) {
    if (!this.dataSources.alphavantage.apiKey) {
      throw new Error(`Income statement data unavailable for ${ticker}. Alpha Vantage API key not configured.`);
    }

    try {
      const response = await axios.get(this.dataSources.alphavantage.baseUrl, {
        params: {
          function: 'INCOME_STATEMENT',
          symbol: ticker,
          apikey: this.dataSources.alphavantage.apiKey
        },
        timeout: 15000
      });

      const data = response.data;
      if (data.annualReports && data.annualReports.length > 0) {
        const series = data.annualReports.slice(0, 5).map((report) => ({
          fiscalDateEnding: report.fiscalDateEnding,
          totalRevenue: parseFloat(report.totalRevenue) || 0,
          grossProfit: parseFloat(report.grossProfit) || 0,
          operatingIncome: parseFloat(report.operatingIncome) || 0,
          netIncome: parseFloat(report.netIncome) || 0,
          ebit: parseFloat(report.ebit) || 0,
          ebitda: parseFloat(report.ebitda) || 0,
          incomeBeforeTax: parseFloat(report.incomeBeforeTax) || 0,
          interestExpense: parseFloat(report.interestExpense) || 0
        }));
        const latest = series[0];
        latest.series = series;
        return latest;
      }

      throw new Error(`No income statement data found for ${ticker}`);
    } catch (error) {
      console.error(`Income statement fetch failed for ${ticker}:`, error.message);
      throw new Error(`Income statement data unavailable for ${ticker}. Please try again later.`);
    }
  }

  /**
   * Get balance sheet data
   */
  async getBalanceSheet(ticker) {
    if (!this.dataSources.alphavantage.apiKey) {
      throw new Error(`Balance sheet data unavailable for ${ticker}. Alpha Vantage API key not configured.`);
    }

    try {
      const response = await axios.get(this.dataSources.alphavantage.baseUrl, {
        params: {
          function: 'BALANCE_SHEET',
          symbol: ticker,
          apikey: this.dataSources.alphavantage.apiKey
        },
        timeout: 15000
      });

      const data = response.data;
      if (data.annualReports && data.annualReports.length > 0) {
        const series = data.annualReports.slice(0, 5).map((report) => ({
          fiscalDateEnding: report.fiscalDateEnding,
          totalAssets: parseFloat(report.totalAssets) || 0,
          totalCurrentAssets: parseFloat(report.totalCurrentAssets) || 0,
          totalCurrentLiabilities: parseFloat(report.totalCurrentLiabilities) || 0,
          totalLiabilities: parseFloat(report.totalLiabilities) || 0,
          totalShareholderEquity: parseFloat(report.totalShareholderEquity) || 0,
          retainedEarnings: parseFloat(report.retainedEarnings) || 0,
          workingCapital: (parseFloat(report.totalCurrentAssets) || 0) - (parseFloat(report.totalCurrentLiabilities) || 0),
          longTermDebt: parseFloat(report.longTermDebt) || 0,
          shortTermDebt: parseFloat(report.shortTermDebt) || 0,
          cash: parseFloat(report.cash) || 0,
          inventory: parseFloat(report.inventory) || 0
        }));
        const latest = series[0];
        latest.series = series;
        return latest;
      }

      throw new Error(`No balance sheet data found for ${ticker}`);
    } catch (error) {
      console.error(`Balance sheet fetch failed for ${ticker}:`, error.message);
      throw new Error(`Balance sheet data unavailable for ${ticker}. Please try again later.`);
    }
  }

  /**
   * Get cash flow data
   */
  async getCashFlow(ticker) {
    if (!this.dataSources.alphavantage.apiKey) {
      throw new Error(`Cash flow data unavailable for ${ticker}. Alpha Vantage API key not configured.`);
    }

    try {
      const response = await axios.get(this.dataSources.alphavantage.baseUrl, {
        params: {
          function: 'CASH_FLOW',
          symbol: ticker,
          apikey: this.dataSources.alphavantage.apiKey
        },
        timeout: 15000
      });

      const data = response.data;
      if (data.annualReports && data.annualReports.length > 0) {
        const series = data.annualReports.slice(0, 5).map((report) => ({
          fiscalDateEnding: report.fiscalDateEnding,
          operatingCashflow: parseFloat(report.operatingCashflow) || 0,
          capitalExpenditures: parseFloat(report.capitalExpenditures) || 0,
          freeCashFlow: (parseFloat(report.operatingCashflow) || 0) - Math.abs(parseFloat(report.capitalExpenditures) || 0)
        }));
        const latest = series[0];
        latest.series = series;
        return latest;
      }

      throw new Error(`No cash flow data found for ${ticker}`);
    } catch (error) {
      console.error(`Cash flow fetch failed for ${ticker}:`, error.message);
      throw new Error(`Cash flow data unavailable for ${ticker}. Please try again later.`);
    }
  }

  /**
   * Get current stock price and market data
   */
  async getCurrentPrice(ticker) {
    const cacheKey = `price_${ticker}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const asOf = new Date().toISOString();

    // Global symbols → EODHD (delayed/EOD price; market cap from fundamentals)
    if (this.isNonUsSymbol(ticker)) {
      if (eodhd.isConfigured()) {
        const eodhdPrice = await eodhd.getCurrentPrice(ticker);
        if (eodhdPrice) {
          cache.set(cacheKey, eodhdPrice);
          return eodhdPrice;
        }
      }
      // Fall through to Yahoo, which covers many international symbols too.
    }

    // Try Financial Modeling Prep first (most reliable)
    if (!this.isNonUsSymbol(ticker) && this.dataSources.financialModelingPrep.apiKey && this.fmpAvailable) {
      try {
        const response = await axios.get(
          `${this.dataSources.financialModelingPrep.baseUrl}/profile/${ticker}`,
          {
            params: { apikey: this.dataSources.financialModelingPrep.apiKey },
            timeout: 5000
          }
        );

        const profile = response.data[0];
        if (profile) {
          this.dataSources.financialModelingPrep.requestsToday += 1;
          
          const priceData = {
            currentPrice: profile.price || 0,
            previousClose: (profile.price || 0) - (profile.changes || 0),
            change: profile.changes || 0,
            changePercent: profile.changesPercentage || 0,
            marketCap: profile.mktCap || 0,
            volume: profile.volAvg || 0,
            averageVolume: profile.volAvg || 0,
            fiftyTwoWeekHigh: parseFloat(profile.range?.split('-')[1] || 0),
            fiftyTwoWeekLow: parseFloat(profile.range?.split('-')[0] || 0),
            beta: profile.beta || 0,
            marketDataSource: 'financialModelingPrep',
            asOf
          };

          cache.set(cacheKey, priceData);
          return priceData;
        }
      } catch (error) {
        this.markFmpUnavailableIfLegacy(error);
        console.warn(`Financial Modeling Prep price error for ${ticker}:`, error.message);
      }
    }

    try {
      // Fallback to Yahoo Finance (no API key required)
      const yahooResponse = await axios.get(
        `${this.dataSources.yahooFinance.baseUrl}/quoteSummary/${ticker}`,
        {
          params: { modules: 'price,summaryDetail' },
          timeout: 5000
        }
      );

      if (yahooResponse.data.quoteSummary?.result?.[0]) {
        const result = yahooResponse.data.quoteSummary.result[0];
        const price = result.price;
        const summary = result.summaryDetail;

        const priceData = {
          currentPrice: price.regularMarketPrice?.raw || 0,
          previousClose: price.regularMarketPreviousClose?.raw || 0,
          change: price.regularMarketChange?.raw || 0,
          changePercent: price.regularMarketChangePercent?.raw || 0,
          marketCap: price.marketCap?.raw || 0,
          volume: price.regularMarketVolume?.raw || 0,
          averageVolume: price.averageVolume?.raw || 0,
          fiftyTwoWeekHigh: summary.fiftyTwoWeekHigh?.raw || 0,
          fiftyTwoWeekLow: summary.fiftyTwoWeekLow?.raw || 0,
          marketDataSource: 'yahooFinance',
          asOf
        };

        cache.set(cacheKey, priceData);
        return priceData;
      }
    } catch (error) {
      console.warn(`Yahoo Finance error for ${ticker}:`, error.message);
    }

    // Fallback to Alpha Vantage
    if (this.dataSources.alphavantage.apiKey) {
      try {
        const response = await axios.get(this.dataSources.alphavantage.baseUrl, {
          params: {
            function: 'GLOBAL_QUOTE',
            symbol: ticker,
            apikey: this.dataSources.alphavantage.apiKey
          },
          timeout: 5000
        });

        const quote = response.data['Global Quote'];
        if (quote) {
          const priceData = {
            currentPrice: parseFloat(quote['05. price']) || 0,
            previousClose: parseFloat(quote['08. previous close']) || 0,
            change: parseFloat(quote['09. change']) || 0,
            changePercent: parseFloat(quote['10. change percent'].replace('%', '')) || 0,
            volume: parseFloat(quote['06. volume']) || 0,
            high: parseFloat(quote['03. high']) || 0,
            low: parseFloat(quote['04. low']) || 0,
            marketCap: 0,
            marketDataSource: 'alphavantage',
            asOf
          };

          // AV's quote endpoint has no market cap; derive it from EDGAR
          // shares outstanding so the market-equity Altman variant stays usable.
          if (!this.isNonUsSymbol(ticker) && priceData.currentPrice > 0) {
            const shares = await secEdgar.getSharesOutstanding(ticker);
            if (shares) {
              priceData.marketCap = Math.round(shares * priceData.currentPrice);
              priceData.marketCapSource = 'secEdgar sharesOutstanding × price';
            }
          }

          cache.set(cacheKey, priceData);
          return priceData;
        }
      } catch (error) {
        console.warn(`Alpha Vantage quote error for ${ticker}:`, error.message);
      }
    }

    // Last resort for US tickers: EODHD with the .US suffix
    if (eodhd.isConfigured() && !this.isNonUsSymbol(ticker)) {
      const eodhdPrice = await eodhd.getCurrentPrice(`${ticker}.US`);
      if (eodhdPrice) {
        cache.set(cacheKey, eodhdPrice);
        return eodhdPrice;
      }
    }

    // If all APIs fail, throw an error
    if (!this.allowMockFallback()) {
      console.error(`Price data unavailable for ${ticker} - all data sources failed and mock fallback is disabled.`);
      throw new Error(`Price data unavailable for ${ticker}. Upstream providers failed and mock fallback is disabled.`);
    }

    console.error(`Price data unavailable for ${ticker} - all data sources failed. Using mock price data (development fallback).`);
    const mockPrice = this.getMockPriceData(ticker);
    const priceData = {
      ...mockPrice,
      marketDataSource: 'mock',
      asOf
    };
    cache.set(cacheKey, priceData);
    return priceData;
  }

  /**
   * Determine manufacturing vs non-manufacturing for Altman variant selection.
   *
   * Prefer SIC when available (SEC): manufacturing broadly maps to SIC 2000–3999
   * (includes motor vehicles 3711). Fall back to industry/sector keywords.
   */
  determineCompanyType(industry, sector, sic = null) {
    const sicNum = sic != null && String(sic).trim() !== '' ? parseInt(String(sic), 10) : NaN;
    if (Number.isFinite(sicNum)) {
      // Standard industrial classification: manufacturing = 2000–3999
      if (sicNum >= 2000 && sicNum <= 3999) return 'manufacturing';
      // Explicit non-manufacturing bands commonly mis-tagged by keywords
      if (sicNum >= 6000 && sicNum <= 6799) return 'non-manufacturing'; // finance / insurance / real estate
      if (sicNum >= 7000 && sicNum <= 8999) return 'non-manufacturing'; // services
    }

    const manufacturingKeywords = [
      'manufacturing', 'manufacturer', 'automotive', 'automobile', 'auto ',
      'motor vehicle', 'motor vehicles', 'vehicle', 'vehicles', 'car bodies',
      'aerospace', 'industrial', 'machinery', 'construction', 'materials',
      'chemicals', 'steel', 'mining', 'oil', 'energy', 'utilities',
      'transportation', 'textiles', 'food', 'beverage', 'semiconductor',
      'hardware', 'equipment'
    ];

    const text = `${industry || ''} ${sector || ''}`.toLowerCase();
    const isManufacturing = manufacturingKeywords.some((keyword) => text.includes(keyword));

    return isManufacturing ? 'manufacturing' : 'non-manufacturing';
  }

  // Mock data methods for when APIs are not available
  getMockIncomeStatement(ticker) {
    const multiplier = ticker === 'AAPL' ? 10 : ticker === 'MSFT' ? 8 : 5;
    return {
      fiscalDateEnding: '2023-12-31',
      totalRevenue: 100000000000 * multiplier,
      grossProfit: 40000000000 * multiplier,
      operatingIncome: 25000000000 * multiplier,
      netIncome: 20000000000 * multiplier,
      ebit: 26000000000 * multiplier,
      ebitda: 30000000000 * multiplier,
      incomeBeforeTax: 24000000000 * multiplier,
      interestExpense: 500000000 * multiplier
    };
  }

  getMockBalanceSheet(ticker) {
    const multiplier = ticker === 'AAPL' ? 10 : ticker === 'MSFT' ? 8 : 5;
    return {
      fiscalDateEnding: '2023-12-31',
      totalAssets: 300000000000 * multiplier,
      totalCurrentAssets: 120000000000 * multiplier,
      totalCurrentLiabilities: 100000000000 * multiplier,
      totalLiabilities: 180000000000 * multiplier,
      totalShareholderEquity: 120000000000 * multiplier,
      retainedEarnings: 80000000000 * multiplier,
      workingCapital: 20000000000 * multiplier,
      longTermDebt: 60000000000 * multiplier,
      shortTermDebt: 10000000000 * multiplier,
      cash: 50000000000 * multiplier,
      inventory: 5000000000 * multiplier
    };
  }

  getMockCashFlow(ticker) {
    const multiplier = ticker === 'AAPL' ? 10 : ticker === 'MSFT' ? 8 : 5;
    return {
      fiscalDateEnding: '2023-12-31',
      operatingCashflow: 35000000000 * multiplier,
      capitalExpenditures: 5000000000 * multiplier,
      freeCashFlow: 30000000000 * multiplier
    };
  }

  /**
   * Synthetic 4-year history for dev-mode mock data (each earlier year scaled
   * down ~7%). Only ever served when the mock fallback is allowed, and always
   * labeled dataSource: 'mock'.
   */
  getMockHistory(ticker) {
    const scaleStatement = (obj, factor, year) => {
      const scaled = {};
      for (const [key, value] of Object.entries(obj)) {
        scaled[key] = typeof value === 'number' ? Math.round(value * factor) : value;
      }
      scaled.fiscalDateEnding = `${year}-12-31`;
      return scaled;
    };

    const income = this.getMockIncomeStatement(ticker);
    const balance = this.getMockBalanceSheet(ticker);
    const cashFlow = this.getMockCashFlow(ticker);
    const latestYear = parseInt(String(income.fiscalDateEnding).slice(0, 4), 10) || 2023;

    return [0, 1, 2, 3].map((offset) => {
      const factor = Math.pow(0.93, offset);
      const year = latestYear - offset;
      return {
        fiscalDateEnding: `${year}-12-31`,
        incomeStatement: scaleStatement(income, factor, year),
        balanceSheet: scaleStatement(balance, factor, year),
        cashFlow: scaleStatement(cashFlow, factor, year)
      };
    });
  }

  getMockCompanyOverview(ticker) {
    // Normalize ticker to handle different inputs
    const normalizedTicker = ticker.toUpperCase();
    
    // Map common company names to tickers
    const companyMap = {
      'APPLE': 'AAPL',
      'APPLE INC': 'AAPL',
      'MICROSOFT': 'MSFT',
      'MICROSOFT CORP': 'MSFT',
      'TESLA': 'TSLA',
      'TESLA INC': 'TSLA',
      'TESLA MOTORS': 'TSLA',
      'GOOGLE': 'GOOGL',
      'ALPHABET': 'GOOGL',
      'AMAZON': 'AMZN',
      'META': 'META',
      'FACEBOOK': 'META',
      'NVIDIA': 'NVDA',
      'GILEAD': 'GILD'
    };

    const actualTicker = companyMap[normalizedTicker] || normalizedTicker;
    
    // Company data
    const companies = {
      'AAPL': {
        name: 'Apple Inc.',
        industry: 'Consumer Electronics',
        sector: 'Technology',
        description: 'Apple Inc. designs, manufactures, and markets smartphones, personal computers, tablets, wearables, and accessories worldwide.',
        marketCap: 3000000000000
      },
      'MSFT': {
        name: 'Microsoft Corporation',
        industry: 'Software—Infrastructure',
        sector: 'Technology',
        description: 'Microsoft Corporation develops, licenses, and supports software, services, devices, and solutions worldwide.',
        marketCap: 2800000000000
      },
      'TSLA': {
        name: 'Tesla, Inc.',
        industry: 'Auto Manufacturers',
        sector: 'Consumer Cyclical',
        description: 'Tesla, Inc. designs, develops, manufactures, leases, and sells electric vehicles, and energy generation and storage systems.',
        marketCap: 800000000000
      },
      'GOOGL': {
        name: 'Alphabet Inc.',
        industry: 'Internet Content & Information',
        sector: 'Communication Services',
        description: 'Alphabet Inc. provides online advertising services in the United States, Europe, the Middle East, Africa, the Asia-Pacific, Canada, and Latin America.',
        marketCap: 1700000000000
      },
      'AMZN': {
        name: 'Amazon.com, Inc.',
        industry: 'Internet Retail',
        sector: 'Consumer Cyclical',
        description: 'Amazon.com, Inc. engages in the retail sale of consumer products and subscriptions in North America and internationally.',
        marketCap: 1500000000000
      },
      'META': {
        name: 'Meta Platforms, Inc.',
        industry: 'Internet Content & Information',
        sector: 'Communication Services',
        description: 'Meta Platforms, Inc. develops products that enable people to connect and share with friends and family through mobile devices, personal computers, virtual reality headsets, and wearables worldwide.',
        marketCap: 1200000000000
      },
      'GILD': {
        name: 'Gilead Sciences, Inc.',
        industry: 'Drug Manufacturers—General',
        sector: 'Healthcare',
        description: 'Gilead Sciences, Inc., a research-based biopharmaceutical company, discovers, develops, and commercializes medicines in the areas of unmet medical needs.',
        marketCap: 100000000000
      }
    };

    const companyData = companies[actualTicker] || {
      name: `${ticker} Inc.`,
      industry: 'Unknown',
      sector: 'Unknown',
      description: `Mock analysis for ${ticker}`,
      marketCap: 50000000000
    };

    return {
      ticker: actualTicker,
      name: companyData.name,
      description: companyData.description,
      sector: companyData.sector,
      industry: companyData.industry,
      marketCap: companyData.marketCap,
      peRatio: 25,
      pegRatio: 1.5,
      bookValue: 20,
      dividendPerShare: 1.0,
      dividendYield: 2.0,
      eps: 8.5,
      revenuePerShareTTM: 85,
      profitMargin: 0.23,
      operatingMarginTTM: 0.30,
      returnOnAssetsTTM: 0.20,
      returnOnEquityTTM: 0.35,
      revenueTTM: 400000000000,
      grossProfitTTM: 180000000000,
      ebitda: 120000000000,
      companyType: this.determineCompanyType(companyData.industry, companyData.sector)
    };
  }

  getMockPriceData(ticker) {
    const basePrice = ticker === 'AAPL' ? 175 : ticker === 'MSFT' ? 350 : ticker === 'TSLA' ? 250 : 100;
    return {
      currentPrice: basePrice,
      previousClose: basePrice * 0.99,
      change: basePrice * 0.01,
      changePercent: 1.0,
      marketCap: basePrice * 1000000000,
      volume: 50000000,
      averageVolume: 45000000,
      fiftyTwoWeekHigh: basePrice * 1.2,
      fiftyTwoWeekLow: basePrice * 0.7
    };
  }
}

module.exports = new FinancialDataService();