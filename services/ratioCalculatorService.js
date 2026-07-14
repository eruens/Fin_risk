/**
 * Financial Ratio Calculator Service
 *
 * Calculates financial ratios and distress scores:
 *  - Altman Z-Score family (four variants, selected by ownership + company type):
 *      Z    — original 1968 model, public manufacturers (market value of equity in X4)
 *      Z'   — 1983 revision, private manufacturers (book value of equity in X4)
 *      Z''  — 1995 revision, non-manufacturers / service firms (book value of equity,
 *             asset-turnover term dropped to remove industry sensitivity)
 *  - Ohlson O-Score (1980 logit model) as an independent second distress read,
 *    adapted for single-period data (adaptations are disclosed in the output).
 *
 * Conventions:
 *  - Ratios that cannot be computed from available data are returned as `null`
 *    (rendered as "N/A" downstream) — never sentinel values like 999 or 0.
 *  - Every score carries its formula variant, thresholds, and adaptation notes
 *    so a reviewer can answer "what period, what source, what formula?".
 */

const ALTMAN_VARIANTS = {
  'public-manufacturing': {
    label: "Altman Z (1968) — public manufacturer",
    thresholds: { safe: 2.99, distress: 1.81 },
    usesMarketEquity: true
  },
  'private-manufacturing': {
    label: "Altman Z' (1983) — private manufacturer",
    thresholds: { safe: 2.9, distress: 1.23 },
    usesMarketEquity: false
  },
  'public-non-manufacturing': {
    label: "Altman Z'' (1995) — non-manufacturer",
    thresholds: { safe: 2.6, distress: 1.1 },
    usesMarketEquity: false
  },
  'private-non-manufacturing': {
    label: "Altman Z'' (1995) — non-manufacturer (private)",
    thresholds: { safe: 2.6, distress: 1.1 },
    usesMarketEquity: false
  }
};

class RatioCalculatorService {
  /**
   * Calculate all financial ratios for a company.
   * @param {Object} financials - { incomeStatement, balanceSheet, cashFlow }
   * @param {Object|null} marketData - Current market data (null/empty for private companies)
   * @param {Object} overview - Company overview; may include companyType and ownership ('public'|'private')
   * @returns {Object} Calculated ratios and scores
   */
  calculateAllRatios(financials, marketData, overview) {
    const { incomeStatement, balanceSheet, cashFlow } = financials;
    const safeMarketData = marketData || {};
    const ownership = this.resolveOwnership(overview, safeMarketData);

    const ratios = {
      liquidity: this.calculateLiquidityRatios(balanceSheet, incomeStatement),
      leverage: this.calculateLeverageRatios(balanceSheet, incomeStatement),
      profitability: this.calculateProfitabilityRatios(incomeStatement, balanceSheet),
      efficiency: this.calculateEfficiencyRatios(incomeStatement, balanceSheet),
      cashFlow: this.calculateCashFlowRatios(cashFlow, incomeStatement, balanceSheet),
      market: this.calculateMarketRatios(safeMarketData, incomeStatement, balanceSheet, ownership)
    };

    const distressScore = this.calculateAltmanZScore(
      balanceSheet,
      incomeStatement,
      safeMarketData,
      overview.companyType || 'non-manufacturing',
      ownership
    );

    // Prior-year net income (when history exists) upgrades the Ohlson INTWO/CHIN terms.
    const priorIncome = financials.history?.[1]?.incomeStatement || null;
    const ohlsonScore = this.calculateOhlsonOScore(balanceSheet, incomeStatement, cashFlow, priorIncome);

    const trend = this.computeTrend(financials.history, overview.companyType || 'non-manufacturing');

    return {
      ratios,
      distressScore,
      ohlsonScore,
      distressAgreement: this.assessDistressAgreement(distressScore, ohlsonScore),
      trend,
      ownership,
      calculationDate: new Date().toISOString(),
      dataQuality: this.assessDataQuality(financials, safeMarketData, ownership)
    };
  }

