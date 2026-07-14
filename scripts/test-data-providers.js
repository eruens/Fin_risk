/* Ad-hoc verification for the SEC EDGAR + EODHD provider wiring. */
require('dotenv').config();

const financialDataService = require('../services/financialDataService');
const ratioCalculatorService = require('../services/ratioCalculatorService');

async function main() {
  console.log('=== 1. Resolve by ticker (AAPL) via SEC EDGAR ===');
  const apple = await financialDataService.resolveCompanyTicker('AAPL');
  console.log({ ticker: apple.ticker, name: apple.name, industry: apple.industry });

  console.log('\n=== 2. Resolve by name (Microsoft) ===');
  const msft = await financialDataService.resolveCompanyTicker('Microsoft');
  console.log({ ticker: msft.ticker, name: msft.name, industry: msft.industry });

  console.log('\n=== 3. Financial statements for AAPL (expect dataSource=secEdgar, 5 periods) ===');
  const fin = await financialDataService.getFinancialStatements('AAPL');
  console.log('dataSource:', fin.dataSource);
  console.log('fiscalPeriodEnd:', fin.fiscalPeriodEnd);
  console.log('history periods:', (fin.history || []).map((h) => h.fiscalDateEnding));
  console.log('latest income:', {
    revenue: fin.incomeStatement.totalRevenue,
    netIncome: fin.incomeStatement.netIncome,
    ebit: fin.incomeStatement.ebit,
    interestExpense: fin.incomeStatement.interestExpense
  });
  console.log('latest balance:', {
    totalAssets: fin.balanceSheet.totalAssets,
    totalLiabilities: fin.balanceSheet.totalLiabilities,
    equity: fin.balanceSheet.totalShareholderEquity,
    retainedEarnings: fin.balanceSheet.retainedEarnings,
    workingCapital: fin.balanceSheet.workingCapital
  });
  console.log('latest cash flow:', fin.cashFlow);

  console.log('\n=== 4. Price + full ratio/trend calc for AAPL ===');
  const price = await financialDataService.getCurrentPrice('AAPL');
  console.log('price source:', price.marketDataSource, '| price:', price.currentPrice, '| mktCap:', price.marketCap);

  const calc = ratioCalculatorService.calculateAllRatios(fin, price, { ...apple, ownership: 'public' });
  console.log('Altman:', calc.distressScore.formulaLabel, '| Z =', calc.distressScore.altmanZScore, '| zone =', calc.distressScore.riskZone);
  console.log('Ohlson O =', calc.ohlsonScore?.oScore, '| P(distress)% =', calc.ohlsonScore?.probabilityOfDistress, '| band =', calc.ohlsonScore?.band);
  console.log('Trend:', calc.trend?.overall, '|', calc.trend?.summary);
  console.log('Data quality issues:', calc.dataQuality?.issues || []);

  console.log('\n=== 5. Foreign 20-F filer: Toyota (expect secEdgar20F, IFRS, JPY, single currency) ===');
  const tm = await financialDataService.getFinancialStatements('TM');
  console.log('dataSource:', tm.dataSource, '| form:', tm.filingForm, '| standard:', tm.accountingStandard, '| currency:', tm.currency);
  console.log('history periods:', (tm.history || []).map((h) => h.fiscalDateEnding));
  console.log('latest: revenue =', tm.incomeStatement.totalRevenue, '| assets =', tm.balanceSheet.totalAssets, '| equity =', tm.balanceSheet.totalShareholderEquity);
  console.log('caveats:', tm.caveats);
  const tmShares = await require('../services/dataProviders/secEdgarProvider').getSharesOutstanding('TM');
  console.log('ADR guard — shares outstanding for TM (expect null):', tmShares);

  console.log('\n=== 6. Foreign 20-F filer: SAP (expect IFRS, EUR) ===');
  const sap = await financialDataService.getFinancialStatements('SAP');
  console.log('dataSource:', sap.dataSource, '| form:', sap.filingForm, '| standard:', sap.accountingStandard, '| currency:', sap.currency);
  console.log('history periods:', (sap.history || []).map((h) => h.fiscalDateEnding));
  console.log('latest: revenue =', sap.incomeStatement.totalRevenue, '| assets =', sap.balanceSheet.totalAssets);
  console.log('caveats:', sap.caveats);

  console.log('\n=== 7. Non-US symbol without EODHD token ===');
  try {
    const nonUs = await financialDataService.getFinancialStatements('VOD.LSE');
    // In development the mock kill-switch permits a clearly-labeled fallback;
    // in production (ALLOW_MOCK_DATA unset) this path throws instead.
    console.log('dataSource:', nonUs.dataSource, '| fallbackReason:', nonUs.fallbackReason || 'n/a');
  } catch (err) {
    console.log('Error (expected in production mode):', err.message);
  }

  console.log('\nAll provider checks completed.');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
