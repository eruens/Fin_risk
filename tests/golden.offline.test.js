/**
 * Offline golden tests — deterministic Altman/Ohlson/trend math.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');

const ratioCalculator = require('../services/ratioCalculatorService');

const syntheticBalance = {
  fiscalDateEnding: '2024-12-31',
  totalAssets: 1000,
  totalCurrentAssets: 400,
  totalCurrentLiabilities: 200,
  totalLiabilities: 600,
  totalShareholderEquity: 400,
  retainedEarnings: 300,
  workingCapital: 200,
  longTermDebt: 300,
  shortTermDebt: 50,
  cash: 100,
  inventory: 80
};

const syntheticIncome = {
  fiscalDateEnding: '2024-12-31',
  totalRevenue: 1200,
  grossProfit: 480,
  operatingIncome: 110,
  netIncome: 80,
  ebit: 100,
  ebitda: 130,
  incomeBeforeTax: 95,
  interestExpense: 5
};

test('Altman Z (1968, market equity) — public manufacturer, hand-computed', () => {
  const z = ratioCalculator.calculateAltmanZScore(
    syntheticBalance, syntheticIncome, { marketCap: 900 }, 'manufacturing', 'public'
  );
  assert.equal(z.altmanZScore, 3.09);
  assert.equal(z.riskZone, 'Safe Zone');
  assert.equal(z.equityBasis, 'market');
  assert.equal(z.formula, 'public-manufacturing');
});

test("Altman Z' (1983, book equity) — public manufacturer degrades without market cap", () => {
  const z = ratioCalculator.calculateAltmanZScore(
    syntheticBalance, syntheticIncome, {}, 'manufacturing', 'public'
  );
  assert.equal(z.altmanZScore, 2.19);
  assert.equal(z.riskZone, 'Grey Zone');
  assert.equal(z.equityBasis, 'book');
  assert.equal(z.formula, 'private-manufacturing');
  assert.ok(z.formulaLabel.includes('book equity'));
  assert.ok(!z.formulaLabel.includes('private manufacturer'));
});

test("Altman Z'' (1995, book equity) — non-manufacturer, hand-computed", () => {
  const z = ratioCalculator.calculateAltmanZScore(
    syntheticBalance, syntheticIncome, {}, 'non-manufacturing', 'private'
  );
  assert.equal(z.altmanZScore, 3.66);
  assert.equal(z.riskZone, 'Safe Zone');
  assert.equal(z.formula, 'private-non-manufacturing');
});

test('Trend classification uses book-equity variant consistently', () => {
  const year = (y, scale) => ({
    fiscalDateEnding: `${y}-12-31`,
    incomeStatement: { ...syntheticIncome, fiscalDateEnding: `${y}-12-31`, totalRevenue: 1200 * scale, ebit: 100 * scale },
    balanceSheet: { ...syntheticBalance, fiscalDateEnding: `${y}-12-31` },
    cashFlow: { fiscalDateEnding: `${y}-12-31`, operatingCashflow: 120 * scale, capitalExpenditures: 30, freeCashFlow: 120 * scale - 30 }
  });
  const history = [year(2024, 1.2), year(2023, 1.1), year(2022, 1.0)];
  const trend = ratioCalculator.computeTrend(history, 'non-manufacturing');
  assert.equal(trend.available, true);
  assert.equal(trend.periods.length, 3);
  assert.notEqual(trend.overall, 'Deteriorating');
  assert.ok(trend.methodNote.includes('book-equity'));
});