  /**
   * Multi-period trend analysis over up to 5 annual snapshots.
   *
   * Methodology: the per-year Z-Score is computed with the BOOK-EQUITY variant
   * (Z' for manufacturers, Z'' otherwise) for every year — including public
   * companies — because historical market capitalization is not fetched.
   * Using one consistent formula across years keeps the series comparable;
   * the headline (latest-period) score may therefore differ from the trend series
   * for public manufacturers. This is disclosed in `methodNote`.
   *
   * Direction is classified from the earliest vs latest year with a 10%
   * band treated as "Stable" to avoid overreacting to rounding noise.
   */
  computeTrend(history, companyType) {
    if (!Array.isArray(history) || history.length < 2) {
      return {
        available: false,
        note: 'Multi-period trend requires at least 2 annual periods; only the latest statements were available.'
      };
    }

    // history arrives newest-first; present series oldest-first for reading.
    const periods = [...history].reverse().map((snapshot) => {
      const { incomeStatement, balanceSheet, cashFlow } = snapshot;
      const z = this.calculateAltmanZScore(
        balanceSheet,
        incomeStatement,
        {},
        companyType,
        'private' // force book-equity variant for cross-year comparability
      );
      const revenue = incomeStatement.totalRevenue || 0;
      const totalAssets = balanceSheet.totalAssets || 0;
      const currentLiabilities = balanceSheet.totalCurrentLiabilities || 0;
      const currentAssets = balanceSheet.totalCurrentAssets || 0;
      const totalEquity = balanceSheet.totalShareholderEquity || 0;
      const totalDebt = (balanceSheet.longTermDebt || 0) + (balanceSheet.shortTermDebt || 0);

      return {
        fiscalDateEnding: snapshot.fiscalDateEnding,
        zScore: z.altmanZScore,
        riskZone: z.riskZone,
        revenue,
        netMargin: revenue > 0 ? Math.round(((incomeStatement.netIncome || 0) / revenue) * 1000) / 10 : null,
        currentRatio: currentLiabilities > 0 ? Math.round((currentAssets / currentLiabilities) * 100) / 100 : null,
        debtToEquity: totalEquity > 0 ? Math.round((totalDebt / totalEquity) * 100) / 100 : null,
        operatingCashflow: cashFlow?.operatingCashflow ?? null,
        returnOnAssets: totalAssets > 0 ? Math.round(((incomeStatement.netIncome || 0) / totalAssets) * 1000) / 10 : null
      };
    });

    const first = periods[0];
    const last = periods[periods.length - 1];

    const classify = (earliest, latest, higherIsBetter = true) => {
      if (earliest === null || latest === null || earliest === undefined || latest === undefined) return 'Unknown';
      const base = Math.abs(earliest) > 1e-9 ? Math.abs(earliest) : 1;
      const change = (latest - earliest) / base;
      const signal = higherIsBetter ? change : -change;
      if (signal > 0.1) return 'Improving';
      if (signal < -0.1) return 'Deteriorating';
      return 'Stable';
    };

    const zDirection = classify(first.zScore, last.zScore, true);
    const revenueDirection = classify(first.revenue, last.revenue, true);
    const marginDirection = classify(first.netMargin, last.netMargin, true);
    const leverageDirection = classify(first.debtToEquity, last.debtToEquity, false);
    const liquidityDirection = classify(first.currentRatio, last.currentRatio, true);

    const deterioratingCount = [zDirection, revenueDirection, marginDirection, leverageDirection, liquidityDirection]
      .filter((d) => d === 'Deteriorating').length;

    let overall;
    if (zDirection === 'Deteriorating' || deterioratingCount >= 3) overall = 'Deteriorating';
    else if (zDirection === 'Improving' && deterioratingCount === 0) overall = 'Improving';
    else overall = 'Stable';

    return {
      available: true,
      periods,
      yearsCovered: periods.length,
      firstPeriod: first.fiscalDateEnding,
      lastPeriod: last.fiscalDateEnding,
      directions: {
        zScore: zDirection,
        revenue: revenueDirection,
        netMargin: marginDirection,
        leverage: leverageDirection,
        liquidity: liquidityDirection
      },
      overall,
      summary: `${overall} over ${periods.length} annual periods (${String(first.fiscalDateEnding).slice(0, 4)}–${String(last.fiscalDateEnding).slice(0, 4)}): Z-Score ${first.zScore} → ${last.zScore} (${zDirection.toLowerCase()}), revenue ${revenueDirection.toLowerCase()}, leverage ${leverageDirection.toLowerCase()}.`,
      methodNote:
        'Trend Z-Scores use the book-equity Altman variant (Z\'/Z\'\') consistently across all years for comparability; the headline score for public manufacturers may use the market-equity Z formula and can differ.'
    };
  }

