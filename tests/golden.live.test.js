/**
 * Live golden tests — SEC EDGAR pins (network required).
 * Run: npm run test:golden:live
 */

require('dotenv').config();
const { test } = require('node:test');
const assert = require('node:assert/strict');

const ratioCalculator = require('../services/ratioCalculatorService');
const secEdgar = require('../services/dataProviders/secEdgarProvider');

function fy(fin, yearPrefix) {
  const hit = (fin.history || []).find((h) => String(h.fiscalDateEnding).startsWith(yearPrefix));
  assert.ok(hit, `missing fiscal period starting with ${yearPrefix}`);
  return hit;
}

test('GOLDEN AAPL — FY2024 10-K (US-GAAP, USD)', async () => {
  const fin = await secEdgar.getFinancialStatements('AAPL');
  assert.equal(fin.sourceLabel, 'secEdgar');
  assert.equal(fin.filingForm, '10-K');
  assert.equal(fin.accountingStandard, 'US-GAAP');
  assert.equal(fin.currency, 'USD');

  const p = fy(fin, '2024');
  assert.equal(p.incomeStatement.totalRevenue, 391035000000);
  assert.equal(p.incomeStatement.netIncome, 93736000000);
  assert.equal(p.balanceSheet.totalAssets, 364980000000);
  assert.equal(p.balanceSheet.totalShareholderEquity, 56950000000);
});

test('GOLDEN CAT — FY2024 10-K manufacturer; per-year tag merge (NetIncomeLoss→ProfitLoss switch)', async () => {
  const fin = await secEdgar.getFinancialStatements('CAT');
  assert.equal(fin.filingForm, '10-K');
  assert.equal(fin.currency, 'USD');

  const p = fy(fin, '2024');
  assert.equal(p.incomeStatement.totalRevenue, 64809000000);
  assert.equal(p.incomeStatement.netIncome, 10788000000);
  assert.equal(p.balanceSheet.totalAssets, 87764000000);
  assert.equal(p.balanceSheet.retainedEarnings, 59352000000);
  assert.equal(p.incomeStatement.grossProfit, 64809000000 - 40199000000);
});

test('GOLDEN JPM — FY2024 10-K bank; missing current accounts disclosed as caveats', async () => {
  const fin = await secEdgar.getFinancialStatements('JPM');
  assert.equal(fin.filingForm, '10-K');

  const p = fy(fin, '2024');
  assert.equal(p.incomeStatement.netIncome, 58471000000);
  assert.equal(p.balanceSheet.totalAssets, 4002814000000);
  assert.equal(p.balanceSheet.totalShareholderEquity, 344758000000);

  assert.ok(fin.caveats.some((c) => c.includes('currentAssets')));
  assert.ok(fin.caveats.some((c) => c.includes('currentLiabilities')));
});

test('GOLDEN TM (Toyota) — FY2024 20-F (IFRS, JPY); single currency, ADR market-cap guard', async () => {
  const fin = await secEdgar.getFinancialStatements('TM');
  assert.equal(fin.sourceLabel, 'secEdgar20F');
  assert.equal(fin.filingForm, '20-F');
  assert.equal(fin.accountingStandard, 'IFRS');
  assert.equal(fin.currency, 'JPY');

  const p = fy(fin, '2024');
  assert.equal(p.incomeStatement.totalRevenue, 45095325000000);
  assert.equal(p.incomeStatement.netIncome, 5071421000000);
  assert.equal(p.balanceSheet.totalAssets, 90114296000000);

  assert.ok(fin.history.length >= 4);
  assert.ok(fin.caveats.some((c) => c.includes('Foreign SEC filer')));

  const shares = await secEdgar.getSharesOutstanding('TM');
  assert.equal(shares, null);
});

test('GOLDEN SAP — FY2024 20-F (IFRS, EUR despite dual EUR/USD tagging)', async () => {
  const fin = await secEdgar.getFinancialStatements('SAP');
  assert.equal(fin.sourceLabel, 'secEdgar20F');
  assert.equal(fin.accountingStandard, 'IFRS');
  assert.equal(fin.currency, 'EUR');

  const p = fy(fin, '2024');
  assert.equal(p.incomeStatement.totalRevenue, 34176000000);
  assert.equal(p.incomeStatement.netIncome, 3150000000);
  assert.equal(p.balanceSheet.totalAssets, 74237000000);
  assert.equal(p.balanceSheet.totalShareholderEquity, 45806000000);
});

test('GOLDEN end-to-end — AAPL statements through the full scoring pipeline', async () => {
  const fin = await secEdgar.getFinancialStatements('AAPL');
  const calc = ratioCalculator.calculateAllRatios(
    fin,
    { marketCap: 3000000000000, currentPrice: 200 },
    { companyType: 'non-manufacturing', ownership: 'public' }
  );

  assert.equal(typeof calc.distressScore.altmanZScore, 'number');
  assert.ok(calc.distressScore.formulaLabel.includes("Z''"));
  assert.equal(typeof calc.ohlsonScore.oScore, 'number');
  assert.equal(calc.trend.available, true);
  assert.ok(['Improving', 'Stable', 'Deteriorating'].includes(calc.trend.overall));
});