  /**
   * Determine whether to treat the entity as public or private.
   * Private = explicitly flagged, or no observable market capitalization.
   */
  resolveOwnership(overview, marketData) {
    if (overview?.ownership === 'private') return 'private';
    if (overview?.ownership === 'public') return 'public';
    return marketData?.marketCap > 0 ? 'public' : 'private';
  }

  calculateLiquidityRatios(balanceSheet, incomeStatement) {
    const currentAssets = balanceSheet.totalCurrentAssets || 0;
    const currentLiabilities = balanceSheet.totalCurrentLiabilities || 0;
    const cash = balanceSheet.cash || 0;
    const inventory = balanceSheet.inventory || 0;
    const revenue = incomeStatement.totalRevenue || 0;

    const quickAssets = currentAssets - inventory;

    return {
      currentRatio: currentLiabilities > 0 ? currentAssets / currentLiabilities : null,
      quickRatio: currentLiabilities > 0 ? quickAssets / currentLiabilities : null,
      cashRatio: currentLiabilities > 0 ? cash / currentLiabilities : null,
      workingCapitalRatio: revenue > 0 ? (currentAssets - currentLiabilities) / revenue : null
    };
  }

  calculateLeverageRatios(balanceSheet, incomeStatement) {
    const totalDebt = (balanceSheet.longTermDebt || 0) + (balanceSheet.shortTermDebt || 0);
    const totalAssets = balanceSheet.totalAssets || 0;
    const totalEquity = balanceSheet.totalShareholderEquity || 0;
    const totalLiabilities = balanceSheet.totalLiabilities || 0;
    const ebit = incomeStatement.ebit || incomeStatement.operatingIncome || 0;
    const interestExpense = incomeStatement.interestExpense || 0;

    // Interest coverage is meaningful only when interest expense exists.
    // When interest is zero/missing, return null ("N/A — immaterial interest").
    const interestCoverage = interestExpense > 0 ? ebit / interestExpense : null;

    return {
      debtToEquity: totalEquity > 0 ? totalDebt / totalEquity : null,
      debtToAssets: totalAssets > 0 ? totalDebt / totalAssets : null,
      equityRatio: totalAssets > 0 ? totalEquity / totalAssets : null,
      debtRatio: totalAssets > 0 ? totalLiabilities / totalAssets : null,
      interestCoverage,
      timesInterestEarned: interestCoverage
    };
  }

  calculateProfitabilityRatios(incomeStatement, balanceSheet) {
    const revenue = incomeStatement.totalRevenue || 0;
    const grossProfit = incomeStatement.grossProfit || 0;
    const operatingIncome = incomeStatement.operatingIncome || 0;
    const netIncome = incomeStatement.netIncome || 0;
    const totalAssets = balanceSheet.totalAssets || 0;
    const totalEquity = balanceSheet.totalShareholderEquity || 0;

    // ROIC: EBIT-based return over (equity + debt). Distinct from ROA.
    const totalDebt = (balanceSheet.longTermDebt || 0) + (balanceSheet.shortTermDebt || 0);
    const investedCapital = totalEquity + totalDebt;
    const operatingIncomeForRoic = incomeStatement.ebit || operatingIncome;

    return {
      grossMargin: revenue > 0 ? (grossProfit / revenue) * 100 : null,
      operatingMargin: revenue > 0 ? (operatingIncome / revenue) * 100 : null,
      netMargin: revenue > 0 ? (netIncome / revenue) * 100 : null,
      returnOnAssets: totalAssets > 0 ? (netIncome / totalAssets) * 100 : null,
      returnOnEquity: totalEquity > 0 ? (netIncome / totalEquity) * 100 : null,
      returnOnInvestedCapital: investedCapital > 0 ? (operatingIncomeForRoic / investedCapital) * 100 : null
    };
  }

  calculateEfficiencyRatios(incomeStatement, balanceSheet) {
    const revenue = incomeStatement.totalRevenue || 0;
    const totalAssets = balanceSheet.totalAssets || 0;
    const inventory = balanceSheet.inventory || 0;
    const accountsReceivable = balanceSheet.accountsReceivable || balanceSheet.currentNetReceivables || 0;
    const costOfGoodsSold = (incomeStatement.totalRevenue || 0) - (incomeStatement.grossProfit || 0);

    return {
      assetTurnover: totalAssets > 0 && revenue > 0 ? revenue / totalAssets : null,
      inventoryTurnover: inventory > 0 && costOfGoodsSold > 0 ? costOfGoodsSold / inventory : null,
      receivablesTurnover: accountsReceivable > 0 && revenue > 0 ? revenue / accountsReceivable : null,
      workingCapitalTurnover: balanceSheet.workingCapital > 0 && revenue > 0 ? revenue / balanceSheet.workingCapital : null
    };
  }

  calculateCashFlowRatios(cashFlow, incomeStatement, balanceSheet) {
    const operatingCashFlow = cashFlow.operatingCashflow || 0;
    const freeCashFlow = cashFlow.freeCashFlow || 0;
    const revenue = incomeStatement.totalRevenue || 0;
    const currentLiabilities = balanceSheet.totalCurrentLiabilities || 0;
    const totalDebt = (balanceSheet.longTermDebt || 0) + (balanceSheet.shortTermDebt || 0);

    return {
      operatingCashFlowToSales: revenue > 0 ? operatingCashFlow / revenue : null,
      freeCashFlowYield: revenue > 0 ? freeCashFlow / revenue : null,
      cashFlowCoverage: currentLiabilities > 0 ? operatingCashFlow / currentLiabilities : null,
      // Null when there is no debt to cover ("N/A — no debt"), not a sentinel.
      debtCoverage: totalDebt > 0 ? operatingCashFlow / totalDebt : null
    };
  }

  /**
   * Market ratios apply to listed companies only; private entities get nulls.
   */
  calculateMarketRatios(marketData, incomeStatement, balanceSheet, ownership) {
    if (ownership === 'private') {
      return {
        priceToEarnings: null,
        priceToBook: null,
        priceToSales: null,
        marketToBook: null,
        earningsPerShare: null,
        bookValuePerShare: null,
        applicable: false
      };
    }

    const marketCap = marketData.marketCap || 0;
    const currentPrice = marketData.currentPrice || 0;
    const netIncome = incomeStatement.netIncome || 0;
    const revenue = incomeStatement.totalRevenue || 0;
    const bookValue = balanceSheet.totalShareholderEquity || 0;

    const sharesOutstanding = currentPrice > 0 ? marketCap / currentPrice : 0;
    const earningsPerShare = sharesOutstanding > 0 ? netIncome / sharesOutstanding : null;
    const bookValuePerShare = sharesOutstanding > 0 ? bookValue / sharesOutstanding : null;

    return {
      priceToEarnings: earningsPerShare > 0 ? currentPrice / earningsPerShare : null,
      priceToBook: bookValuePerShare > 0 ? currentPrice / bookValuePerShare : null,
      priceToSales: revenue > 0 && marketCap > 0 ? marketCap / revenue : null,
      marketToBook: bookValue > 0 && marketCap > 0 ? marketCap / bookValue : null,
      earningsPerShare,
      bookValuePerShare,
      applicable: true
    };
  }

  /**
   * Altman Z-Score family with correct variant selection.
   *
   * Components (all over total assets unless noted):
   *   A = working capital / TA
   *   B = retained earnings / TA
   *   C = EBIT / TA
   *   D = equity (market value for public manufacturers, book value otherwise) / total liabilities
   *   E = sales / TA (manufacturing variants only)
   */
  calculateAltmanZScore(balanceSheet, incomeStatement, marketData, companyType, ownership = 'public') {
    try {
      const totalAssets = balanceSheet.totalAssets || 0;
      const totalLiabilities = balanceSheet.totalLiabilities || 0;
      const workingCapital = balanceSheet.workingCapital ??
        ((balanceSheet.totalCurrentAssets || 0) - (balanceSheet.totalCurrentLiabilities || 0));
      const retainedEarnings = balanceSheet.retainedEarnings || 0;
      const bookEquity = balanceSheet.totalShareholderEquity || 0;
      const ebit = incomeStatement.ebit || incomeStatement.operatingIncome || 0;
      const marketValue = marketData?.marketCap || 0;
      const sales = incomeStatement.totalRevenue || 0;

      if (totalAssets <= 0) {
        throw new Error('Cannot calculate Z-Score: total assets is zero or missing');
      }
      if (totalLiabilities <= 0) {
        throw new Error('Cannot calculate Z-Score: total liabilities is zero or missing');
      }

      const isManufacturing = companyType === 'manufacturing';
      const variantKey = `${ownership}-${isManufacturing ? 'manufacturing' : 'non-manufacturing'}`;
      const variant = ALTMAN_VARIANTS[variantKey];

      const equityForD = variant.usesMarketEquity && marketValue > 0 ? marketValue : bookEquity;
      const equityBasis = variant.usesMarketEquity && marketValue > 0 ? 'market' : 'book';

      const A = workingCapital / totalAssets;
      const B = retainedEarnings / totalAssets;
      const C = ebit / totalAssets;
      const D = equityForD / totalLiabilities;
      const E = sales / totalAssets;

      let zScore;
      if (variantKey === 'public-manufacturing' && equityBasis === 'market') {
        // Z = 1.2A + 1.4B + 3.3C + 0.6D + 1.0E
        zScore = 1.2 * A + 1.4 * B + 3.3 * C + 0.6 * D + 1.0 * E;
      } else if (isManufacturing) {
        // Z' = 0.717A + 0.847B + 3.107C + 0.420D + 0.998E  (book equity)
        zScore = 0.717 * A + 0.847 * B + 3.107 * C + 0.42 * D + 0.998 * E;
      } else {
        // Z'' = 6.56A + 3.26B + 6.72C + 1.05D  (book equity, no turnover term)
        zScore = 6.56 * A + 3.26 * B + 6.72 * C + 1.05 * D;
      }

      // If a public manufacturer lacks usable market cap (e.g. ADR share-unit
      // ambiguity), degrade to Z' math/thresholds but do NOT label the company
      // as private — ownership remains public; only the equity basis changed.
      const effectiveVariant =
        variantKey === 'public-manufacturing' && equityBasis === 'book'
          ? {
              ...ALTMAN_VARIANTS['private-manufacturing'],
              label: "Altman Z' (1983) — manufacturing, book equity"
            }
          : variant;
      const effectiveVariantKey =
        variantKey === 'public-manufacturing' && equityBasis === 'book'
          ? 'private-manufacturing'
          : variantKey;

      const { safe, distress } = effectiveVariant.thresholds;
      let riskZone;
      let interpretation;
      if (zScore > safe) {
        riskZone = 'Safe Zone';
        interpretation = `Safe Zone (Z > ${safe}) — low bankruptcy risk under ${effectiveVariant.label}`;
      } else if (zScore >= distress) {
        riskZone = 'Grey Zone';
        interpretation = `Grey Zone (${distress}–${safe}) — moderate bankruptcy risk, requires monitoring under ${effectiveVariant.label}`;
      } else {
        riskZone = 'Distress Zone';
        interpretation = `Distress Zone (Z < ${distress}) — high bankruptcy risk under ${effectiveVariant.label}`;
      }

      return {
        altmanZScore: Math.round(zScore * 100) / 100,
        riskZone,
        formula: effectiveVariantKey,
        formulaLabel: effectiveVariant.label,
        thresholds: effectiveVariant.thresholds,
        equityBasis,
        ownership,
        companyType,
        interpretation,
        components: {
          workingCapitalToAssets: Math.round(A * 10000) / 100,
          retainedEarningsToAssets: Math.round(B * 10000) / 100,
          ebitToAssets: Math.round(C * 10000) / 100,
          equityToLiabilities: Math.round(D * 100) / 100,
          salesToAssets: Math.round(E * 100) / 100
        },
        confidence: this.calculateConfidenceLevel(balanceSheet, incomeStatement, marketData, ownership)
      };
    } catch (error) {
      console.error('Error calculating Altman Z-Score:', error.message);
      return {
        altmanZScore: null,
        riskZone: 'Unknown',
        formula: null,
        formulaLabel: 'Not calculable',
        ownership,
        companyType,
        interpretation: `Unable to calculate Z-Score: ${error.message}`,
        components: {},
        confidence: 'Low',
        error: error.message
      };
    }
  }

  /**
   * Ohlson O-Score (1980) — independent logit-based distress read.
   *
   * O = -1.32 - 0.407·ln(TA) + 6.03·TLTA - 1.43·WCTA + 0.0757·CLCA
   *     - 1.72·OENEG - 2.37·NITA - 1.83·FUTL + 0.285·INTWO - 0.521·CHIN
   *
   * Adaptations (disclosed in output):
   *  - TA in USD millions, not GNP-deflated (original used 1968 GNP price index).
   *  - When prior-year net income is available (multi-period data), INTWO and
   *    CHIN are computed per the original specification. Otherwise INTWO is
   *    proxied by the current-year loss flag and CHIN is set to 0.
   */
  calculateOhlsonOScore(balanceSheet, incomeStatement, cashFlow, priorIncomeStatement = null) {
    try {
      const totalAssets = balanceSheet.totalAssets || 0;
      const totalLiabilities = balanceSheet.totalLiabilities || 0;
      const currentAssets = balanceSheet.totalCurrentAssets || 0;
      const currentLiabilities = balanceSheet.totalCurrentLiabilities || 0;
      const workingCapital = balanceSheet.workingCapital ?? (currentAssets - currentLiabilities);
      const netIncome = incomeStatement.netIncome || 0;
      const fundsFromOperations = cashFlow?.operatingCashflow || 0;

      if (totalAssets <= 0 || totalLiabilities <= 0) {
        throw new Error('Total assets and total liabilities are required for O-Score');
      }
      if (currentAssets <= 0) {
        throw new Error('Current assets are required for O-Score (CLCA term)');
      }

      const taMillions = totalAssets / 1e6;
      const SIZE = Math.log(Math.max(taMillions, 1e-6));
      const TLTA = totalLiabilities / totalAssets;
      const WCTA = workingCapital / totalAssets;
      const CLCA = currentLiabilities / currentAssets;
      const OENEG = totalLiabilities > totalAssets ? 1 : 0;
      const NITA = netIncome / totalAssets;
      const FUTL = fundsFromOperations / totalLiabilities;

      const priorNetIncome =
        priorIncomeStatement && typeof priorIncomeStatement.netIncome === 'number'
          ? priorIncomeStatement.netIncome
          : null;
      const hasPriorYear = priorNetIncome !== null;

      // INTWO: loss in both of the last two years (proxied by current year when no history).
      const INTWO = hasPriorYear ? (netIncome < 0 && priorNetIncome < 0 ? 1 : 0) : netIncome < 0 ? 1 : 0;
      // CHIN: scaled change in net income; 0 when prior year unavailable.
      const CHIN = hasPriorYear && Math.abs(netIncome) + Math.abs(priorNetIncome) > 0
        ? (netIncome - priorNetIncome) / (Math.abs(netIncome) + Math.abs(priorNetIncome))
        : 0;

      const oScore =
        -1.32 -
        0.407 * SIZE +
        6.03 * TLTA -
        1.43 * WCTA +
        0.0757 * CLCA -
        1.72 * OENEG -
        2.37 * NITA -
        1.83 * FUTL +
        0.285 * INTWO -
        0.521 * CHIN;

      const probabilityOfDistress = Math.exp(oScore) / (1 + Math.exp(oScore));

      let band;
      if (probabilityOfDistress < 0.2) band = 'Low';
      else if (probabilityOfDistress < 0.5) band = 'Moderate';
      else band = 'High';

      return {
        oScore: Math.round(oScore * 100) / 100,
        probabilityOfDistress: Math.round(probabilityOfDistress * 1000) / 10, // percent, 1dp
        band,
        interpretation: `Ohlson O-Score implies a ${(probabilityOfDistress * 100).toFixed(1)}% modeled probability of financial distress (${band.toLowerCase()} band)`,
        components: {
          sizeLnAssetsMillions: Math.round(SIZE * 100) / 100,
          liabilitiesToAssets: Math.round(TLTA * 100) / 100,
          workingCapitalToAssets: Math.round(WCTA * 100) / 100,
          currentLiabilitiesToCurrentAssets: Math.round(CLCA * 100) / 100,
          negativeEquityFlag: OENEG,
          netIncomeToAssets: Math.round(NITA * 1000) / 1000,
          operatingCashFlowToLiabilities: Math.round(FUTL * 100) / 100,
          twoYearLossFlag: INTWO,
          incomeChangeTerm: Math.round(CHIN * 100) / 100
        },
        adaptations: hasPriorYear
          ? ['Total assets in USD millions, not GNP-deflated']
          : [
              'Total assets in USD millions, not GNP-deflated',
              'Two-year loss flag (INTWO) proxied by current-year loss only',
              'Income change term (CHIN) omitted — prior-year net income unavailable'
            ]
      };
    } catch (error) {
      console.error('Error calculating Ohlson O-Score:', error.message);
      return {
        oScore: null,
        probabilityOfDistress: null,
        band: 'Unknown',
        interpretation: `Unable to calculate O-Score: ${error.message}`,
        components: {},
        adaptations: [],
        error: error.message
      };
    }
  }

  /**
   * Compare Altman and Ohlson reads: do the two independent models agree?
   */
  assessDistressAgreement(distressScore, ohlsonScore) {
    if (!distressScore || distressScore.altmanZScore === null || !ohlsonScore || ohlsonScore.oScore === null) {
      return {
        status: 'Indeterminate',
        note: 'One or both distress models could not be calculated'
      };
    }

    const altmanSeverity = { 'Safe Zone': 0, 'Grey Zone': 1, 'Distress Zone': 2 }[distressScore.riskZone];
    const ohlsonSeverity = { Low: 0, Moderate: 1, High: 2 }[ohlsonScore.band];

    if (altmanSeverity === undefined || ohlsonSeverity === undefined) {
      return { status: 'Indeterminate', note: 'Unrecognized risk classification' };
    }

    const gap = Math.abs(altmanSeverity - ohlsonSeverity);
    if (gap === 0) {
      return {
        status: 'Agree',
        note: `Altman (${distressScore.riskZone}) and Ohlson (${ohlsonScore.band} distress probability) are aligned`
      };
    }
    if (gap === 1) {
      return {
        status: 'Partially agree',
        note: `Altman (${distressScore.riskZone}) and Ohlson (${ohlsonScore.band}) differ by one band — treat the more conservative read as binding until resolved`
      };
    }
    return {
      status: 'Disagree',
      note: `Altman (${distressScore.riskZone}) and Ohlson (${ohlsonScore.band}) diverge materially — investigate data quality and off-balance-sheet items before relying on either`
    };
  }

  /**
   * Assess quality of financial data. Balance-sheet tie uses a 2% tolerance
   * (rounding and minority-interest presentation differ across providers).
   */
  assessDataQuality(financials, marketData, ownership = 'public') {
    let score = 0;
    let maxScore = 0;
    const issues = [];

    maxScore += 3;
    if (financials.incomeStatement.totalRevenue > 0) score += 1;
    if (financials.incomeStatement.netIncome !== 0 && financials.incomeStatement.netIncome !== undefined) score += 1;
    if (financials.incomeStatement.ebit) score += 1;
    else issues.push('EBIT missing — operating income used as proxy where possible');

    maxScore += 4;
    const bs = financials.balanceSheet;
    if (bs.totalAssets > 0) score += 1;
    if (bs.totalShareholderEquity > 0) score += 1;
    if (bs.totalCurrentAssets > 0) score += 1;
    if (bs.retainedEarnings !== undefined && bs.retainedEarnings !== null && bs.retainedEarnings !== 0) score += 1;
    else issues.push('Retained earnings missing or zero — Altman B-term reliability reduced');

    // Market data only counts for public companies.
    if (ownership === 'public') {
      maxScore += 2;
      if (marketData.currentPrice > 0) score += 1;
      if (marketData.marketCap > 0) score += 1;
      else issues.push('Market capitalization unavailable — book-equity Altman variant used');
    }

    maxScore += 2;
    if (bs.totalAssets >= bs.totalCurrentAssets) score += 1;
    const impliedAssets = (bs.totalLiabilities || 0) + (bs.totalShareholderEquity || 0);
    if (bs.totalAssets > 0 && impliedAssets > 0 && Math.abs(bs.totalAssets - impliedAssets) / bs.totalAssets <= 0.02) {
      score += 1;
    } else {
      issues.push('Balance sheet does not tie within 2% (assets vs liabilities + equity)');
    }

    const qualityPercentage = (score / maxScore) * 100;
    let quality;
    if (qualityPercentage >= 80) quality = 'High';
    else if (qualityPercentage >= 60) quality = 'Medium';
    else {
      quality = 'Low';
      issues.push('Insufficient financial data for reliable analysis');
    }

    return {
      score: Math.round(qualityPercentage),
      level: quality,
      issues,
      recommendation:
        quality === 'Low'
          ? 'Results may be unreliable due to insufficient data — treat as a preliminary screen only'
          : 'Data quality is sufficient for analysis'
    };
  }

  calculateConfidenceLevel(balanceSheet, incomeStatement, marketData, ownership = 'public') {
    const hasCompleteFinancials =
      balanceSheet.totalAssets > 0 &&
      balanceSheet.totalLiabilities > 0 &&
      incomeStatement.totalRevenue > 0 &&
      (ownership === 'private' || (marketData && marketData.marketCap > 0));

    const hasKeyMetrics =
      balanceSheet.retainedEarnings !== undefined &&
      (incomeStatement.ebit > 0 || incomeStatement.operatingIncome > 0) &&
      (balanceSheet.workingCapital !== undefined ||
        (balanceSheet.totalCurrentAssets !== undefined && balanceSheet.totalCurrentLiabilities !== undefined));

    if (hasCompleteFinancials && hasKeyMetrics) return 'High';
    if (hasCompleteFinancials) return 'Medium';
    return 'Low';
  }

  /**
   * Generate deterministic ratio insights (null-safe).
   */
  generateRatioInsights(calculatedRatios) {
    const insights = [];
    const { ratios, distressScore, ohlsonScore } = calculatedRatios;

    const currentRatio = ratios.liquidity.currentRatio;
    if (currentRatio !== null && currentRatio < 1.0) {
      insights.push({
        type: 'warning',
        category: 'liquidity',
        message: `Low current ratio (${currentRatio.toFixed(2)}) indicates potential liquidity issues`
      });
    } else if (currentRatio !== null && currentRatio > 3.0) {
      insights.push({
        type: 'info',
        category: 'liquidity',
        message: `High current ratio (${currentRatio.toFixed(2)}) suggests excess cash or inefficient asset use`
      });
    }

    const debtToEquity = ratios.leverage.debtToEquity;
    if (debtToEquity !== null && debtToEquity > 2.0) {
      insights.push({
        type: 'warning',
        category: 'leverage',
        message: `High debt-to-equity ratio (${debtToEquity.toFixed(2)}) indicates high financial leverage`
      });
    }

    const interestCoverage = ratios.leverage.interestCoverage;
    if (interestCoverage !== null && interestCoverage < 2.5) {
      insights.push({
        type: 'warning',
        category: 'leverage',
        message: `Low interest coverage (${interestCoverage.toFixed(1)}x) may indicate difficulty servicing debt`
      });
    }

    const netMargin = ratios.profitability.netMargin;
    if (netMargin !== null && netMargin < 0) {
      insights.push({
        type: 'danger',
        category: 'profitability',
        message: `Negative net margin (${netMargin.toFixed(1)}%) indicates unprofitability`
      });
    }

    const roe = ratios.profitability.returnOnEquity;
    if (roe !== null && roe > 15) {
      insights.push({
        type: 'positive',
        category: 'profitability',
        message: `Strong ROE (${roe.toFixed(1)}%) demonstrates efficient use of shareholder equity`
      });
    }

    if (distressScore.riskZone === 'Distress Zone') {
      insights.push({
        type: 'danger',
        category: 'distress',
        message: `Altman Z-Score of ${distressScore.altmanZScore} indicates high bankruptcy risk (${distressScore.formulaLabel})`
      });
    } else if (distressScore.riskZone === 'Safe Zone') {
      insights.push({
        type: 'positive',
        category: 'distress',
        message: `Altman Z-Score of ${distressScore.altmanZScore} indicates low bankruptcy risk (${distressScore.formulaLabel})`
      });
    }

    if (ohlsonScore && ohlsonScore.band === 'High') {
      insights.push({
        type: 'danger',
        category: 'distress',
        message: `Ohlson O-Score models a ${ohlsonScore.probabilityOfDistress}% probability of distress — corroborate before relying on Altman alone`
      });
    }

    return insights;
  }
}

module.exports = new RatioCalculatorService();
